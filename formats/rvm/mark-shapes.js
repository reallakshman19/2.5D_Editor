// The marks of an overlay (core/overlays) as shapes of a review file, and the bodies that the 3D view draws
// for fittings without complete dimensions. Both use the drawing vocabulary of vendor/graphic-mapping, which
// the screen draws too: arrow, coil, cylinder, frustum, sphere, torus_ring, arc_elbow, warning_badge and
// axis_cue, in mm with Z up.
import {along,bar,bend,cross,square,sub,unit} from './exact-shapes.js';

const half=(at,x,z,bendRadius,radius)=>({kind:'torus',bend:bendRadius,radius,angle:Math.PI,at,x,z});
const standing=(kind,at,rest)=>({kind,at,x:[1,0,0],z:[0,0,1],...rest});

/** A spring as half rings, each tilted by half its pitch, so that they join into one smooth wire. */
function coil(p){
 const z=unit(p.axisDir),x=unit(p.crossDir||square(z)),y=cross(z,x),halves=2*Math.max(2,Math.round(p.coilCount||5)),rise=p.lengthMm/halves,out=[];
 const point=i=>along(along(p.centerMm,z,i*rise-p.lengthMm/2),x,i%2?-p.coilRadiusMm:p.coilRadiusMm);
 for(let i=0;i<halves;i++){const a=point(i),b=point(i+1),at=along(a,sub(b,a),.5),out0=unit(sub(a,at));out.push(half(at,out0,cross(out0,i%2?y.map(v=>-v):y),Math.hypot(...sub(a,at)),p.wireRadiusMm));}
 if(p.bracketStartMm&&p.bracketEndMm)out.push(bar(p.bracketStartMm,p.bracketEndMm,p.wireRadiusMm*.7));
 return out;
}
const SHAPES={
 arrow(p){const d=unit(p.dir),neck=along(p.tipMm,d,-(p.headLengthMm||p.lengthMm*.32));return [bar(p.baseMm,neck,p.stemRadiusMm),bar(neck,p.tipMm,p.headRadiusMm,p.headRadiusMm*.04)];},
 coil,
 cylinder:p=>[bar(p.startMm,p.endMm,p.radiusMm)],
 frustum:p=>[bar(p.startMm,p.endMm,p.radiusStartMm,p.radiusEndMm)],
 sphere:p=>[standing('sphere',p.centerMm,{radius:p.radiusMm})],
 torus_ring(p){const z=unit(p.normalDir||[0,0,1]),x=square(z);return [x,x.map(v=>-v)].map(d=>half(p.centerMm,d,z,p.majorRadiusMm,p.tubeRadiusMm));},
 arc_elbow(p){const b=bend(p.ep1Mm,p.cpMm,p.ep2Mm,p.radiusMm);return b?[b]:[bar(p.ep1Mm,p.cpMm,p.radiusMm),bar(p.cpMm,p.ep2Mm,p.radiusMm)];},
 // Looks like a warning triangle from every side.
 warning_badge:p=>[standing('pyramid',p.centerMm,{base:p.sizeMm*1.1,top:p.sizeMm*.04,height:p.sizeMm*1.1})],
 axis_cue(p){return [bar(p.startMm,p.endMm,Math.max(1.5,Math.hypot(...sub(p.endMm,p.startMm))/60))];},
};
/** @param {Object[]} primitives @returns {Object[]} shapes for rvm-file.js */
export const markShapes=primitives=>primitives.flatMap(p=>SHAPES[p.kind]?.(p)??[]).filter(Boolean);
/** The same for the body of a part; null when there is none or not every shape of it can be written. */
export const bodyShapes=primitives=>primitives?.length&&primitives.every(p=>SHAPES[p.kind]&&!p.offsetXMm&&!p.offsetYMm)?markShapes(primitives):null;
