import {canWriteFiles,targetFile,writeFile} from '../ui/work-files.js';
import {chooseDwgSave} from '../ui/cad/dwg-save.js';
// Save for the drawing and for the model: back into the file it came from where the browser can
// do that (Chrome, Edge), a download elsewhere. The file dialog comes first, because the browser
// allows it only right after the click. Both resolve true once the work is saved.
async function intoFile(kind,name,as,status,write){
 try{const handle=await targetFile(kind,name,{as});if(!handle)return false;await write(handle);status('Saved '+handle.name,'ok');return true;}
 catch(e){status(/source DXF version|source version/.test(e.message)?'This DXF version cannot hold the new styles. Use Export, DXF version.':'Not saved: '+e.message,'error');return false;}
}
export async function saveDrawing(cad,status,{as=false}={}){
 if(cad.session.dwgBinding){chooseDwgSave(cad.session,status);return true;}
 if(!canWriteFiles()){const out=await cad.submitSaveDxf();return Boolean(out)&&out.delivery!=='download-failed';}
 return intoFile('drawing',cad.session.sourceName,as,status,async handle=>{const out=await cad.session.submitSave(null,{toFile:true});cad.session.markSaved(out,await writeFile('drawing',handle,out.bytes));});
}
export async function saveModel(workspace,status,{as=false}={}){
 if(!canWriteFiles())return Boolean(await workspace.saveProject());
 const name=workspace.projectName().replace(/[\\/:*?"<>|]+/g,'-').replace(/\.eng25d$/i,'')+'.eng25d';
 return intoFile('model',name,as,status,async handle=>{const {text,model}=await workspace.serializeProject();await writeFile('model',handle,text);workspace.markFiled(model);});
}
