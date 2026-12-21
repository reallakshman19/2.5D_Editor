import {requireDwg,sha256} from '../../formats/dwg/probe.js';
import {diffProjection} from '../../formats/dwg/diff.js';
import {repairLegacyTextProjection} from '../../formats/dwg/projection-repair.js';
import {simpleGeometryInput,verifySimpleGeometry} from '../../formats/dwg/simple-creation.js';
import {compareProjectedRecords} from '../../formats/dwg/projection-audit.js';
import {compareNativeGraph,nativePatchVerification} from '../../formats/dwg/native-graph-audit.js';
import {compareInventory} from '../../formats/dwg/compatibility.js';
import {createOpenProjectionSink} from './open-projection-sink.js';
const CRITICAL=128;
const IO_ERROR=4096;
const file=(m,path)=>m.FS.readFile(path);
const json=(m,path)=>JSON.parse(new TextDecoder().decode(file(m,path)));
const ccall=(m,name,types,args)=>m.ccall(name,'number',types,args);
function flag(flags,stage,issues){
  if(flags>=CRITICAL||flags<0)throw Error(stage+' failed: codec flags '+flags);
  if(flags)issues.push({code:'CODEC_FLAGS',stage,outcome:'unknown',message:'LibreDWG flags '+flags});
}
function read(m,bytes,dxf,issues,graph=false){
  m.FS.writeFile('/input',bytes,{canOwn:true});
  flag(ccall(m,'bridge_open',['string','number'],['/input',dxf?1:0]),'read',issues);
  flag(ccall(m,graph?'bridge_inventory_graph':'bridge_inventory',['string'],['/inventory']),'inventory',issues);
  return json(m,'/inventory');
}
function project(m,issues,opening=false){
 let result,sink;
 try{
  sink=opening?createOpenProjectionSink(m.FS):null;
  const streamed=sink?ccall(m,'bridge_project',['string'],[sink.path]):null;
  // Newer LibreDWG uses fopen_new and refuses an existing device path.
  if(sink&&streamed===IO_ERROR&&sink.size===0){sink.dispose();sink=null;}
  const flags=sink?streamed:ccall(m,'bridge_project',['string'],['/projection.dxf']);
  flag(flags,'projection',issues);
  result=sink?sink.bytes().buffer:file(m,'/projection.dxf');
 }catch(error){
  if(error instanceof RangeError)throw Error('DWG projection exceeded available memory',{cause:error});
  throw error;
 }finally{sink?.dispose();}
 const {bytes,textContinuations,mtextContinuations}=repairLegacyTextProjection(result);
 if(textContinuations)issues.push({code:'TEXT_PROJECTION_CONTINUATION',stage:'projection',outcome:'unknown',message:textContinuations+' split TEXT values rejoined; original binary retained'});
 if(mtextContinuations)issues.push({code:'MTEXT_PROJECTION_CONTINUATION',stage:'projection',outcome:'unknown',message:mtextContinuations+' MTEXT missing-group continuations restored; original binary retained'});
 if(!bytes.length)throw Error('Empty projection');
 return bytes;
}
function patch(m,p){
  const size=p.before.length*8,ptr=m._malloc(size*2);
  if(!ptr)throw Error('Patch allocation failed');
  try{
    m.HEAPF64.set(p.before,ptr/8);m.HEAPF64.set(p.after,(ptr+size)/8);
    const code=ccall(m,'bridge_patch',['string','string','string','number','number','number'],[
      p.ref.handleHex,p.ref.ownerHex,p.field,ptr,ptr+size,p.before.length]);
    if(code)throw Error('Patch rejected: '+p.ref.handleHex+' '+p.field+' ('+code+')');
  }finally{m._free(ptr);}
}
export async function executeCodec(job,createModule){
  // Always reopen immutable bytes; no mutated C heap survives the operation.
  const m=await createModule(),issues=[],started=performance.now();
  const {op,payload}=job,bytes=new Uint8Array(payload.bytes),isCreate=op==='create'||op==='create-simple';
  try{
    const version=isCreate?null:requireDwg(bytes),sourceSha256=await sha256(bytes);
    if(payload.sourceSha256&&sourceSha256!==payload.sourceSha256)throw Error('Original DWG hash mismatch');
    let simple=null,before=null;
    if(op==='create-simple'){
      simple=simpleGeometryInput(bytes);
      flag(ccall(m,'bridge_new',['number'],[simple.units]),'create new native drawing',issues);
      for(const item of simple.items){
        const ptr=m._malloc(item.values.length*8);
        if(!ptr)throw Error('Geometry allocation failed');
        try{m.HEAPF64.set(item.values,ptr/8);if(ccall(m,'bridge_add_simple',['string','number','number'],[item.type,ptr,item.values.length]))throw Error('Native creation failed: '+item.type);}
        finally{m._free(ptr);}
      }
      issues.push({code:'GEOMETRY_ONLY_COPY',stage:'create',outcome:'changed',message:'New handles, layer 0, default styles/dictionaries; model geometry and units only'});
    }else before=read(m,bytes,isCreate,issues,payload.includeNativeGraph===true||['rewrite','apply'].includes(op));
    if(op==='open'||op==='probe'){
      const projection=project(m,issues,true);
      return {version,sourceSha256,inventory:before,projection,issues,elapsedMs:performance.now()-started};
    }
    let patches=[],expectedProjection=null,projectionAudit=null,nativeGraphAudit=null,editVerification=null;
    if(op==='rewrite')try{expectedProjection=project(m,issues);}catch(error){issues.push({code:'PROJECTION_AUDIT_UNAVAILABLE',stage:'projection-audit',outcome:'unknown',message:error.message});}
    if(op==='create')expectedProjection=bytes;
    if(op==='apply'){
      // Recompute from immutable original bytes, not from a caller-selected
      // projection. Preserve the explicit conversion/recovery path on mismatch.
      const actualProjection=project(m,issues);
      if(await sha256(actualProjection)!==await sha256(new Uint8Array(payload.originalProjection))){
        return {requiresConversion:true,issues:[...issues,{code:'SOURCE_PROJECTION_MISMATCH',stage:'diff',outcome:'unknown',message:'Original projection does not match the reopened binary source; reopen or choose explicit conversion copy'}],elapsedMs:performance.now()-started};
      }
      expectedProjection=payload.editedProjection;
      const delta=diffProjection(actualProjection,payload.editedProjection,before);
      if(delta.issues.length)return {requiresConversion:true,issues:[...issues,...delta.issues],elapsedMs:performance.now()-started};
      patches=delta.patches;
      for(const p of patches)patch(m,p);
    }
    const encodeStarted=performance.now();
    flag(ccall(m,'bridge_write',['string','string'],['/output.dwg',payload.version]),'encode',issues);
    const output=file(m,'/output.dwg');
    const timings={encodeMs:performance.now()-encodeStarted,readbackAndVerificationMs:null};
    if(requireDwg(output)!==payload.version)throw Error('Codec returned a different DWG version');
    m._bridge_close();
    const reader='codec-self-read-only';
    const includeGraph=op==='apply'||!!before?.objects.some(x=>x.graph);
    const readbackStarted=performance.now();
    let after;
    try{after=read(m,output,false,issues,includeGraph);}
    catch(error){
      if(op!=='apply')throw error;
      issues.push({code:'NATIVE_RECEIVER_FAILED',stage:'readback',outcome:'unknown',message:error.message});
      timings.readbackAndVerificationMs=performance.now()-readbackStarted;
      return {requiresConversion:true,patches,sourceSha256,version:payload.version,issues,timings,
        editVerification:nativePatchVerification(patches,null,reader)};
    }
    if(simple)verifySimpleGeometry(simple,after);else{
      for(const observation of compareInventory(before,after,patches))issues.push(observation);
      if(includeGraph){
        const graph=compareNativeGraph(before,after,{patches});
        for(const observation of graph.issues)issues.push(observation);
        nativeGraphAudit=graph.summary;
        if(op==='apply')editVerification=nativePatchVerification(patches,graph,reader);
      }
      if(expectedProjection)try{
        const audit=compareProjectedRecords(expectedProjection,project(m,issues));for(const observation of audit.issues)issues.push(observation);projectionAudit=audit.summary;
      }catch(error){issues.push({code:'PROJECTION_AUDIT_UNAVAILABLE',stage:'projection-audit',outcome:'unknown',message:error.message});}
    }
    timings.readbackAndVerificationMs=performance.now()-readbackStarted;
    const receipt={patches,sourceSha256,outputSha256:await sha256(output),version:payload.version,
      issues,projectionAudit,nativeGraphAudit,editVerification,timings,elapsedMs:performance.now()-started,verification:reader};
    if(editVerification?.status==='failed')return {...receipt,requiresConversion:true};
    return {...receipt,bytes:output,inventory:after};
  } finally {
    m._bridge_close();
    for(const path of ['/input','/inventory','/projection.dxf','/output.dwg'])try{m.FS.unlink(path);}catch{}
  }
}
