// The GLB files that placed objects show. Each file is kept once in the project, named by its
// content, however often it is placed. The bytes stay beside the model: edits, undo records and
// background workers carry only the name of the file.
import {binaryGlbReference,glbReferenceBytes,portableGlbReference,validGlbReference} from './glb-reference.js';
import {PLACED_OBJECT} from './placed-object.js';
export const OBJECT_FILE_KIND='objectFile';
export const MAX_OBJECT_FILE_BYTES=64*1024*1024;
const numbers=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export const validObjectFile=f=>validGlbReference(f)&&typeof f.id==='string'&&f.id.startsWith('glb-')&&typeof f.title==='string'&&numbers(f.sizeMm)&&numbers(f.footMm);
export async function objectFileId(bytes){const d=await crypto.subtle.digest('SHA-256',bytes);return 'glb-'+Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,'0')).join('');}
const fields=f=>({id:f.id,title:f.title,sizeMm:f.sizeMm,footMm:f.footMm});
export const binaryObjectFile=f=>f.bytes instanceof ArrayBuffer?f:{...binaryGlbReference(f.name,glbReferenceBytes(f)),...fields(f)};
export const portableObjectFile=f=>({...portableGlbReference(f),...fields(f)});
/** Files that a part in the model, or one that undo or redo can bring back, still shows. */
export function usedObjectFiles(model,history){
 const files=model?.objectFiles;if(!files?.length)return files;
 const used=new Set(),see=c=>{if(c?.type===PLACED_OBJECT)used.add(c.geometry?.fileId);};
 for(const c of model.components||[])see(c);
 for(const k of ['undoStack','redoStack'])for(const r of history?.[k]||[])for(const c of r.patch?.model?.components||[]){see(c.before?.v);see(c.after?.v);}
 return files.every(f=>used.has(f.id))?files:files.filter(f=>used.has(f.id));
}
/** The model as it goes into a file: only files in use, as text. */
export function portableObjectModel(model,history){
 if(!Object.hasOwn(model,'objectFiles'))return model;
 const {objectFiles,...rest}=model,files=usedObjectFiles(model,history);return files?.length?{...rest,objectFiles:files.map(portableObjectFile)}:rest;
}
/** Leaves out what is not a file, and says so; a placed object whose file is missing stays as a box. */
export function checkedObjectModel(model,warnings){
 let out=model;const list=model.objectFiles;
 if(list!==undefined){
  const seen=new Set(),good=Array.isArray(list)?list.filter(f=>validObjectFile(f)&&!seen.has(f.id)&&seen.add(f.id)):[];
  if(!Array.isArray(list)||good.length!==list.length){warnings.push('Object files that can not be read were left out');const {objectFiles,...rest}=model;out=good.length?{...rest,objectFiles:good}:rest;}
 }
 const have=new Set((out.objectFiles||[]).map(f=>f.id)),missing=(out.components||[]).filter(c=>c.type===PLACED_OBJECT&&!have.has(c.geometry?.fileId));
 if(missing.length)warnings.push(missing.length+(missing.length===1?' placed object is':' placed objects are')+' shown as a box: the GLB file is not in this project');
 return out;
}
