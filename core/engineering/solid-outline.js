// The lines and points of a wall, slab, extrusion or placed object, in model millimetres: for
// snapping, picking, the rectangle around a selection and the see-through copy while moving.
import {isShape,isWall,shapeCorners,wallLine} from './shape-solid.js';
import {isPlaced,placedCorners} from './placed-object.js';
const cache=new WeakMap();
const middle=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
/** {corners,edges,line}: `line` is the line a wall stands on; null for other kinds of parts. */
export function solidOutline(c){
 if(!isShape(c)&&!isPlaced(c))return null;if(cache.has(c.geometry))return cache.get(c.geometry);
 let out=null;try{
  const corners=isPlaced(c)?placedCorners(c):shapeCorners(c);
  if(corners){const n=corners.length/2,edges=[];for(const k of [0,n])for(let i=0;i<n;i++)edges.push([corners[k+i],corners[k+(i+1)%n]]);if(n<=64)for(let i=0;i<n;i++)edges.push([corners[i],corners[n+i]]);out={corners,edges,line:isWall(c)?wallLine(c):null};}
 }catch{/* a record that can't be read has no outline */}
 cache.set(c.geometry,out);return out;
}
/** Points another part can snap to: the ends and middle of a wall line first, then the corners. */
export function solidPoints(c){
 const o=solidOutline(c);if(!o)return null;const {origin}=c.geometry;
 return {ends:[...(o.line||[]),...o.corners],middles:o.line?[middle(...o.line)]:[],centres:isPlaced(c)?[{x:origin.x,y:origin.y,z:origin.z}]:[]};
}
