import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
import {diffProjection} from '../../formats/dwg/diff.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {args,getCorpus} from './inventory.mjs';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});
const {default:module}=await import('../../runtime/dwg/generated/codec.mjs');
const row=rows.find(r=>r.id===o.id),bytes=await readFile(resolve(root,row.path));
const source=await executeCodec({op:'open',payload:{bytes}},module);
const lines=source.inventory.objects.filter(x=>x.type==='LINE'&&x.space==='owned'&&x.start);
const a=lines.find(x=>lines.some(y=>y.handleHex!==x.handleHex&&x.ownerHex!==y.ownerHex&&JSON.stringify([x.start,x.end])===JSON.stringify([y.start,y.end])));
const b=lines.find(y=>y.handleHex!==a.handleHex&&a.ownerHex!==y.ownerHex&&JSON.stringify([a.start,a.end])===JSON.stringify([y.start,y.end]));
const session=new CadDocumentSession();session.loadDxf(source.projection,row.path);
const entities=[...session.document.entityIndex.values()];
const e=entities.find(x=>x.handle===a.handleHex),other=entities.find(x=>x.handle===b.handleHex);
const result={source:row.sha256,a,b,entitiesFound:!!e&&!!other};
try{
 assert(e&&other,'Both nested entities must exist in editor');
 const mapping=bindProjection(session.document,source.inventory,row.sha256);
 result.editorRefs=[mapping.byEditorId.get(e.id),mapping.byEditorId.get(other.id)];
 assert.equal(result.editorRefs[0]?.ownerHex,a.ownerHex);assert.equal(result.editorRefs[1]?.ownerHex,b.ownerHex);
 const old=structuredClone(other.geometry.end),before=structuredClone(e.geometry.end),target={...before,x:before.x+12.5};
 assert.throws(()=>session.executeCommand(new EditGeometryCommand(e.id,{end:target})),/non-root/);
 const command=new EditGeometryCommand(e.id,{blockDefinitionId:e.definitionId,end:target});
 const definition=[...session.document.blocks.values()].find(x=>x.id===e.definitionId);
 if(definition?.isAnonymous){assert.throws(()=>session.executeCommand(command),/non-root/);result.projectionIdentity='PASS_PROTECTED_ANONYMOUS';result.nativeRewrite='NOT_APPLICABLE_GENERATED_DIMENSION';await writeFile(resolve(out,'identity.json'),JSON.stringify(result,null,2));session.authority.close();process.exit(0);}
 session.executeCommand(command);assert.deepEqual(session.document.getEntity(e.id).geometry.end,target);
 session.undo();assert.deepEqual(session.document.getEntity(e.id).geometry.end,before);
 session.redo();assert.deepEqual(session.document.getEntity(e.id).geometry.end,target);
 assert.deepEqual(session.document.getEntity(other.id).geometry.end,old);
 const projection=session.authority.save().bytes,delta=diffProjection(source.projection,projection,source.inventory);
 result.delta=delta;assert.equal(delta.issues.length,0);assert.equal(delta.patches.length,1);assert.equal(delta.patches[0].ref.handleHex,a.handleHex);
 result.projectionIdentity='PASS';
 try{const encoded=await executeCodec({op:'apply',payload:{bytes,version:row.version,originalProjection:source.projection,editedProjection:projection}},module);
  result.nativeRewrite=encoded.requiresConversion?'CONVERSION_REQUIRED':'PARTIAL';if(encoded.bytes)await writeFile(resolve(out,'C3-nested.dwg'),encoded.bytes);
 }catch(error){result.nativeRewrite='FAIL';result.reason=error.message;}
}catch(error){result.projectionIdentity='FAIL';result.reason=error.message;}
await writeFile(resolve(out,'identity.json'),JSON.stringify(result,null,2));
