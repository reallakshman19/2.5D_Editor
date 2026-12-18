import {requireDwg,sha256,DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {diffProjection} from '../../formats/dwg/diff.js';
import {compareProjectedRecords} from '../../formats/dwg/projection-audit.js';
import {compareNativeGraph,nativePatchVerification} from '../../formats/dwg/native-graph-audit.js';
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
    requireDwg(bytes);source=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},createReader);for(const observation of source.issues)issues.push(observation);expectedProjection=source.projection;
    if(op==='typed-apply'){
      if(await sha256(source.projection)!==await sha256(new Uint8Array(payload.originalProjection)))return {requiresConversion:true,issues:[...issues,issue('SOURCE_PROJECTION_MISMATCH','Reopened original does not match the captured projection; reopen before editing')]};
      const delta=diffProjection(source.projection,payload.editedProjection,source.inventory);
      if(delta.issues.length)return {requiresConversion:true,issues:[...issues,...delta.issues]};
      patches=delta.patches;expectedProjection=payload.editedProjection;
    }
  }
  // Same-version native rewrite/apply is the existing alternate encoder.
  // Use it only when typed reconstruction fails or cannot retain modeler carriers,
  // disclose this explicitly, and never label self-read as independent.
  async function nativeRecovery(writerReceipt,reason){
    if(native?version!==source.version:version!=='AC1015')return null;
    try{
      const result=await executeCodec({op:native?(op==='typed-apply'?'apply':'rewrite'):'create',payload:{...payload,includeNativeGraph:true}},createReader);
      const entities=result.inventory?.objects.filter(o=>o.entity)||[];
      if(!result.bytes||!entities.length||result.outputSha256===sourceSha256||
         result.nativeGraphAudit?.verifiedPatches!==patches.length)return null;
      return {...result,typedFailureReceipt:writerReceipt,codec:'libredwg-native-recovery',
        issues:[...issues,issue('TYPED_NATIVE_RECOVERY','Typed reconstruction unavailable ('+reason+'); newly encoded '+(native?'same-version native copy':'AC1015 native conversion')+', self-read only. Original retained.','changed'),...result.issues]};
    }catch{return null;}
  }
  const m=await createWriter(),files=['/typed-input','/typed-patches','/typed-output.dwg','/typed-receipt.json'];
  try{
    m.FS.writeFile(files[0],bytes);m.FS.writeFile(files[1],new TextEncoder().encode(patchWire(patches)));
    const encodeStarted=performance.now();
    const code=m.ccall('bridge_typed_drawing','number',['string','string','string','string','string','string'],[files[0],files[2],version,native?'dwg':'dxf',files[1],files[3]]);
    const timings={decodeAndEncodeMs:performance.now()-encodeStarted,readbackAndVerificationMs:null};
    let writerReceipt=null;
    try{writerReceipt=JSON.parse(new TextDecoder().decode(m.FS.readFile(files[3])));}catch{}
    if(code!==0||!writerReceipt){
      const recovery=await nativeRecovery(writerReceipt,'writer status '+code);
      return recovery||{requiresConversion:true,sourceSha256,issues:[...issues,issue('TYPED_WRITER_FAILED','Typed writer did not publish a candidate: '+code)],writerReceipt};
    }
    // The supported R2000 native conversion can retain actual ACIS REGION
    // blocks that the typed encoder cannot emit. Do not substitute a
    // primitive rendition; require a real receiver and disclose the path.
    if(!native&&version==='AC1015'&&writerReceipt.omissions.MODELER_GEOMETRY>0){
      const recovery=await nativeRecovery(writerReceipt,'modeler records omitted by typed conversion');
      const carrier=recovery?.nativeGraphAudit?.modelerPayloads;
      if(carrier?.expected>0&&carrier.matched===carrier.expected)return recovery;
    }
    const output=m.FS.readFile(files[2]);if(requireDwg(output)!==version)throw Error('Typed writer emitted a different DWG version');
    if(writerReceipt.emittedEntities===0&&(writerReceipt.capturedEntities>0||source?.inventory.objects.some(o=>o.entity))){
      const recovery=await nativeRecovery(writerReceipt,'no drawing entities encoded');
      return recovery||{requiresConversion:true,sourceSha256,writerReceipt,issues:[...issues,issue('TYPED_EMPTY_OUTPUT','No source drawing entity was encoded; original retained','omitted')]};
    }
    // An independent native decoder, not the writer's own reader, controls
    // acceptance of the actual binary and the intended patch values.
    const reader='separate-codec-typed-copy-readback',readbackStarted=performance.now();
    let readback;
    try{readback=await executeCodec({op:'probe',payload:{bytes:output,includeNativeGraph:native}},createReader);}catch(error){return {requiresConversion:true,sourceSha256,writerReceipt,issues:[...issues,issue('TYPED_RECEIVER_FAILED',error.message)],editVerification:native?nativePatchVerification(patches,null,reader):null};}
    const projection=compareProjectedRecords(expectedProjection,readback.projection,{mapping:writerReceipt.mapping});for(const observation of projection.issues)issues.push(observation);for(const observation of readback.issues)issues.push(observation);
    let nativeGraphAudit=null,editVerification=null;
    if(source){const graph=compareNativeGraph(source.inventory,readback.inventory,{mapping:writerReceipt.mapping,patches});for(const observation of graph.issues)issues.push(observation);nativeGraphAudit=graph.summary;
      editVerification=nativePatchVerification(patches,graph,reader);
      if(editVerification.status==='failed'){
        timings.readbackAndVerificationMs=performance.now()-readbackStarted;
        return {requiresConversion:true,sourceSha256,writerReceipt,nativeGraphAudit,editVerification,projectionAudit:projection.summary,issues,timings};
      }}
    if(writerReceipt.emittedEntities===0)issues.push(issue('TYPED_NO_SOURCE_ENTITIES_ENCODED','Reconstructed binary contains no emitted drawing entities; original source geometry may be omitted.','omitted'));
    for(const [family,count] of Object.entries(writerReceipt.omissions))if(count)issues.push(issue('TYPED_OMISSION',family+': '+count,'omitted'));
    issues.unshift(issue('TYPED_RECONSTRUCTION_COPY','Typed table/block/entity reconstruction; handles may remap and unsupported native graph fields may be omitted. Original retained.','changed'));
    timings.readbackAndVerificationMs=performance.now()-readbackStarted;
    return {bytes:output,inventory:readback.inventory,patches,sourceSha256,outputSha256:await sha256(output),version,issues,writerReceipt,nativeGraphAudit,editVerification,projectionAudit:projection.summary,timings,elapsedMs:performance.now()-started,verification:reader,codec:'libdxfrw-typed-copy+differential-libredwg'};
  }finally{for(const p of files)try{m.FS.unlink(p);}catch{}}
}
