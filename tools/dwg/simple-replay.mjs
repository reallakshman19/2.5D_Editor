import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../../core/commands/cad/index.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {args} from './inventory.mjs';
const o=args(),out=resolve(o.out);await mkdir(out,{recursive:true});
const {default:create}=await import(o.codec||'../../runtime/dwg/generated/codec.mjs');
const s=new CadDocumentSession();s.createBlankDocument('new.dxf',{acadVersion:'AC1015'});
for(const [type,geometry] of [
 ['LINE',{start:{x:0,y:0,z:0},end:{x:100,y:25,z:10}}],
 ['CIRCLE',{center:{x:10,y:15,z:20},radius:5}],
 ['ARC',{center:{x:-10,y:15,z:20},radius:7,startAngle:330,endAngle:20}],
 ['POINT',{point:{x:1,y:2,z:3}}]
])s.executeCommand(new AddEntityCommand(new DxfEntity({type,layerId:'0',geometry})));
const r=await executeCodec({op:'create-simple',payload:{bytes:s.authority.save().bytes,version:'AC1015'}},create);
const path=resolve(out,'new-simple-model.dwg');await writeFile(path,r.bytes);
await writeFile(resolve(out,'new-simple-model.json'),JSON.stringify({...r,bytes:undefined},null,2));
if(o.reader)await writeFile(resolve(out,'new-simple-independent.txt'),execFileSync(o.reader,[path],{encoding:'utf8'}));
