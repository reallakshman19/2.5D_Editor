import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {EditGeometryCommand,AddEntityCommand} from '../../core/commands/cad/index.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {args,digest} from './inventory.mjs';
const opts=args(),out=resolve(opts.out);await mkdir(out,{recursive:true});
const {default:module}=await import('../../runtime/dwg/generated/codec.mjs');
const run=(op,payload)=>executeCodec({op,payload},module);
const original=await readFile(opts.source),rows=[];
async function record(id,fn){
 const started=performance.now();try{rows.push({id,...await fn(),elapsedMs:performance.now()-started});}
 catch(error){rows.push({id,status:'FAIL',reason:error.message,elapsedMs:performance.now()-started});}
 await writeFile(resolve(out,'engineering.json'),JSON.stringify(rows,null,2));
}
const source=await run('open',{bytes:original});
const line=source.inventory.objects.find(x=>x.type==='LINE'&&x.space==='model');
const verify=async(id,result,expected)=>{
 assert(result.bytes?.length>128);
 const path=resolve(out,id+'.dwg');await writeFile(path,result.bytes);
 const native=result.inventory.objects.find(x=>x.handleHex===line.handleHex);
 if(expected){assert.equal(native.ownerHex,line.ownerHex);assert.equal(native.layerHex,line.layerHex);assert.deepEqual(native.start,line.start);native.end.forEach((v,i)=>assert(Math.abs(v-expected[i])<1e-8));}
 let independent=null;
 if(opts.reader){
   independent=execFileSync(opts.reader,[path],{encoding:'utf8',maxBuffer:20*1024*1024});
   await writeFile(resolve(out,id+'-independent.txt'),independent);
   if(expected){const match=independent.split('\n').find(x=>x.startsWith('LINE '+line.handleHex+' '));assert(match,'Independent LINE missing');
     const values=match.split(' end=')[1].split(' ').map(Number);values.forEach((v,i)=>assert(Math.abs(v-expected[i])<1e-8));}
 }
 return {status:'PARTIAL',version:result.version,hash:digest(result.bytes),bytes:result.bytes.length,issueCount:result.issues.length,independentRead:independent!==null,expected,native};
};
await record('C1-truncated-then-recover',async()=>{
 let rejected=false;try{await run('open',{bytes:original.subarray(0,100)});}catch{rejected=true;}assert(rejected);
 const r=await run('open',{bytes:original});assert.equal(r.sourceSha256,source.sourceSha256);return {status:'PASS',sourceSha256:r.sourceSha256};
});
await record('C2-native-rewrite',async()=>verify('C2-native-rewrite',await run('rewrite',{bytes:original,version:'AC1015'})));
let bytes=original,expected=line.end.slice();
for(let i=1;i<=5;i++)await record('C4-chain-'+i,async()=>{
 const s=await run('open',{bytes}),session=new CadDocumentSession();session.loadDxf(s.projection,'source.dxf');
 const entity=session.document.getEntity(line.handleHex);assert(entity);const old=entity.geometry.end;
 const target={x:old.x+12.5,y:old.y-7.25,z:old.z};expected=[target.x,target.y,target.z];
 session.executeCommand(new EditGeometryCommand(entity.id,{end:target}));
 session.undo();assert.deepEqual(session.document.getEntity(line.handleHex).geometry.end,old);
 session.redo();assert.deepEqual(session.document.getEntity(line.handleHex).geometry.end,target);
 const result=await run('apply',{bytes,sourceSha256:s.sourceSha256,originalProjection:s.projection,editedProjection:session.authority.save().bytes,version:'AC1015'});
 const receipt=await verify('C4-chain-'+i,result,expected);bytes=result.bytes;return {...receipt,undoRedo:true,units:result.inventory.units};
});
for(const version of DWG_VERSIONS)await record('C5-target-'+version,async()=>verify('C5-target-'+version,await run('rewrite',{bytes:original,version})));
await record('DXF-to-DWG',async()=>verify('DXF-to-DWG',await run('create',{bytes:source.projection,version:'AC1015'})));

await record('blank-authoring-to-DWG',async()=>{
 const session=new CadDocumentSession();session.createBlankDocument('new.dxf',{acadVersion:'AC1015'});
 const expected={start:{x:0,y:0,z:0},end:{x:100,y:25,z:10}};
 session.executeCommand(new AddEntityCommand(new DxfEntity({type:'LINE',layerId:'0',geometry:expected})));
 const result=await run('create',{bytes:session.authority.save().bytes,version:'AC1015'});
 const receipt=await verify('blank-authoring-to-DWG',result);return {...receipt,expected};
});
