// Loads the selection bar when something is selected for the first time, and connects it to the
// 2D / Smart 2D canvas. 3D Edit makes its own connection in three-edit-tab.js.
import {isRoomPart} from '../../core/engineering/shape-solid.js';
import {sharedGeometryActions} from './shared-engineering-edit-controller.js';
export function lazySelectionBar(options){
 let bar=null,loading=null,gone=false,clicked=null;
 const load=()=>loading??=import('../edit/index.js').then(m=>{if(!gone)bar=m.createSelectionBar({...options,clicked});return bar;}).catch(e=>{loading=null;options.status('The selection bar could not be loaded: '+e.message,'error');return null;});
 const refresh=()=>{if(bar)bar.refresh();else if(options.source()&&!options.busy())void load().then(b=>b?.refresh());};
 // Until the bar is there, a click or key that selects something is noticed here.
 const first=e=>{if(e.type==='pointerup')clicked={x:e.clientX,y:e.clientY};if(bar)for(const n of ['pointerup','keyup'])window.removeEventListener(n,first,true);else requestAnimationFrame(refresh);};for(const e of ['pointerup','keyup'])window.addEventListener(e,first,true);
 return {refresh,
  open(kind,draft=null){void load().then(b=>{if(!b)return;b.refresh();requestAnimationFrame(()=>requestAnimationFrame(()=>draft?b.resume(draft):b.open(kind)));});},
  /** One operation of a wall, slab or object: in the bar itself, or in a small form of its own. */
  solid(op){
   if(['move','rotate','copy','stretch','scale','delete'].includes(op))return this.open(op);
   const s=options.source();void import('../edit/index.js').then(m=>{
    if(op==='opening')return options.openTool?.('opening');if(!s||s.native)return;
    if(op==='array')m.openArrayPanel({host:options.host,renderer:options.renderer,getEngine:()=>s.engine,ids:s.ids,status:options.status});
    else if(op==='material')m.openMaterialPanel({host:options.host,getEngine:()=>s.engine,selection:()=>options.source()?.ids||[],status:options.status});
   }).catch(e=>options.status('This tool could not be loaded: '+e.message,'error'));
  },
  /** Change, Match or Swap for what is picked, as a typed command. */
  change(kind){
   const s=options.source();if(!s)return options.status('Pick a part first','active')??false;if(s.native)return options.status('This works on pipes and steel, not on a flat drawing','active')??false;
   void load().then(b=>{if(!b)return;b.refresh();requestAnimationFrame(()=>requestAnimationFrame(()=>b.change(kind)));});return true;
  },
  close(){bar?.close();},isOpen:()=>Boolean(bar?.isOpen()),captureDraft:()=>bar?.captureDraft()??null,
  destroy(){gone=true;for(const e of ['pointerup','keyup'])window.removeEventListener(e,first,true);bar?.destroy();bar=null;}};
}
/**
 * Picking with a rectangle, loaded when the pointer first comes over the view. whole() picks everything that belongs to a part.
 */
export function lazyMarquee({container,engine,...options}){
 let marquee=null,gone=false;const {components,select,status,native=()=>false}=options,failed=e=>status('Picking could not be loaded: '+e.message,'error');
 const words=(m,ids)=>{if(native())return ids.length+' drawing part'+(ids.length===1?'':'s')+' picked';const chosen=new Set(ids);return m.pickText(engine().getState().model,components().filter(c=>chosen.has(c.id)));};
 const load=()=>void import('../edit/index.js').then(m=>{if(!gone)marquee=m.createModelMarquee({...options,container,describe:ids=>words(m,ids)});}).catch(failed);
 container.addEventListener('pointermove',load,{once:true});
 return {isOpen:()=>Boolean(marquee?.isOpen()),
  whole(part,alone=()=>{}){void import('../edit/index.js').then(m=>{const ids=m.wholeScope(engine().getState().model,components(),part);if(ids.length<2)return alone();select(ids,part.id);status(words(m,ids),'ok');}).catch(failed);},
  /** Takes the whole line of what is picked, everything alike, or everything. */
  widen(kind){void import('../edit/index.js').then(m=>{
   const all=components(),own=options.selected(),picked=all.filter(c=>own.includes(c.id)),model=engine()?.getState().model;
   if(kind!=='all'&&native())return status('This works on pipes and steel, not on a flat drawing','active');if(kind!=='all'&&!picked.length)return status('Pick a part first','active');
   const ids=kind==='all'?all.filter(c=>c.type!=='GUIDE').map(c=>c.id):[...new Set(picked.flatMap(c=>kind==='line'?m.wholeScope(model,all,c):m.alikeScope(model,all,c)))];
   if(!ids.length)return status('There is nothing to pick','active');select(ids,picked.at(-1)?.id??ids[0]);status(words(m,ids),'ok');}).catch(failed);},
  destroy(){gone=true;container.removeEventListener('pointermove',load);marquee?.destroy();}};
}
const DRAWING_MORE=[['Stretch','stretch'],['Scale','scale'],['Array','array'],['Trim','trim'],['Extend','extend'],['Join','join'],['Explode','explode'],['Match properties','matchprop']];
const SOLID_ICONS={opening:'opening',array:'array',material:'material'};
/** What a selected part offers besides the buttons the bar has itself. */
export const partActions=(part,run)=>part?sharedGeometryActions(part).filter(([label])=>!['Move','Rotate','Copy','Delete','Stretch'].includes(label)).map(([label,op])=>({label:label==='Edit attachment'?'Position on pipe':label,run:()=>run(part,op),...(op==='elbow'?{icon:'fillet',primary:true}:SOLID_ICONS[op]&&isRoomPart(part)?{icon:SOLID_ICONS[op]}:{})})):[];

