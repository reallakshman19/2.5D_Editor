import {createNativeEditControls} from './three-edit-native-controls.js';
// Same WCS transform UI and kernels as 3D Edit; only the viewport adapter differs.
export function createViewerNativeTransform({stage,renderer,getSession,commit,status,active,cancelTools}){
 const host=document.createElement('div');host.className='shared-native-transform';host.dataset.geometryControls='true';Object.assign(host.style,{position:'absolute',top:'12px',right:'12px',zIndex:'8',maxWidth:'min(320px, 90%)',maxHeight:'calc(100% - 24px)',overflow:'auto'});stage.append(host);for(const event of ['pointerdown','pointerup','click','dblclick','contextmenu'])host.addEventListener(event,e=>e.stopPropagation());
 const launcher=document.createElement('div');launcher.className='designer-context-menu';launcher.setAttribute('aria-label','Shared native commands');Object.assign(launcher.style,{position:'static'});host.append(launcher);
 const panel=document.createElement('div');panel.className='designer-context-menu';Object.assign(panel.style,{position:'static'});host.append(panel);panel.hidden=true;panel.style.display='none';
 let controls=null,opened=false,observedSelection=null,unsubscribeSelection=null;
 const available=()=>active()&&getSession()?.hasDocument()&&Boolean(getSession().selectionManager?.count);
 const selection={getIds:()=>getSession()?.selectionManager?.getIds()||[],get count(){return this.getIds().length;},get primaryId(){return getSession()?.selectionManager?.primaryId;}};
 const close=()=>{opened=false;controls?.hide();panel.hidden=true;panel.style.display='none';};
 function refresh(){const manager=getSession()?.selectionManager;if(manager!==observedSelection){unsubscribeSelection?.();observedSelection=manager;unsubscribeSelection=manager?.subscribe?.(()=>refresh());}host.hidden=!available();if(!available())close();else if(opened)controls?.refresh();}
 function open(kind,initialIntent=null){if(!available())throw Error('Select native geometry');cancelTools?.();opened=true;panel.hidden=false;panel.style.display='';controls??=createNativeEditControls({host:panel,canvas:stage,renderer,getSession,selection,commit,status,active:()=>opened&&available()});if(initialIntent)controls.restoreDraft(initialIntent);else controls.operation(kind);controls.refresh();}
 for(const kind of ['move','rotate','copy','delete']){const b=document.createElement('button');b.type='button';b.textContent='WCS '+kind[0].toUpperCase()+kind.slice(1);b.onclick=()=>{try{open(kind);}catch(e){status(e.message);}};launcher.append(b);}
 const end=document.createElement('button');end.type='button';end.textContent='Close native transform';end.onclick=close;panel.append(end);
 const unsubscribe=getSession()?.subscribe?.(()=>refresh());refresh();
 return {open,close,refresh,isOpen:()=>opened&&available(),captureDraft:()=>opened?controls?.captureDraft():null,destroy(){unsubscribe?.();unsubscribeSelection?.();controls?.destroy();host.remove();}};
}
