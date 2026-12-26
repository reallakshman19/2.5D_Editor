import {applyView,parkDrawing,readView,resumeDrawing,drawingDirty} from './drawing-park.js';
import {mayCloseDrawing} from '../ui/unsaved-work-dialog.js';
import {saveDrawing,saveModel} from './save-work.js';
import {canOpen,chooseFile,fileName,isProjectFile,rememberFile} from '../ui/work-files.js';
// Which of the two open documents is on screen, and one Open, New and Save for both.
export function createWorkModes({cad,engine,workspace,beginSourceIntent,hasShownModel,showReference,cancelHud,select,refresh,openText,openGlb,showOpen,status,mayClose=mayCloseDrawing}){
 let modelView=null;
 const listeners=new Set(),changed=()=>listeners.forEach(fn=>fn());
 const modelEmpty=()=>{const m=engine()?.getState().model;return !(m?.routes?.length||m?.components?.length||m?.guides?.length||m?.reference||m?.uxmlSource||hasShownModel());};
 const drawingActive=()=>cad.hasDocument()||!cad.parked&&!workspace()?.isPiping()&&modelEmpty();
 /** Smart 2D Model: the drawing is set aside and the model's own reference comes back with it. */
 function showModel(){
  parkDrawing(cad);cancelHud();const ref=engine()?.getState().model.reference;if(ref?.components&&!hasShownModel())showReference(ref);
  select(null,null,'piping-workspace');refresh('piping-workspace');return !cad.hasDocument();
 }
 /** 2D Draw: the drawing on screen, the one set aside, or a blank one. */
 function showDrawing(){if(!cad.hasDocument()){modelView=modelEmpty()?null:readView(cad._ctx);beginSourceIntent();if(!resumeDrawing(cad))cad.newBlankDocument('drawing-2d.dxf');}changed();}
 const mayReplaceDrawing=async()=>!drawingDirty(cad)||mayClose(cad);
 async function newDrawing(){if(drawingDirty(cad)&&!await mayReplaceDrawing())return;beginSourceIntent();cad.newBlankDocument('drawing-2d.dxf');changed();}
 async function newModel(){if(await workspace().newProject())status('New model','ok');changed();}
 /** Opens any file the app knows. The drawing or the model it replaces is asked about, the other stays open. */
 async function openFile(file,handle=null){
  if(!canOpen(file.name)){status('This file type cannot be opened: '+file.name,'error');return;}
  const type=file.name.toLowerCase().split('.').pop();
  if(type==='dxf'||type==='dwg'){
   if(!await mayReplaceDrawing())return;
   await openText(file,file.name);if(cad.session.sourceName===file.name)rememberFile('drawing',type==='dxf'?handle:null);
  }else if(isProjectFile(file.name)){if(await workspace().openProject(file))rememberFile('model',handle);}
  else if(type==='glb'||type==='gltf')await openGlb(file);
  else await openText(file,file.name);
  changed();
 }
 async function open(){if(typeof globalThis.showOpenFilePicker!=='function')return showOpen();const picked=await chooseFile();if(picked)await openFile(picked.file,picked.handle);}
 async function save({as=false}={}){
  const drawing=cad.hasDocument();
  if(!drawing&&modelEmpty()&&!workspace()?.isModelDirty()){status('Nothing to save yet','idle');return false;}
  const saved=drawing?await saveDrawing(cad,status,{as}):await saveModel(workspace(),status,{as});changed();return saved;
 }
 /** The model as it was left; false when there is nothing to go back to. */
 function restoreModelView(){const view=modelView;modelView=null;if(!view)return false;cad._ctx.setViewerMode(view.mode);return applyView(cad._ctx,view);}
 return {hasDrawing:()=>cad.hasDocument(),restoreModelView,forgetModelView(){modelView=null;},showModel,showDrawing,newDrawing,newModel,open,openFile,save,changed,
  // 'draw' or 'model'; 3D Edit shows whichever of the two was on screen.
  current:()=>drawingActive()?'draw':'model',isPiping:()=>Boolean(workspace()?.isPiping()),
  workspace:()=>workspace()?.workspace(),setWorkspace(id){workspace()?.setWorkspace(id);changed();},isEmpty:modelEmpty,
  renameModel:name=>workspace()?.renameProject(name),
  document:()=>drawingActive()?{name:cad.session.sourceName||'New drawing',dirty:cad.session.isDirty(),renameable:false}:{name:workspace()?.projectName()||fileName('model')||'New model',dirty:Boolean(workspace()?.isModelDirty()),renameable:true},
  otherDirty:()=>drawingActive()?Boolean(workspace()?.isModelDirty()):drawingDirty(cad),
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
}
