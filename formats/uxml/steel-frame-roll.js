// Version-2 files state a steel member's direction as vectors and count roll from a rule in their header.
// The editor counts roll from its own steelFrame. The vectors are the common ground, so roll is worked out from them.
import {steelFrame} from '../../core/engineering/steel-member.js';
const num=v=>Array.isArray(v)&&v.length>=3&&v.slice(0,3).every(n=>Number.isFinite(Number(n)))?v.slice(0,3).map(Number):null;
const arr=p=>[p.x,p.y,p.z],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const tidy=deg=>{const v=((Math.round(deg*1e6)/1e6+180)%360+360)%360-180;return v===-180?180:v+0;};
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
/** Editor roll (degrees) at which the web lies along `web`. Null when the vector says nothing about this member. */
export function rollOfWeb(web,start,end){
 const w=num(web);if(!w||!finite(start)||!finite(end))return null;
 const f=steelFrame(start,end,0);if(!f)return null;
 const u=dot(w,arr(f.up)),r=dot(w,arr(f.right));return Math.hypot(u,r)<1e-3?null:tidy(Math.atan2(r,u)*180/Math.PI);
}
/** Editor roll of a version-2 member: its web vector first, then its stated roll counted from the header's rule for plumb members. */
export function editorRollFromLocalFrame(localFrame,start,end,zeroRule){
 const stated=localFrame?.rollDeg==null||localFrame.rollDeg===''?null:Number(localFrame.rollDeg),fromWeb=rollOfWeb(localFrame?.webPlaneAxis,start,end);
 if(fromWeb!==null)return fromWeb;if(!Number.isFinite(stated))return null;
 const f=finite(start)&&finite(end)?steelFrame(start,end,0):null,plumb=f&&Math.abs(f.axis.z)>.999999;
 return tidy(stated+(plumb?rollOfWeb(zeroRule?.webDirAtRollZero,start,end)??0:0));
}
/** Local frame in version-2 vectors for an editor roll. */
export function localFrameVectors(start,end,rollDeg=0){
 const f=finite(start)&&finite(end)?steelFrame(start,end,rollDeg):null;if(!f)return null;
 const clean=v=>v.map(n=>{const r=Math.round(n*1e9)/1e9;return r===0?0:r;});
 return {memberAxis:clean(arr(f.axis)),majorAxis:clean(arr(f.right).map(n=>-n)),webPlaneAxis:clean(arr(f.up))};
}
