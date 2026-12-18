import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,digest} from './inventory.mjs';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {diffProjection} from '../../formats/dwg/diff.js';
const o=args(),out=resolve(o.out);await mkdir(out,{recursive:true});
const results=[];
for(const id of ['D19','D22']){
 const dir=resolve(o.inputs),source=JSON.parse(await readFile(resolve(dir,id+'-open.json'))),projection=await readFile(resolve(dir,id+'.dxf'));
 const s=new CadDocumentSession();s.loadDxf(projection,id+'.dxf');
 const binding=bindProjection(s.document,source.inventory,source.sourceSha256),seen=new Map(),pairs=[];
 for(const b of s.document.blocks.values())for(const e of b.entities.filter(x=>x.type==='LINE')){
  const k=JSON.stringify([e.geometry.start,e.geometry.end]),prev=seen.get(k);
  if(prev&&prev.b.id!==b.id&&prev.b.isAnonymous===b.isAnonymous)pairs.push([prev,{b,e}]);
  if(!prev)seen.set(k,{b,e});
 }
 const selected=id==='D19'?pairs.filter(p=>p[0].b.isAnonymous).slice(0,5):pairs.filter(p=>!p[0].b.isAnonymous).slice(0,15);
 for(const [a,b] of selected){
  const row={id,projectionSHA:digest(projection),sourceSHA:source.sourceSha256,a:a.e.handle,b:b.e.handle,anonymous:a.b.isAnonymous};
  const before=structuredClone(a.e.geometry.end),other=structuredClone(b.e.geometry.end),target={...before,x:before.x+12.5};
  try{
   const x=binding.byEditorId.get(a.e.id),y=binding.byEditorId.get(b.e.id);assert(x&&y);assert.notEqual(x.ownerHex,y.ownerHex);
   assert.throws(()=>s.executeCommand(new EditGeometryCommand(a.e.id,{end:target})),/non-root/);
   if(a.b.isAnonymous){
    assert.throws(()=>s.executeCommand(new EditGeometryCommand(a.e.id,{blockDefinitionId:a.b.id,end:target})),/non-root/);
    assert.deepEqual(s.document.getEntity(a.e.id).geometry.end,before);row.status='PASS_ANONYMOUS_PROTECTION';
   }else{
    s.executeCommand(new EditGeometryCommand(a.e.id,{blockDefinitionId:a.b.id,end:target}));
    assert.deepEqual(s.document.getEntity(a.e.id).geometry.end,target);assert.deepEqual(s.document.getEntity(b.e.id).geometry.end,other);
    const delta=diffProjection(projection,s.authority.save().bytes,source.inventory);
    assert.equal(delta.issues.length,0);assert.equal(delta.patches.length,1);assert.equal(delta.patches[0].ref.handleHex,a.e.handle);
    s.undo();assert.deepEqual(s.document.getEntity(a.e.id).geometry.end,before);
    s.redo();assert.deepEqual(s.document.getEntity(a.e.id).geometry.end,target);
    s.undo();row.status='PASS_NAMED_EDIT';row.patch=delta.patches[0];
   }
  }catch(error){row.status='FAIL';row.reason=error.message;break;}
  finally{results.push(row);await writeFile(resolve(out,'nested-identity.json'),JSON.stringify(results,null,2));}
 }
 s.authority.close();
}
