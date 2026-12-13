// Source coordinates in mm. Orthogonal working planes preserve the third axis.
const axes=['x','y','z'],fixed={XY:'z',XZ:'y',YZ:'x'};
export function planeFixedAxis(plane){if(plane==='XYZ')return null;if(!Object.hasOwn(fixed,plane))throw Error('Unknown working plane');return fixed[plane];}
export function constrainSourcePoint(anchor,point,plane='XYZ',increment=null){
 if(!axes.every(k=>Number.isFinite(anchor?.[k])&&Number.isFinite(point?.[k])))throw Error('Finite source XYZ required');
 if(increment!==null&&(!Number.isFinite(increment)||increment<=0))throw Error('Positive snap increment required');
 const lock=planeFixedAxis(plane);
 return Object.fromEntries(axes.map(k=>[k,k===lock?anchor[k]:increment===null?point[k]:anchor[k]+Math.round((point[k]-anchor[k])/increment)*increment]));
}
