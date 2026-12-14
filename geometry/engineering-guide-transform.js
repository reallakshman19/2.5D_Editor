import {annotationPoints,transformGuideAnnotation} from './engineering-guide-annotation.js';
import {LINE_GUIDE_EDITS,planLineGuideEdit} from './engineering-guide-line-edit.js';
// Exact similarity transforms of construction geometry. Never scale pressure stock.
import {sampleConicGuide} from './engineering-conic-guide.js';
import {sampleClosedPlanarGuide} from './engineering-planar-guide.js';
import {samplePathGuide} from './engineering-path-guide.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const norm=a=>((a%(2*Math.PI))+2*Math.PI)%(2*Math.PI);
const v=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k});
const point=(p,t)=>{if(!finite(p))throw Error('Invalid guide point');return t(p);};
function similarity(op){
 if(['move','copy','array'].includes(op.kind)){if(!finite(op.delta)||!Math.hypot(op.delta.x,op.delta.y,op.delta.z))throw Error('Enter nonzero XYZ displacement');return {map:p=>add(p,op.delta),linear:p=>({...p}),scale:1,reflection:false};}
 if(!finite(op.pivot))throw Error('Enter finite pivot XYZ');
 const origin=op.pivot;
 let linear,scale=1,reflection=false;
 if(op.kind==='rotate'){if(!Number.isFinite(op.angle)||op.angle===0)throw Error('Enter nonzero rotation angle');const a=op.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);linear=p=>({x:c*p.x-s*p.y,y:s*p.x+c*p.y,z:p.z});}
 else if(op.kind==='scale'){scale=op.factor;if(!Number.isFinite(scale)||scale<=0||scale===1)throw Error('Enter positive non-unit scale factor');linear=p=>mul(p,scale);}
 else if(op.kind==='mirror'){if(!Number.isFinite(op.angle))throw Error('Enter XY mirror-line angle');const a=op.angle*Math.PI/180,c=Math.cos(2*a),s=Math.sin(2*a);reflection=true;linear=p=>({x:c*p.x+s*p.y,y:s*p.x-c*p.y,z:p.z});}
 else throw Error('Unknown guide transform '+op.kind);
 return {map:p=>add(origin,linear(v(p,origin))),linear,scale,reflection};
}
export function transformConstructionGuide(guide,op){
 const {map,linear,scale,reflection}=similarity(op),out={...guide};
 if(guide.annotation){if(!['move','copy','array'].includes(op.kind))throw Error('Annotation transforms currently support translation and copy; edit definition for orientation or scale');out.annotation=transformGuideAnnotation(guide.annotation,map);out.points=annotationPoints(out.annotation);}
 else if(guide.conic){const g=guide.conic,center=point(g.center,map),angle=a=>{const d=linear({x:Math.cos(a),y:Math.sin(a),z:0});return norm(Math.atan2(d.y,d.x));};
  out.conic=g.kind==='ELLIPSE'?{...g,center,majorAxis:linear(g.majorAxis),startAngle:reflection?norm(-g.startAngle-g.sweep):g.startAngle}:{...g,center,radius:g.radius*scale,startAngle:angle(reflection?g.startAngle+g.sweep:g.startAngle)};
  out.points=sampleConicGuide(out.conic);
 }else if(guide.planar){const g=guide.planar;out.planar={...g,definition:g.definition.map(map),vertices:g.vertices.map(map),...(op.kind==='rotate'||op.kind==='mirror'||g.oriented?{oriented:true}:{})};out.points=sampleClosedPlanarGuide(out.planar);
 }else if(guide.path){const g=guide.path;out.path={...g,definition:g.definition.map(map),...(g.spline?{spline:{...g.spline,controlPoints:g.spline.controlPoints.map(map)}}:{})};out.points=samplePathGuide(out.path);}
 else {if(op.kind!=='move'&&op.kind!=='copy'&&op.kind!=='array')throw Error('Legacy guide has no exact transform basis; preserve source or recreate it explicitly');out.points=guide.points.map(map);}
 if(!out.points.every(finite))throw Error('Nonfinite transformed guide');return out;
}
// Validate transformed closed primitive without inferring it from a bounding box.
export function validateOrientedPlanar(g){
 const n=g.kind==='RECTANGLE'?4:g.sides,pts=g.vertices;
 if(!Number.isInteger(n)||n<3||n>64||pts?.length!==n||!pts.every(finite)||!g.closed||!g.definition?.every(finite))return false;
 const edges=pts.map((p,i)=>v(pts[(i+1)%n],p)),lengths=edges.map(e=>Math.hypot(e.x,e.y,e.z)),max=Math.max(...lengths),tol=Math.max(1e-6,max*1e-10);
 if(!(max>0)||lengths.some(l=>l<=tol)||pts.some(p=>Math.abs(p.z-pts[0].z)>tol))return false;
 if(g.kind==='RECTANGLE')return edges.every((e,i)=>Math.abs(e.x*edges[(i+1)%n].x+e.y*edges[(i+1)%n].y)<=tol*max)&&Math.abs(lengths[0]-lengths[2])<=tol&&Math.abs(lengths[1]-lengths[3])<=tol;
 if(g.kind!=='POLYGON')return false;
 const turns=edges.map((e,i)=>Math.atan2(e.x*edges[(i+1)%n].y-e.y*edges[(i+1)%n].x,e.x*edges[(i+1)%n].x+e.y*edges[(i+1)%n].y));
 return lengths.every(l=>Math.abs(l-lengths[0])<=tol)&&turns.every(a=>Math.abs(a-turns[0])<1e-8)&&Math.abs(Math.abs(turns[0])-2*Math.PI/n)<1e-8;
}
export function planGuideEdit(guides,payload){
 const g=guides.find(x=>x.id===payload.id);if(!g)throw Error('Guide no longer exists');
 const op=payload.transform;
 if(!op||typeof op.kind!=='string')throw Error('Choose guide operation');
 if(LINE_GUIDE_EDITS.includes(op.kind))return planLineGuideEdit(guides,g,payload);
 if(!['copy','array'].includes(op.kind))return guides.map(x=>x===g?transformConstructionGuide(g,op):x);
 const count=op.kind==='copy'?1:op.count;
 if(!Number.isInteger(count)||count<1||count>1000||!Array.isArray(payload.copyIds)||payload.copyIds.length!==count||new Set(payload.copyIds).size!==count||payload.copyIds.some(id=>typeof id!=='string'||!id||guides.some(x=>x.id===id)))throw Error('Choose unique copy identities and count (1–1000)');
 return [...guides,...payload.copyIds.map((id,i)=>{const next=transformConstructionGuide(g,{kind:'copy',delta:mul(op.delta,i+1)}),attributes={...next.attributes};for(const k of ['SOURCE-ID','CREF','ROUTE_ID','SEGMENT_ID'])delete attributes[k];return {...next,id,attributes:{...attributes,SOURCE:'guide-layer'}};})];
}
