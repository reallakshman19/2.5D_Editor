import {requireDwg,sha256,DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {simpleGeometryInput,verifySimpleGeometry,verifyProjectedGeometry} from '../../formats/dwg/simple-creation.js';
import {executeCodec} from './codec-engine.js';

// This optional local encoder deliberately never handles native patch/rewrite.
// Its output is always read back by the separate LibreDWG receiver.
export async function executeGeometryCopy(job,createWriter,createReader){
  if(job.op!=='create-simple')throw Error('Geometry-copy writer cannot rewrite native DWG source');
  const {version}=job.payload,bytes=new Uint8Array(job.payload.bytes),started=performance.now();
  if(!DWG_VERSIONS.includes(version))throw Error('Choose an exact supported DWG target');
  const simple=simpleGeometryInput(bytes,{extended:true});
  const input=[simple.units+' '+simple.items.length,...simple.items.map(i=>[i.type,i.values.length,...i.values].join(' '))].join('\n');
  const m=await createWriter();
  try{
    m.FS.writeFile('/geometry.txt',new TextEncoder().encode(input));
    const flags=m.ccall('bridge_geometry_copy','number',['string','string','string'],['/geometry.txt','/result.dwg',version]);
    if(flags!==0)throw Error('Geometry-copy writer failed: '+flags);
    const output=m.FS.readFile('/result.dwg');
    if(requireDwg(output)!==version)throw Error('Geometry-copy writer emitted a different version');
    const readback=await executeCodec({op:'probe',payload:{bytes:output}},createReader);
    verifyProjectedGeometry(simple,readback.projection);
    if(simple.items.every(x=>['LINE','CIRCLE','ARC','POINT'].includes(x.type)))verifySimpleGeometry(simple,readback.inventory);
    return {bytes:output,inventory:readback.inventory,patches:[],sourceSha256:await sha256(bytes),
      outputSha256:await sha256(output),version,elapsedMs:performance.now()-started,
      issues:[{code:'GEOMETRY_ONLY_COPY',stage:'create',outcome:'changed',message:'New handles, layer 0, default styles/dictionaries; model geometry and units only'},...readback.issues],
      verification:'separate-codec-geometry-readback',codec:'libdxfrw-geometry-copy+differential-libredwg'};
  }finally{for(const p of ['/geometry.txt','/result.dwg'])try{m.FS.unlink(p);}catch{}}
}
