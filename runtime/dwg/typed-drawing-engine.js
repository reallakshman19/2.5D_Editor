import {requireDwg,sha256,DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {diffProjection} from '../../formats/dwg/diff.js';
import {compareProjectedRecords} from '../../formats/dwg/projection-audit.js';
import {compareNativeGraph} from '../../formats/dwg/native-graph-audit.js';
import {executeCodec} from './codec-engine.js';
const issue=(code,message,outcome='unknown')=>({code,stage:'typed-drawing-copy',outcome,message});
export function patchWire(patches){
  return [String(patches.length),...patches.map(p=>[p.ref.handleHex,p.ref.ownerHex,p.ref.space,p.field,p.before.length,...p.before,...p.after].join(' '))].join('\n')+'\n';
}
export async function executeTypedDrawing(job,createWriter,createReader){
  const {op,payload}=job,bytes=new Uint8Array(payload.bytes),version=payload.version,started=performance.now();
  if(!['typed-create','typed-apply','typed-rewrite'].includes(op))throw Error('Invalid typed drawing operation');
  if(!DWG_VERSIONS.includes(version))throw Error('Choose an exact supported DWG target');
  const sourceSha256=await sha256(bytes),native=op!=='typed-create',issues=[];
  if(payload.sourceSha256&&sourceSha256!==payload.sourceSha256)throw Error('Original DWG hash mismatch');
  let source=null,patches=[],expectedProjection=bytes;
  if(native){
    requireDwg(bytes);source=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},createReader);issues.push(...source.issues);expectedProjection=source.projection;
    if(op==='typed-apply'){
      if(await sha256(source.projection)!==await sha256(new Uint8Array(payload.originalProjection)))return {requiresConversion:true,issues:[...issues,issue('SOURCE_PROJECTION_MISMATCH','Reopened original does not match the captured projection; reopen before editing')]};
      const delta=diffProjection(source.projection,payload.editedProjection,source.inventory);
      if(delta.issues.length)return {requiresConversion:true,issues:[...issues,...delta.issues]};
      patches=delta.patches;expectedProjection=payload.editedProjection;
    }
  }
  const m=await createWriter(),files=['/typed-input','/typed-patches','/typed-output.dwg','/typed-receipt.json'];
  try{
    m.FS.writeFile(files[0],bytes);m.FS.writeFile(files[1],new TextEncoder().encode(patchWire(patches)));
    const code=m.ccall('bridge_typed_drawing','number',['string','string','string','string','string','string'],[files[0],files[2],version,native?'dwg':'dxf',files[1],files[3]]);
    let writerReceipt=null;
    try{writerReceipt=JSON.parse(new TextDecoder().decode(m.FS.readFile(files[3])));}catch{}
    if(code!==0||!writerReceipt)return {requiresConversion:true,sourceSha256,issues:[...issues,issue('TYPED_WRITER_FAILED','Typed writer did not publish a candidate: '+code)],writerReceipt};
    const output=m.FS.readFile(files[2]);if(requireDwg(output)!==version)throw Error('Typed writer emitted a different DWG version');
    if(writerReceipt.capturedEntities>0&&writerReceipt.emittedEntities===0)return {requiresConversion:true,sourceSha256,writerReceipt,issues:[...issues,issue('TYPED_EMPTY_OUTPUT','No source entity was encoded')]};
    // An independent native decoder, not the writer's own reader, controls
    // acceptance of the actual binary and the intended patch values.
    let readback;
    try{readback=await executeCodec({op:'probe',payload:{bytes:output,includeNativeGraph:native}},createReader);}catch(error){return {requiresConversion:true,sourceSha256,writerReceipt,issues:[...issues,issue('TYPED_RECEIVER_FAILED',error.message)]};}
    const projection=compareProjectedRecords(expectedProjection,readback.projection,{mapping:writerReceipt.mapping});issues.push(...projection.issues,...readback.issues);
    let nativeGraphAudit=null;
    if(source){const graph=compareNativeGraph(source.inventory,readback.inventory,{mapping:writerReceipt.mapping,patches});issues.push(...graph.issues);nativeGraphAudit=graph.summary;
      if(graph.summary.verifiedPatches!==patches.length)return {requiresConversion:true,sourceSha256,writerReceipt,nativeGraphAudit,issues};}
    if(writerReceipt.emittedEntities===0)issues.push(issue('TYPED_NO_SOURCE_ENTITIES_ENCODED','Reconstructed binary contains no emitted drawing entities; original source geometry may be omitted.','omitted'));
    for(const [family,count] of Object.entries(writerReceipt.omissions))if(count)issues.push(issue('TYPED_OMISSION',family+': '+count,'omitted'));
    issues.unshift(issue('TYPED_RECONSTRUCTION_COPY','Typed table/block/entity reconstruction; handles may remap and unsupported native graph fields may be omitted. Original retained.','changed'));
    return {bytes:output,inventory:readback.inventory,patches,sourceSha256,outputSha256:await sha256(output),version,issues,writerReceipt,nativeGraphAudit,projectionAudit:projection.summary,elapsedMs:performance.now()-started,verification:'separate-codec-typed-copy-readback',codec:'libdxfrw-typed-copy+differential-libredwg'};
  }finally{for(const p of files)try{m.FS.unlink(p);}catch{}}
}
