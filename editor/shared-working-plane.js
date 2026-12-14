// Source coordinates in mm. Orthogonal and explicitly oriented planes preserve depth.
const axes=['x','y','z'],fixed={XY:'z',XZ:'y',YZ:'x'};
const finite=p=>axes.every(k=>Number.isFinite(p?.[k]));
const dot=(a,b)=>axes.reduce((s,k)=>s+a[k]*b[k],0);
const map=fn=>Object.fromEntries(axes.map(k=>[k,fn(k)]));
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const normalize=p=>{const d=Math.hypot(p.x,p.y,p.z);if(!Number.isFinite(d)||d===0)throw Error('Enter a nonzero finite plane direction');return map(k=>p[k]/d);};
export function makeSourcePlane(normal,referenceAxis){
 if(!finite(normal)||!axes.includes(referenceAxis))throw Error('Enter plane normal XYZ and choose an in-plane reference axis');
 const n=normalize(normal),r=map(k=>k===referenceAxis?1:0),d=dot(r,n),t=map(k=>r[k]-d*n[k]);
 if(Math.hypot(t.x,t.y,t.z)<1e-12)throw Error('Reference axis is parallel to plane normal');
 const u=normalize(t),v=normalize(cross(n,u));return {normal:n,u,v};
}
export function planeFixedAxis(plane){if(plane==='XYZ'||typeof plane==='object'&&plane!==null)return null;if(!Object.hasOwn(fixed,plane))throw Error('Unknown working plane');return fixed[plane];}
export function constrainSourcePoint(anchor,point,plane='XYZ',increment=null){
 if(!finite(anchor)||!finite(point))throw Error('Finite source XYZ required');
 if(increment!==null&&(!Number.isFinite(increment)||increment<=0))throw Error('Positive snap increment required');
 const snap=v=>increment===null?v:Math.round(v/increment)*increment;
 if(typeof plane==='object'&&plane!==null){const {normal:n,u,v}=plane;if(![n,u,v].every(finite)||[n,u,v].some(a=>Math.abs(dot(a,a)-1)>1e-10)||Math.max(Math.abs(dot(n,u)),Math.abs(dot(n,v)),Math.abs(dot(u,v)))>1e-10)throw Error('Invalid orthonormal working plane');const d=map(k=>point[k]-anchor[k]),a=snap(dot(d,u)),b=snap(dot(d,v));return map(k=>anchor[k]+a*u[k]+b*v[k]);}
 const lock=planeFixedAxis(plane);return map(k=>k===lock?anchor[k]:increment===null?point[k]:anchor[k]+snap(point[k]-anchor[k]));
}
export function sourceSpanFeature(nodes,feature,anchor,plane='XYZ'){
 if(nodes?.length!==2||!nodes.every(finite)||!['start','end','midpoint'].includes(feature))throw Error('Source span feature unavailable');
 const point=map(k=>feature==='start'?nodes[0][k]:feature==='end'?nodes[1][k]:nodes[0][k]+(nodes[1][k]-nodes[0][k])/2);
 const constrained=constrainSourcePoint(anchor,point,plane);
 const numerical=typeof plane==='object'?16*Number.EPSILON*Math.max(1,...axes.flatMap(k=>[Math.abs(anchor[k]),Math.abs(point[k])])):0;
 if(axes.some(k=>Math.abs(constrained[k]-point[k])>numerical))throw Error('Source feature lies outside the active plane; choose Free XYZ or another plane');return point;
}

// Snap to an explicitly identified span in the current authoritative source model.
export function sourceModelSpanFeature(model,routeId,segmentId,feature,anchor,plane='XYZ'){
 const route=model?.routes?.find(r=>r.id===routeId),span=route?.segments?.find(s=>s.id===segmentId);
 if(!span)throw Error('Choose a current source route and span');
 const nodes=[span.from,span.to].map(id=>route.nodes.find(n=>n.id===id));
 return sourceSpanFeature(nodes,feature,anchor,plane);
}
