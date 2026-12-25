// Cross-section outlines of catalogue steel, in millimetres.
// Every outline is drawn as seen looking from the start of a member to its end:
// x to the right, y up. A channel has its web on the left and its flanges pointing
// right; an angle has its heel at bottom left.
const Q=Math.PI/2;
function arc(cx,cy,r,from,to,steps){
 if(!(r>0))return [[cx,cy]];
 return Array.from({length:steps+1},(_,i)=>{const a=from+(to-from)*i/steps;return [cx+r*Math.cos(a),cy+r*Math.sin(a)];});
}
function roundedBox(w,h,r,n){
 const x=w/2-r,y=h/2-r;
 return [...arc(x,-y,r,-Q,0,n),...arc(x,y,r,0,Q,n),...arc(-x,y,r,Q,2*Q,n),...arc(-x,-y,r,2*Q,3*Q,n)];
}
const ring=(r,n)=>Array.from({length:n},(_,i)=>[r*Math.cos(2*Math.PI*i/n),r*Math.sin(2*Math.PI*i/n)]);
const SHAPES={
 I({D,B,t,T,root:r=0},n){
  const h=D/2,b=B/2,w=t/2,f=h-T;
  return {outer:[[-b,-h],[b,-h],[b,-f],...arc(w+r,-f+r,r,-Q,-2*Q,n),...arc(w+r,f-r,r,2*Q,Q,n),[b,f],[b,h],[-b,h],[-b,f],...arc(-w-r,f-r,r,Q,0,n),...arc(-w-r,-f+r,r,0,-Q,n),[-b,-f]],holes:[]};
 },
 CHANNEL({D,B,t,T,root:r=0},n){
  const h=D/2,f=h-T;
  return {outer:[[0,-h],[B,-h],[B,-f],...arc(t+r,-f+r,r,-Q,-2*Q,n),...arc(t+r,f-r,r,2*Q,Q,n),[B,f],[B,h],[0,h]],holes:[]};
 },
 ANGLE({D,B,t,root:r=0,toe:q=0},n){
  return {outer:[[0,0],[B,0],...arc(B-q,t-q,q,0,Q,n),...arc(t+r,t+r,r,-Q,-2*Q,n),...arc(t-q,D-q,q,0,Q,n),[0,D]],holes:[]};
 },
 // EN 10210-2 calculation corners: outside 1.5 t, inside 1.0 t.
 BOX({D,B,t},n){return {outer:roundedBox(B,D,1.5*t,n),holes:[roundedBox(B-2*t,D-2*t,t,n)]};},
 TRAY({D,B,t}){const b=B/2;return {outer:[[-b,0],[b,0],[b,D],[b-t,D],[b-t,t],[t-b,t],[t-b,D],[-b,D]],holes:[]};},
 TUBE({D,t},n){return {outer:ring(D/2,8*n),holes:[ring(D/2-t,8*n)]};},
};
export function steelOutline(section,{arcSteps=8}={}){return SHAPES[section?.shape]?.(section,arcSteps)||null;}

function moments(points){
 let a=0,x=0,y=0;
 for(let i=0;i<points.length;i++){const p=points[i],q=points[(i+1)%points.length],c=p[0]*q[1]-q[0]*p[1];a+=c/2;x+=(p[0]+q[0])*c/6;y+=(p[1]+q[1])*c/6;}
 return {a,x,y};
}
export function outlineProperties(outline){
 let a=0,x=0,y=0;
 for(const [points,sign] of [[outline.outer,1],...outline.holes.map(h=>[h,-1])]){const m=moments(points),s=sign*Math.sign(m.a);a+=s*m.a;x+=s*m.x;y+=s*m.y;}
 const xs=outline.outer.map(p=>p[0]),ys=outline.outer.map(p=>p[1]);
 return {area:a,centroid:[x/a,y/a],bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
}

// The point of the section that sits on the line drawn between the two nodes.
export const STEEL_INSERTION_POINTS=Object.freeze(['CENTROID','TOP-LEFT','TOP-CENTRE','TOP-RIGHT','MIDDLE-LEFT','MIDDLE-CENTRE','MIDDLE-RIGHT','BOTTOM-LEFT','BOTTOM-CENTRE','BOTTOM-RIGHT']);
export function insertionOffset(outline,point){
 if(!STEEL_INSERTION_POINTS.includes(point))return null;
 const {centroid,bounds:[x0,y0,x1,y1]}=outlineProperties(outline);
 if(point==='CENTROID')return centroid;
 const [v,h]=point.split('-');
 return [{LEFT:x0,CENTRE:(x0+x1)/2,RIGHT:x1}[h],{BOTTOM:y0,MIDDLE:(y0+y1)/2,TOP:y1}[v]];
}
/** The outline moved so that its insertion point is at 0,0. */
export function placedSteelOutline(section,point){
 const outline=steelOutline(section),at=outline&&insertionOffset(outline,point);if(!at)return null;
 const move=points=>points.map(([x,y])=>[x-at[0],y-at[1]]);
 return {outer:move(outline.outer),holes:outline.holes.map(move)};
}