export function createViewerSelectionBar({container,renderer,cad,engine,selection,isActive,components,pick,hud,sharedEdit,edit,commitDrawing,selectDrawing,selectNone,status,showModel,openTool,canPick,selectMany,resolver}){
 const host=container.parentElement;
 let watched=null,unwatch=null;
 const watch=()=>{const m=cad().session?.selectionManager;if(m!==watched){unwatch?.();watched=m;unwatch=m?.subscribe?.(()=>bar.refresh());}};
 const source=()=>{
  watch();if(!isActive())return null;
  if(cad().hasDocument()){const s=cad().session,ids=s.selectionManager?.getIds()||[];return ids.length?{native:true,session:s,owner:s.document,revision:s.document.revision,ids}:null;}
  const ids=selection();return ids.length&&engine()?{native:false,engine:engine(),owner:engine().getState().model,ids}:null;
 };
 const busy=()=>{const h=hud()?.getState?.();return cad().isAnyToolActive()||Boolean(sharedEdit()?.isOpen())||Boolean(h&&!['idle','cad-tool',undefined].includes(h.mode));};
 const bar=lazySelectionBar({host,container,renderer,source,busy,status,components,commitDrawing,openTool,resolver,choose:selectMany,
  panning:()=>Boolean(cad()._panArbitrator?.isSpacePanning?.()),snapOn:()=>cad().getSnapController()?.isSnapEnabled?.()??true,
  grip:ev=>cad().hasDocument()&&cad().gripController?.pickScreenGrip?.(ev),pickId:ev=>pick(ev)?.comp?.id,removeModelPart:part=>edit(part,'delete'),clear:selectNone,
  // In the drawing a press never reaches the selection rectangle, so a plain click is passed on here. In the model the page's own click does it.
  select:id=>{if(cad().hasDocument())selectDrawing(id);},
  guideMatch:()=>edit(components().find(c=>c.id===selection().at(-1)),'guide-matchprop'),
  actions(subject){
   if(!subject.native)return partActions(subject.part,edit);
   const tool=id=>()=>{cad().activateModifyTool(id);},list=[{label:'Mirror',icon:'mirror',run:tool('mirror')},{label:'Offset',icon:'offset',run:tool('offset')},...DRAWING_MORE.map(([label,id])=>({label,run:tool(id)}))];
   if(subject.entities.some(e=>['LINE','POLYLINE','LWPOLYLINE','POINT','CIRCLE','INSERT'].includes(String(e.type).toUpperCase())))list.push({label:'To model',icon:'model',primary:true,run:async()=>{const m=await import('../edit/index.js');m.openToModel(host,{session:subject.session,entities:subject.entities,getEngine:engine,status,showModel});}});
   return list;
  }});
 const marquee=lazyMarquee({container,renderer,engine,components,selected:selection,select:selectMany,status,active:()=>canPick()&&!bar.isOpen(),panning:()=>Boolean(cad()._panArbitrator?.isSpacePanning?.())});
 const off=[cad().session?.subscribe?.(()=>bar.refresh()),engine()?.subscribe?.(()=>bar.refresh())];
 return {...bar,whole:marquee.whole,widen:marquee.widen,destroy(){marquee.destroy();for(const f of off)f?.();unwatch?.();bar.destroy();}};
}
