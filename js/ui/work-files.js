import {projectFileStem} from '../../core/engineering/project-filenames.js';

// The file on disk behind the open drawing and the open model. Chrome and Edge can write
// back to it; other browsers have no such API and keep downloading.
const open={drawing:null,model:null};
const TYPES={drawing:[{description:'DXF drawing',accept:{'application/dxf':['.dxf']}}],model:[{description:'3D Solid Plan project',accept:{'application/json':['.solidplan']}}]};
const EXTENSIONS=/\.(dxf|dwg|glb|gltf|pcf|pcfx|uxml|uxmlgz|uxmlz|gz|xml|json|sjson)$/i,PROJECT=/\.(solidplan|eng\d+d)$/i;
/** A saved project, also one saved under the extension used before the product was renamed. */
export const isProjectFile=name=>PROJECT.test(name);
/** The file dialogs do not filter by extension: that would hide projects saved under the earlier one. */
export const canOpen=name=>EXTENSIONS.test(name)||isProjectFile(name);
export const projectFileName=name=>projectFileStem(name,'piping-project')+'.solidplan';
export const canWriteFiles=()=>typeof globalThis.showSaveFilePicker==='function';
export const fileName=kind=>open[kind]?.name||null;
export const forgetFile=kind=>{open[kind]=null;};
export const rememberFile=(kind,handle)=>{open[kind]=handle||null;};
const cancelled=e=>e?.name==='AbortError';
/** Must be the first step after the click: the browser only allows a file dialog then. */
export async function targetFile(kind,name,{as=false}={}){
 let handle=as?null:open[kind];
 if(handle){if(await handle.requestPermission?.({mode:'readwrite'})==='denied')throw Error('No permission to write '+handle.name);return handle;}
 try{return await globalThis.showSaveFilePicker({id:kind,suggestedName:name,types:TYPES[kind]});}catch(e){if(cancelled(e))return null;throw e;}
}
export async function writeFile(kind,handle,data){
 const stream=await handle.createWritable();
 try{await stream.write(data);await stream.close();}catch(e){await stream.abort?.().catch(()=>{});throw e;}
 open[kind]=handle;return handle.name;
}
/** Opens the browser's file dialog (Chrome and Edge). Resolves {file,handle} or null. */
export async function chooseFile(){
 try{const [handle]=await globalThis.showOpenFilePicker({id:'open'});return {file:await handle.getFile(),handle};}catch(e){if(cancelled(e))return null;throw e;}
}
