// General-purpose profile placed between explicitly selected, source-owned
// anchors. Section shape and reference direction are entered by the author;
// the span/datum comes from the original source, never a catalogue recipe.
import {toCeg} from '../../vendor/pipe-component-data/src/index.js';
import {canonicalizeNativeUnits} from './native-unit-authority.js';
import {readNativeAxes} from './native-axes.js';
import {sourceAnchorSnapshot} from './source-anchor-custody.js';
import {attachSourceGeometry} from './source-geometry-authority.js';
import {finiteTriple,assemblyBody} from '../../core/engineering/generic-assembly.js';
import {validateTessellation} from '../../core/engineering/geometry-solid-kernel.js';
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const normalize=v=>{const L=Math.hypot(...v);if(!(L>1e-12))throw Error('Distinct anchors and nonparallel radial reference required');return v.map(x=>x/L);};
export function prepareSourceSection(document,{id,startAnchorId,endAnchorId,radialReference,profile,bodyId,role},config){
 if(!bodyId||!['physical','reference','annotation'].includes(role)||!finiteTriple(radialReference)||startAnchorId===endAnchorId)throw Error('Explicit body ID, role, two distinct anchors and finite radial direction required');
 if(document.components.filter(c=>c.id===id).length!==1)throw Error('Unique source occurrence required');
 const copy=structuredClone(document);readNativeAxes(copy);if(canonicalizeNativeUnits(copy).issues.some(x=>x.startsWith('Unknown native coordinate')))throw Error('Unknown source coordinate unit');
 for(const aid of [startAnchorId,endAnchorId])if(document.anchors.filter(a=>a.id===aid&&a.componentId===id).length!==1||document.anchors.filter(a=>a.id===aid).length!==1)throw Error('Ambiguous or foreign anchor');
 const graph=toCeg(copy),anchors=sourceAnchorSnapshot(graph.components[id],graph),a=anchors.find(x=>x.id===startAnchorId),b=anchors.find(x=>x.id===endAnchorId);
 if(!a||!b)throw Error('Both anchors must belong to selected occurrence');
 const delta=sub(b.pointMm,a.pointMm),lengthMm=Math.hypot(...delta),z=normalize(delta),x=normalize(radialReference.map((v,i)=>v-dot(radialReference,z)*z[i])),y=cross(z,x);
 let outer,holes,precision=null;
 if(profile?.kind==='polygon'){outer=profile.outer;holes=profile.holes;if(!Array.isArray(outer)||!Array.isArray(holes))throw Error('Explicit outer and hole loops required');}
 else if(profile?.kind==='annulus'){
  const {outerRadiusMm:R,innerRadiusMm:r}=profile;if(typeof R!=='number'||typeof r!=='number'||!(Number.isFinite(R)&&Number.isFinite(r)&&R>r&&r>=0))throw Error('Explicit positive outer radius and nonnegative smaller inner radius required');
  const {radialSegments:n,chordErrorMm}=validateTessellation(config.tessellation);
  const circle=(radius)=>Array.from({length:n},(_,i)=>[radius*Math.cos(2*Math.PI*i/n),radius*Math.sin(2*Math.PI*i/n)]);
  outer=circle(R);holes=r>0?[circle(r)]:[];precision={radialSegments:n,achievedChordErrorMm:R*(1-Math.cos(Math.PI/n)),requestedChordErrorMm:chordErrorMm??null};
 }else throw Error('Choose explicit polygon or annulus profile');
 const body={id:bodyId,kind:'extrusion',role,parameters:{outer,holes,heightMm:lengthMm},transform:{originMm:delta.map(v=>v/2),basis:{x,y,z}}};
 const witness={schema:'source-anchored-section/1',id,startAnchor:a,endAnchor:b,lengthMm,radialReference:[...radialReference],profile:structuredClone(profile),precision,authority:'source-qualified anchor span; entered cross section not independently verified'};
 const checked=assemblyBody(body,config);
 return {originMm:a.pointMm,body,witness,preview:{positionsMm:checked.asset.parameters.positionsMm,indices:checked.asset.parameters.indices,basis:body.transform.basis}};
}
export function attachSourceSection(document,input,config,policy){
 const data=prepareSourceSection(document,input,config);
 const result=attachSourceGeometry(document,{id:input.id,anchorId:input.startAnchorId,evidence:input.evidence,originMm:data.originMm,bodies:[data.body]},config,policy);
 return {...result,components:result.components.map(c=>c.id===input.id?{...c,derived:{...c.derived,geometryAssembly:{...c.derived.geometryAssembly,authority:{...c.derived.geometryAssembly.authority,sectionWitness:data.witness}}}}:c)};
}
