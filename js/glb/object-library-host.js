// Brings the GLB files of placed objects on screen: reads each one once, when it is first needed.
import {objectLibrary} from '../../geometry/solid-record-mesh.js';
import {binaryGlbReference} from '../../core/engineering/glb-reference.js';
import {MAX_OBJECT_FILE_BYTES,objectFileId} from '../../core/engineering/object-files.js';
import {readObjectParts,objectMeasure} from './object-library.js';
export function attachObjectLibrary({getEngine,changed,status}){
 const reading=new Map(),failed=new Set();
 const request=id=>{
  if(objectLibrary.has(id))return Promise.resolve();if(reading.has(id))return reading.get(id);
  const file=()=>getEngine()?.getState().model.objectFiles?.find(f=>f.id===id);if(failed.has(id))return Promise.resolve();
  // One turn later, because a new project shows its parts while it is being put in place.
  const job=Promise.resolve().then(async()=>{
   const f=file();if(!f)return;const {parts}=await readObjectParts(f.bytes);objectLibrary.set(id,parts);changed();
  }).catch(e=>{failed.add(id);status('A placed file could not be read: '+e.message,'error');}).finally(()=>reading.delete(id));
  reading.set(id,job);return job;
 };
 objectLibrary.request=request;
 return ()=>{if(objectLibrary.request===request)objectLibrary.request=null;};
}
/** One GLB file, read and measured. */
export async function readObjectFile(file){
 if(!/\.glb$/i.test(file.name))throw Error('Choose a .glb file. A .gltf with separate files can be saved as .glb in Blender.');
 if(file.size>MAX_OBJECT_FILE_BYTES)throw Error('This file has '+Math.round(file.size/1048576)+' MB; the limit is 64 MB for each file');
 const bytes=await file.arrayBuffer();let read;
 try{read=await readObjectParts(bytes);}catch(e){throw Error(/DRACO|meshopt|KTX2/i.test(e.message)?'This file is compressed (Draco, Meshopt or KTX2). Save it again without compression.':'The file could not be read: '+e.message);}
 const id=await objectFileId(bytes);if(!objectLibrary.has(id))objectLibrary.set(id,read.parts);
 return {...binaryGlbReference(file.name,bytes),id,title:file.name.replace(/\.glb$/i,'').replace(/[_-]+/g,' ').trim()||'Object',...objectMeasure(read.box)};
}
