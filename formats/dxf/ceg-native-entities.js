import {ocsAffine,inverseOcsPoint,cross3,dot3} from '../../geometry/cad/affine3d.js';
import {ArcWriter,CircleWriter} from './writer/entity-writers/circle-arc-writer.js';
import {PolylineWriter} from './writer/entity-writers/polyline-writer.js';
import {LineWriter} from './writer/entity-writers/line-writer.js';
import {PointWriter} from './writer/entity-writers/misc-writers.js';
export const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const norm=p=>Math.hypot(p.x,p.y,p.z),unit=p=>{const l=norm(p);return l>0&&Number.isFinite(l)?{x:p.x/l,y:p.y/l,z:p.z/l}:null;};
const angle=p=>(Math.atan2(p.y,p.x)*180/Math.PI+360)%360;
const neg=p=>({x:-p.x,y:-p.y,z:-p.z});
export function componentArc(comp,anchors){
 const points=(comp.anchorIds||[]).map(id=>anchors[id]),role=k=>points.find(a=>a?.role===k)?.point;
 const a=role('EP1')||points[0]?.point,c=role('CP')||points[1]?.point,b=role('EP2')||points[2]?.point,d=comp.derived||{};
 if(![a,b,c].every(finitePoint))return null;
 const u=sub(a,c),v=sub(b,c),r=norm(u),r2=norm(v);
 if(!(r>0&&Math.abs(r-r2)<=1e-9*Math.max(r,r2)))return null;
 let n=finitePoint(d.extrusion)?unit(d.extrusion):null;
 // Source XY DXF curves carry signed traversal or original angles. Otherwise
 // infer only an unambiguous endpoint plane and minor arc; disclose this.
 const xy=u.z===0&&v.z===0,hasSense=typeof d.clockwise==='boolean'||Number.isFinite(d.startAngle)&&Number.isFinite(d.endAngle);
 let inferred=false;
 if(!n&&xy&&(hasSense||d.closed||comp.sourceRef?.format==='DXF'))n={x:0,y:0,z:1};
 if(!n){n=unit(cross3(u,v));inferred=true;}
 if(!n||Math.abs(dot3(n,u))>1e-9*r||Math.abs(dot3(n,v))>1e-9*r2)return null;
 if(d.clockwise===true)n=neg(n);
 const plane=ocsAffine(n),center=inverseOcsPoint(c,plane),startAngle=angle(inverseOcsPoint(u,plane)),endAngle=angle(inverseOcsPoint(v,plane));
 if(!d.closed&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=Number.EPSILON*r)return null;
 return {writer:d.closed?CircleWriter:ArcWriter,geometry:{center,radius:r,extrusion:n,startAngle,endAngle},inferred};
}
export function appendNativeArc(lines,comp,anchors,layer,warn){
 const arc=componentArc(comp,anchors);
 if(!arc){warn('Circular geometry unresolved; retained available control polygon');return false;}
 if(arc.inferred)warn('Arc plane and minor sweep inferred from authored endpoint radii; verify intended sweep');
 arc.writer.write({layerId:layer,geometry:arc.geometry},lines);return true;
}
/**
 * A bend from a to b whose straight lines meet in corner. Where one end lies further from the corner than the other,
 * that side is straight up to the arc. Writes nothing and says so when the ends do not turn around the corner.
 */
export function appendNativeBend(lines,a,corner,b,layer){
 if(![a,corner,b].every(finitePoint))return false;
 const u=unit(sub(a,corner)),v=unit(sub(b,corner));if(!u||!v)return false;
 const half=Math.acos(Math.max(-1,Math.min(1,dot3(u,v))))/2;if(half<5e-4||half>Math.PI/2-5e-4)return false;
 const [l,m]=[a,b].map(p=>norm(sub(p,corner))),cut=Math.min(l,m),at=(d,s)=>({x:corner.x+d.x*s,y:corner.y+d.y*s,z:corner.z+d.z*s});
 const middle=unit({x:u.x+v.x,y:u.y+v.y,z:u.z+v.z}),center=at(middle,cut/Math.cos(half)),start=l-cut>1e-3?at(u,cut):a,end=m-cut>1e-3?at(v,cut):b;
 // An arc runs counter-clockwise about its axis. In plan the axis points up, as every program expects it.
 let axis=unit(cross3(v,u)),from=start,to=end;const main=['z','y','x'].find(k=>Math.abs(axis[k])>1e-9);
 if(axis[main]<0){axis=neg(axis);from=end;to=start;}
 for(const k of ['x','y','z'])if(Math.abs(axis[k])<1e-12)axis[k]=0;
 const plane=ocsAffine(axis),angles=[from,to].map(p=>angle(inverseOcsPoint(sub(p,center),plane)));
 if(start!==a)appendNativeLine(lines,a,start,layer);
 ArcWriter.write({layerId:layer,geometry:{center:inverseOcsPoint(center,plane),radius:cut*Math.tan(half),extrusion:axis,startAngle:angles[0],endAngle:angles[1]}},lines);
 if(end!==b)appendNativeLine(lines,end,b,layer);
 return true;
}
export function appendNativeGuide(lines,points,layer,closed=false,style=undefined){
 if(points.length<2)return false;
 PolylineWriter.write({layerId:layer,style,state:{modified:true},source:{},attributes:{flags:8},geometry:{closed,vertices:points.map(p=>({...p,flags:32}))}},lines);
 return true;
}
export function appendNativeLine(lines,a,b,layer,style=undefined){if(!finitePoint(a)||!finitePoint(b))return false;LineWriter.write({layerId:layer,style,geometry:{start:a,end:b}},lines);return true;}
export function appendNativePoint(lines,p,layer){if(!finitePoint(p))return false;PointWriter.write({layerId:layer,geometry:{position:p,point:p}},lines);return true;}
