/** Derived CAD geometry, never a replacement for the source NURBS.
 * Bounds use native directional extrema; display uses convex-hull chord bounds.
 */
import {nativeSplineBezierSpans,splineDirectionalExtrema,evaluateSpline} from './native-curves.js';
const point=h=>({x:h[0]/h[3],y:h[1]/h[3],z:h[2]/h[3]});
const axes=['x','y','z'];
const distance=(p,a,b)=>{
 const d=axes.map(k=>b[k]-a[k]),v=axes.map(k=>p[k]-a[k]),den=d.reduce((s,x,i)=>s+x*x,0);
 const t=den?Math.max(0,Math.min(1,d.reduce((s,x,i)=>s+x*v[i],0)/den)):0;
 return Math.hypot(...v.map((x,i)=>x-t*d[i]));
};
function halve(h){
 const left=[h[0]],right=[h.at(-1)];let row=h;
 while(row.length>1){row=row.slice(1).map((q,i)=>q.map((x,j)=>row[i][j]*.5+x*.5));left.push(row[0]);right.push(row.at(-1));}
 return [left,right.reverse()];
}
export function nativeSplineBoundsPoints(g){
 const params=new Set();
 for(const axis of axes)for(const u of splineDirectionalExtrema(g,{x:0,y:0,z:0,[axis]:1}))params.add(u);
 return [...params].map(u=>evaluateSpline(g,u));
}
/** Positive rational Bezier hull lies in a convex capsule about its chord.
 * Reuse existing display segmentation quality, not the engineering arc-length tolerance.
 * A failed depth/precision proof uses the caller's original exact-basis fallback.
 */
export function sampleSplineDisplayChord(g,quality){
 if(!Number.isFinite(quality)||quality<4)throw Error('Invalid display quality');
 const spans=nativeSplineBezierSpans(g),pts=g.controlPoints;
 const scale=Math.hypot(...axes.map(k=>{let lo=Infinity,hi=-Infinity;for(const q of pts){const x=q[k]??0;lo=Math.min(lo,x);hi=Math.max(hi,x);}return hi-lo;}));
 const tolerance=scale/(8*quality*quality);
 if(!(tolerance>0))return [point(spans[0].h[0]),point(spans.at(-1).h.at(-1))];
 const out=[point(spans[0].h[0])];
 for(const span of spans){
  const stack=[[span.h,0]];
  while(stack.length){
   const [h,depth]=stack.pop(),a=point(h[0]),b=point(h.at(-1));
   if(h.every(q=>distance(point(q),a,b)<=tolerance)){out.push(b);continue;}
   if(depth>=24)throw Error('Display chord subdivision did not converge');
   const [l,r]=halve(h);stack.push([r,depth+1],[l,depth+1]);
  }
 }
 return out;
}
