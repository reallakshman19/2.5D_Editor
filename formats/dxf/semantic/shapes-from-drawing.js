// Reads selected drawing objects as walls, slabs, extrusions and openings. The drawing is only read;
// whatever is left out is counted with a reason.
import {nativePipingGeometry} from './native-piping-geometry.js';
import {shapeRecord,wallGeometry,outlineGeometry,isWall,wallLine,shapeProblem} from '../../../core/engineering/shape-solid.js';
import {wallAt,openingValues} from '../../../core/engineering/wall-openings.js';
const LINES=new Set(['LINE','POLYLINE','LWPOLYLINE']),CLOSE_MM=1;
const tidy=v=>Math.round(v*1e4)/1e4+0,far=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const typeOf=e=>String(e?.type||'').toUpperCase();
export const canBeShape=entities=>entities.some(e=>LINES.has(typeOf(e))||typeOf(e)==='CIRCLE');
/** Points along an arc of a polyline, or a whole circle, close enough for a wall or a table top. */
function arc(a,b,bulge){
 const angle=4*Math.atan(bulge),n=Math.max(2,Math.ceil(Math.abs(angle)/(Math.PI/24))),d={x:b.x-a.x,y:b.y-a.y},k=(1/bulge-bulge)/4,c={x:(a.x+b.x)/2-d.y*k,y:(a.y+b.y)/2+d.x*k},r=far(a,c),from=Math.atan2(a.y-c.y,a.x-c.x);
 return Array.from({length:n-1},(_,i)=>{const t=from+angle*(i+1)/n;return {x:c.x+r*Math.cos(t),y:c.y+r*Math.sin(t)};});
}
function path(entity){
 const g=entity.geometry||{};
 if(typeOf(entity)==='CIRCLE'){const c=g.center,r=Number(g.radius);if(!(r>0)||!Number.isFinite(c?.x))return null;return {closed:true,legs:[],points:Array.from({length:48},(_,i)=>({x:c.x+r*Math.cos(i*Math.PI/24),y:c.y+r*Math.sin(i*Math.PI/24)}))};}
 const n=LINES.has(typeOf(entity))?nativePipingGeometry(entity):null;if(n?.kind!=='centreline')return null;
 const v=n.vertices,count=v.length-(n.closed?0:1),points=[],legs=[];
 for(let i=0;i<count;i++){const a=v[i],b=v[(i+1)%v.length],bulge=Number(a.bulge??0);points.push({x:a.x,y:a.y});if(bulge)points.push(...arc(a,b,bulge));else legs.push([a,b,i]);}
 if(!n.closed)points.push({x:v.at(-1).x,y:v.at(-1).y});
 const closed=n.closed||points.length>3&&far(points[0],points.at(-1))<1e-6*Math.max(1,far(points[0],points[1]));if(closed&&!n.closed)points.pop();
 return {closed,points,legs,curved:n.curved};
}
const inside=(p,ring)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(a.y>p.y!==b.y>p.y&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;};
const area=ring=>Math.abs(ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p.x*q.y-q.x*p.y;},0)/2);
/** Lines that meet end to end make an outline too: four lines of a room are one floor. */
function chains(paths){
 const open=paths.filter(p=>!p.closed),used=new Set(),out=[];
 for(const p of open){
  if(used.has(p))continue;const points=[...p.points],row=[p];used.add(p);
  for(let more=true;more;){more=false;for(const q of open){if(used.has(q))continue;const e=points.at(-1);if(far(q.points[0],e)<=q.tol)points.push(...q.points.slice(1));else if(far(q.points.at(-1),e)<=q.tol)points.push(...q.points.slice(0,-1).reverse());else continue;used.add(q);row.push(q);more=true;break;}}
  if(points.length>3&&far(points[0],points.at(-1))<=p.tol){points.pop();out.push({closed:true,points,entity:p.entity});}else for(const q of row)out.push({...q,closed:false});
 }
 return [...paths.filter(p=>p.closed),...out];
}
/**
 * What the selected objects make. `use` is WALL, SLAB, EXTRUSION, DOOR, WINDOW or OPENING. Openings
 * come back as edits of the walls they lie on.
 */
