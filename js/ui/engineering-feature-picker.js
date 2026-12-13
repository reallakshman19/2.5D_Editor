import {topofixPortModel} from '../../core/engineering/topofix-port-audit.js';
import {sourceFeatureRows,rankSourceFeatures} from '../../editor/shared-source-feature-snap.js';
import {toThree} from '../../geometry/pipe-geometry.js';
const sourceCache=new WeakMap();
// Armed one-click acquisition. All qualifying source identities are offered explicitly.
export function createEngineeringFeaturePicker({stage,renderer,getModel,getVisibleComponents}){
 const canvas=renderer._renderer.domElement;let request=null,pressed=null,consumeClick=false,previousCursor='';
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
 const cancel=()=>{if(request)canvas.style.cursor=previousCursor;request=null;pressed=null;};
 function start(options){cancel();const model=getModel();if(!model)throw Error('No engineering source');if(!Number.isFinite(options.aperture)||options.aperture<=0)throw Error('Enter a positive snap aperture in CSS pixels');request={...options,model};previousCursor=canvas.style.cursor;canvas.style.cursor='crosshair';}
 function down(e){consumeClick=false;if(!request||e.target!==canvas||e.button!==0)return;pressed={id:e.pointerId,x:e.clientX,y:e.clientY};stop(e);}
 function up(e){if(!request||!pressed||pressed.id!==e.pointerId)return;const r=request,p=pressed;stop(e);consumeClick=true;cancel();try{if(getModel()!==r.model||!r.live())throw Error('Source changed; pick again');if(Math.hypot(p.x-e.clientX,p.y-e.clientY)>4)throw Error('Click a source feature without dragging');let features=sourceCache.get(r.model);if(!features){features=sourceFeatureRows(topofixPortModel(r.model));sourceCache.set(r.model,features);}const rect=canvas.getBoundingClientRect(),cam=renderer._camera;cam.updateMatrixWorld(true);const visible=getVisibleComponents?new Set(getVisibleComponents().map(c=>c.id)):null;const project=q=>{const world=toThree(q),ndc=world.clone().project(cam),depth=-world.clone().applyMatrix4(cam.matrixWorldInverse).z;return {x:(ndc.x+1)*rect.width/2,y:(1-ndc.y)*rect.height/2,depth,visible:depth>0&&ndc.z>=-1&&ndc.z<=1&&Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1};};r.onCandidates(rankSourceFeatures(features,{x:e.clientX-rect.left,y:e.clientY-rect.top},r.aperture,project,r.anchor,r.plane,visible));}catch(err){r.onError(err.message);}}
 function click(e){if(consumeClick){consumeClick=false;if(e.target===canvas)stop(e);}}
 function key(e){if(request&&e.key==='Escape'){stop(e);cancel();}}
 const listeners=[['pointerdown',down],['pointerup',up],['pointercancel',cancel],['click',click],['keydown',key]];for(const [n,h] of listeners)stage.addEventListener(n,h,true);
 return {start,cancel,destroy(){cancel();for(const [n,h] of listeners)stage.removeEventListener(n,h,true);}};
}
