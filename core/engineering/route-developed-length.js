// Exact tangent takeout plus circular elbow centreline arc; unresolved source
// bend or incompatible takeout leaves physical total unknown, not zero.
export function developedRouteLength(takeouts){
 const unresolved=takeouts.corners.filter(c=>c.angle>1e-4&&(!takeouts.chosen.has(c.index)||takeouts.conflicts.has(c.index)));
 const straightMm=takeouts.spans.reduce((n,s)=>n+Math.max(0,s.available),0);let bendMm=0;
 for(const c of takeouts.corners){if(c.angle<=1e-4||!takeouts.chosen.has(c.index)||takeouts.conflicts.has(c.index))continue;const t=takeouts.chosen.get(c.index).centerToEnd,theta=c.angle*Math.PI/180;bendMm+=t/Math.tan(theta/2)*theta;}
 return {developedLengthMm:unresolved.length?null:straightMm+bendMm,straightLengthMm:unresolved.length?null:straightMm,bendLengthMm:unresolved.length?null:bendMm,unresolvedBends:unresolved.length};
}
