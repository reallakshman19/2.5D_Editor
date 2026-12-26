// Opens the member tool and the section catalogue. Both are loaded on first use, together with
// the selection bar.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {readObjectFile} from '../glb/object-library-host.js';
import {isTrayRoute} from '../../core/engineering/steel-member-edit.js';
import {whileOpening} from './tool-opening.js';
import {hudTools} from './hud-tools.js';
import {installOrbit} from './orbit-tool.js';
const ROUTE=/^route:(.*):seg:[^:]*$/;
export function createMemberTools(shell){
 const status=(text,tone)=>shell.setViewerStatus(text,tone),load=()=>import('../edit/index.js'),failed=e=>status('This tool could not be loaded: '+e.message,'error');
 const openProfile=(section=null,trays=false,role=null)=>whileOpening(load().then(m=>{shell.cancelTool();m.openProfileTool({trays,role,host:document.getElementById('hifi-viewer-stage'),hud:()=>shell.getHudApi(),renderer:shell.renderer,getEngine:()=>shell.getRouteEngine(),selected:()=>shell.getSelectedComponent(),status,section});}).catch(failed));
 /** With members selected, a section can also be given to them. */
 function assignment(){
  const engine=shell.getRouteEngine(),steel=new Set(engine.getRoutes().filter(r=>r.spec?.custom?.['STEEL-SECTION']&&!isTrayRoute(r)).map(r=>r.id)),ids=[...new Set(shell.getSharedSelection().map(id=>ROUTE.exec(id)?.[1]).filter(id=>steel.has(id)))];if(!ids.length)return null;
  return {label:ids.length===1?'the selected member':'the '+ids.length+' selected members',run:async section=>{try{if(await engine.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds:ids,values:{section}},{source:'section-catalogue'}),{isCurrent:()=>shell.getRouteEngine()===engine}))status(section+' used for '+ids.length+(ids.length===1?' member':' members'),'ok');}catch(e){status(e.message,'error');}}};
 }
 const openSections=()=>load().then(m=>{const assign=assignment(),current=shell.getSelectedComponent()?.attributes?.['STEEL-SECTION'];m.openSectionCatalogue({selected:current,assign,use:id=>void openProfile(id)});}).catch(failed);
 const host=()=>document.getElementById('hifi-viewer-stage'),common=()=>({host:host(),hud:()=>shell.getHudApi(),renderer:shell.renderer,getEngine:()=>shell.getRouteEngine(),selected:()=>shell.getSelectedComponent(),status});
 const start=open=>()=>whileOpening(load().then(m=>{shell.cancelTool();open(m);}).catch(failed));
 /** The tools of rooms and objects, by the name of their button. */
 const room=Object.fromEntries([['wall','WALL'],['slab','SLAB'],['extrude','EXTRUSION'],['opening','OPENING']].map(([id,kind])=>[id,start(m=>m.openShapeTool({kind,...common()}))]));
 room.object=start(m=>m.openObjectTool({...common(),readFile:readObjectFile}));room.material=start(m=>m.openMaterialPanel({...common(),selection:()=>shell.getSharedSelection()}));
 room.tray=()=>openProfile(null,true);
 // Fittings find the pipe themselves. The pipe tools show their size, schedule and class as long as they run.
 const resolver=()=>shell.getCatalogueResolver(),elbow=corner=>shell.autoBendRoute({source:'corner',view:{selectedComponent:corner}});
 const openTee=start(m=>m.openProductionTeeTool({...common(),query:shell.queryRouteSpatial,resolver}));
 hudTools.openTeeFromSnap=(run,isCurrent)=>whileOpening(load().then(m=>{
  if(!isCurrent())return false;
  const initialRun=m.resolveTeeRunPick(shell.getRouteEngine().getState().model,run);
  shell.cancelTool();
  try{m.openProductionTeeTool({...common(),query:shell.queryRouteSpatial,resolver,initialRun});return true;}
  catch(error){failed(error);return false;}
 }));
 hudTools.place=kind=>start(m=>m.openPlaceTool({kind,...common(),resolver,elbow,open:hudTools.place,openTee}))();
 hudTools.connectBranch=start(m=>m.openBranchConnectionTool({...common(),query:shell.queryRoutePorts,openTee}));
 let strip=null,shown='';
 hudTools.state=state=>{const mode=state.visible&&['line-draw','polyline-draw'].includes(state.mode)?state.mode:'';
  if(mode!==shown){shown=mode;strip?.close();strip=null;if(mode)void load().then(m=>{if(shown===mode&&!strip)strip=m.openPipeStrip({...common(),resolver});}).catch(failed);}else strip?.update(state);};
 const orbitButton=document.getElementById('hifi-btn-orbit'),orbit=orbitButton&&installOrbit({button:orbitButton,renderer:()=>shell.renderer,status,canUse:()=>document.getElementById('hifi-shell')?.dataset.mode!=='draw'});
 const record=document.getElementById('hifi-btn-change-record');if(record)record.onclick=()=>load().then(m=>m.openChangeRecord({model:shell.getRouteEngine().getState().model,name:document.querySelector('#hifi-document>:first-child')?.textContent})).catch(failed);
 return {openProfile:()=>openProfile(),openSteel:role=>openProfile(null,false,role),openSections,room,status,orbit};
}
