// The selected objects of the open drawing, in the form the selection bar works with.
import {makeNativeCommand} from '../ui/cad/three-edit-intent.js';
import {createThreeEditPreview} from '../ui/cad/three-edit-preview.js';
import {pickCadEntityAtEvent} from '../renderer/cad-entity-pick.js';
import {computeItemBounds} from '../../formats/dxf/spatial/entity-bounds.js';
import {spatialSnapFeatures,eligibleSpatialSnapEntity} from '../../core/geometry/cad-spatial-snap-features.js';
const WORDS={LWPOLYLINE:'polyline',INSERT:'block',MTEXT:'text'},OWN_KINDS=new Set(['END','VERTEX','INSERT','CEN','MID']),MANY=4000;
const AXIS={X:{x:1,y:0,z:0},Y:{x:0,y:1,z:0},Z:{x:0,y:0,z:1}};
let snapCache={document:null,revision:null,rows:[]};
function snapRows(document){
 if(snapCache.document!==document||snapCache.revision!==document.revision){
  const rows=[];for(const e of document.entities||[]){if(!eligibleSpatialSnapEntity(e,document))continue;try{for(const f of spatialSnapFeatures(e))rows.push(f);}catch{/* an object without readable points is no snap target */}}
  snapCache={document,revision:document.revision,rows};
 }
 return snapCache.rows;
}
export function createDrawingSubject({session,ids,renderer,container,commit}){
 const document=session.document,entities=ids.map(id=>session.getEntity(id)).filter(Boolean);if(!entities.length)return null;
 let min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};
 for(const e of entities){const b=computeItemBounds(e,{document});if(!b.valid)continue;for(const k of ['x','y','z']){min[k]=Math.min(min[k],b.min[k]??0);max[k]=Math.max(max[k],b.max[k]??0);}}
 if(!Number.isFinite(min.x))min=max={x:0,y:0,z:0};
 const chosen=new Set(ids),types=new Set(entities.map(e=>e.type)),word=types.size===1?(WORDS[entities[0].type]||String(entities[0].type).toLowerCase()):'object';
 const points=entities.slice(0,40).flatMap(e=>{try{return spatialSnapFeatures(e).filter(f=>OWN_KINDS.has(f.kind)).slice(0,24).map(f=>f.point);}catch{return [];}});
 const preview=createThreeEditPreview(renderer),name=entities.length+' '+word+(entities.length===1?'':'s'),editable=entities.length<=MANY;
 const command=intent=>makeNativeCommand(ids,intent.kind==='rotate'?{...intent,axis:AXIS[intent.axis]}:intent);
 return {native:true,name,min,max,anchor:{x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:(min.z+max.z)/2},points:points.length?points:[min,max],entities,session,
  can:{move:true,rotate:true,copy:true,stretch:false,delete:true},
  hit(ev){const e=pickCadEntityAtEvent({ev,container,renderer,cadSession:session,fallbackWorldPt:null});return e&&chosen.has(e.id)?e.id:null;},
  *targets(){for(const f of snapRows(document))if(!chosen.has(f.entityId))yield f;},
  preview(intent){if(editable)preview.show(session.renderModel,ids,intent.kind==='rotate'?{...intent,axis:AXIS[intent.axis]}:intent);},
  clear:()=>preview.clear(),
  async commit(intent){const c=command(intent);c.validate?.(session.document);await commit(c);return {copy:'Copied ',move:'Moved ',rotate:'Rotated ',delete:'Deleted '}[intent.kind]+name;},
  destroy(){preview.clear();},
 };
}
