// Source coordinates in mm. Orthogonal working planes preserve the third axis.
const axes=['x','y','z'],fixed={XY:'z',XZ:'y',YZ:'x'};
export function planeFixedAxis(plane){if(plane==='XYZ')return null;if(!Object.hasOwn(fixed,plane))throw Error('Unknown working plane');return fixed[plane];}
export function constrainSourcePoint(anchor,point,plane='XYZ',increment=null){
 if(!axes.every(k=>Number.isFinite(anchor?.[k])&&Number.isFinite(point?.[k])))throw Error('Finite source XYZ required');
 if(increment!==null&&(!Number.isFinite(increment)||increment<=0))throw Error('Positive snap increment required');
 const lock=planeFixedAxis(plane);
 return Object.fromEntries(axes.map(k=>[k,k===lock?anchor[k]:increment===null?point[k]:anchor[k]+Math.round((point[k]-anchor[k])/increment)*increment]));
}

// Explicit source feature, never a projected point masquerading as a source port.
export function sourceSpanFeature(nodes,feature,anchor,plane='XYZ'){
 if(nodes?.length!==2||!nodes.every(n=>axes.every(k=>Number.isFinite(n[k]))))throw Error('Source span endpoints unavailable');
 const point=Object.fromEntries(axes.map(k=>[k,feature==='start'?nodes[0][k]:feature==='end'?nodes[1][k]:feature==='midpoint'?nodes[0][k]+(nodes[1][k]-nodes[0][k])/2:NaN]));
 const constrained=constrainSourcePoint(anchor,point,plane);
 if(axes.some(k=>constrained[k]!==point[k]))throw Error('Source feature lies outside the active plane; choose Free XYZ or another plane');
 return point;
}