export function planShapesFromDrawing(entities,options){
 const {use,documentId,mmPerUnit:k,levelMm=0,heightMm,thicknessMm,sillMm=0,material,existing=[],uid}=options,left=new Map(),skip=reason=>left.set(reason,(left.get(reason)||0)+1),paths=[],components=[],openings=[];
 if(!(k>0)||!Number.isFinite(k))throw Error('Enter the millimetres per drawing unit');if(!Number.isFinite(levelMm))throw Error('Enter the level');if(!(heightMm>=1))throw Error('Enter the height');
 const at=p=>({x:tidy(p.x*k),y:tidy(p.y*k),z:levelMm});
 for(const entity of entities){if(!entity||entity.state?.deleted)continue;if(entity.space==='paper'){skip('on a paper layout');continue;}const p=path(entity);if(p)paths.push({...p,entity,tol:CLOSE_MM/k});else skip('not a line or an outline');}
 const source=(entity,leg)=>({documentId,cadEntityId:entity.id,...(leg===undefined?{}:{leg})}),same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=CLOSE_MM;
 if(use==='WALL'){
  const there=existing.filter(isWall).map(wallLine).filter(Boolean);if(!(thicknessMm>=1))throw Error('Enter the thickness');
  for(const p of paths)for(const [a,b,leg] of p.legs.length?p.legs:(skip('curved'),[])){
   const A=at(a),B=at(b);if(far(A,B)<CLOSE_MM){skip('shorter than 1 mm');continue;}
   if(there.some(([c,d])=>same(A,c)&&same(B,d)||same(A,d)&&same(B,c))){skip('already in the model');continue;}there.push([A,B]);
   components.push({...shapeRecord('shape:'+uid(),wallGeometry(A,B,{heightMm,thicknessMm}),{material}),metadata:{nativeSource:source(p.entity,leg)}});
  }
 }else if(use==='SLAB'||use==='EXTRUSION'){
  const rings=chains(paths).filter(p=>p.closed||(skip('not a closed outline'),false)).map(p=>({...p,points:p.points.map(at)})).sort((a,b)=>area(b.points)-area(a.points)),tops=[];
  // An outline inside another one is a hole in it; one inside that hole is a part of its own again.
  for(const r of rings){const host=tops.filter(t=>r.points.every(q=>inside(q,t.points))).at(-1);if(host&&!host.isHole)r.isHole=true;tops.push(r);if(r.isHole)(host.holes??=[]).push(r.points);}
  for(const r of tops){
   if(r.isHole)continue;const geometry=outlineGeometry(use,r.points,heightMm,r.holes||[]),c={...shapeRecord('shape:'+uid(),geometry,{material}),metadata:{nativeSource:source(r.entity)}};
   if(existing.some(e=>e.geometry?.kind===use&&e.metadata?.nativeSource?.documentId===documentId&&e.metadata.nativeSource.cadEntityId===r.entity.id&&same(e.geometry.origin,geometry.origin))){skip('already in the model');continue;}
   if(shapeProblem(c)){skip('crosses itself');continue;}components.push(c);
  }
 }else{
  const walls=existing.filter(isWall);
  for(const p of paths)for(const [a,b] of p.legs.length?p.legs:(skip('curved'),[])){
   const A=at(a),B=at(b),wall=wallAt(walls,A,{to:B});if(!wall){skip('not on a wall of the model');continue;}
   const s=wall.along(A),e=wall.along(B),values=openingValues(use,{alongMm:tidy(Math.min(s,e)),widthMm:tidy(Math.abs(e-s)),sillMm,heightMm});
   if((wall.component.geometry.openings||[]).some(o=>Math.abs(o.alongMm-values.alongMm)<CLOSE_MM&&Math.abs(o.widthMm-values.widthMm)<CLOSE_MM)){skip('already in the model');continue;}
   openings.push({id:wall.component.id,openingId:'opening:'+uid(),values});
  }
 }
 return {components,openings,left};
}
