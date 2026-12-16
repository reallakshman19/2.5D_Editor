import {revisionLifecycleGroups} from './revision-lifecycle.js';
import {revisionPropertyWitness} from './revision-property-witness.js';
import {revisionQuantityWitness} from './revision-quantity-witness.js';
import {connectionRevisionChanges,occurrenceEngineeringState} from './revision-engineering-state.js';
import {routeLineageChanges} from './revision-route-lineage.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {inventoryIncludes} from './inventory-occurrences.js';
import {componentQuantities,QUANTITY_FIELDS} from './engineering-quantities.js';
const axes=['x','y','z'],finite=p=>p&&axes.every(k=>Number.isFinite(p[k]));
const length=c=>c.type==='PIPE'&&finite(c.geometry?.ep1)&&finite(c.geometry?.ep2)?Math.hypot(...axes.map(k=>c.geometry.ep2[k]-c.geometry.ep1[k])):null;
function equal(a,b){if(Object.is(a,b))return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(x=>Object.hasOwn(b,x)&&equal(a[x],b[x]));}
function occurrences(model,namespace=''){const ids=new Map(model.uxmlSource?.projectionIds||[]),rows=new Map();for(const c of routeModelToComponents(model.routes||[],model.components||[],model.guides||[])){if(!inventoryIncludes(c))continue;const source=ids.get(c.id)??c.id;if(source==null)throw Error('Missing source occurrence identity');const key=namespace?namespace+String(source):source;if(!rows.has(key))rows.set(key,[]);rows.get(key).push(c);}return rows;}
function translation(a,b){const keys=['ep1','ep2','cp','bp','origin','center','supportCoord'],g=a.geometry||{},h=b.geometry||{},points=keys.filter(k=>finite(g[k])||finite(h[k]));if(!points.length||points.some(k=>!finite(g[k])||!finite(h[k])))return false;const d=axes.map(k=>h[points[0]][k]-g[points[0]][k]);if(!d.some(v=>v!==0))return false;return points.every(p=>axes.every((k,i)=>Math.abs(h[p][k]-g[p][k]-d[i])<=1e-8*Math.max(1,Math.abs(d[i]))))&&equal(Object.fromEntries(Object.entries(g).filter(([k])=>!points.includes(k))),Object.fromEntries(Object.entries(h).filter(([k])=>!points.includes(k))));}
const geometryWitness=c=>{const g=c.geometry||{};return Object.fromEntries(['ep1','ep2','cp','bp','origin','center','supportCoord'].filter(k=>finite(g[k])).map(k=>[k,Object.fromEntries(axes.map(a=>[a,g[k][a]]))]));};
const quantity=c=>c?{pipeLengthMm:length(c),...componentQuantities(c)}:null;
function totals(rows,getQuantity=quantity){const out=Object.fromEntries(['pipeLengthMm',...QUANTITY_FIELDS].map(k=>[k,{knownSum:0,knownCount:0,unknownCount:0}]));for(const c of rows){const q=getQuantity(c);for(const [k,v] of Object.entries(out)){if(k==='pipeLengthMm'&&c.type!=='PIPE')continue;const n=q[k];if(Number.isFinite(n)){v.knownSum+=n;v.knownCount++;}else v.unknownCount++;}}return out;}
function totalChanges(left,right,getQuantity){const a=totals(left,getQuantity),b=totals(right,getQuantity);return Object.fromEntries(Object.keys(a).map(k=>{const x=a[k],y=b[k];return [k,{before:x,after:y,knownDelta:y.knownSum-x.knownSum,completeDelta:x.unknownCount+y.unknownCount?null:y.knownSum-x.knownSum}];}));}
// Identity is authoritative. Duplicates are explicit unresolved groups; no
// guessed geometric matching of a split, merge or independently re-ID'd part.
export function compareEngineeringRevisions(before,after,{identityBasis='same-source'}={}){
 if(!['same-source','independent-projects'].includes(identityBasis))throw Error('Choose a valid revision identity basis');
 const independent=identityBasis==='independent-projects',cache=new WeakMap(),getQuantity=c=>{if(!cache.has(c))cache.set(c,quantity(c));return cache.get(c);};
 const a=occurrences(before,independent?'before:':''),b=occurrences(after,independent?'after:':''),rows=[],counts={unchanged:0,added:0,removed:0,relocated:0,modified:0,ambiguous:0};
 for(const id of new Set([...a.keys(),...b.keys()])){
  const left=a.get(id)||[],right=b.get(id)||[],old=left[0],next=right[0],unique=left.length===1&&right.length===1;
  const beforeQuantity=left.length===1?getQuantity(old):null,afterQuantity=right.length===1?getQuantity(next):null,quantityChanged=unique?!equal(beforeQuantity,afterQuantity):null;
  const geometryChanged=unique?!equal(old.geometry,next.geometry):null,propertiesChanged=unique?!equal(old.attributes,next.attributes):null,engineeringStateChanged=unique?!equal(occurrenceEngineeringState(old),occurrenceEngineeringState(next)):null;
  let status;if(left.length>1||right.length>1)status='ambiguous';else if(!left.length)status='added';else if(!right.length)status='removed';else if(old.type===next.type&&!geometryChanged&&!propertiesChanged&&!engineeringStateChanged&&!quantityChanged)status='unchanged';else if(old.type===next.type&&!propertiesChanged&&!engineeringStateChanged&&translation(old,next))status='relocated';else status='modified';
  counts[status]++;if(status!=='unchanged')rows.push({id,status,beforeIds:left.map(c=>c.id),afterIds:right.map(c=>c.id),beforeType:old?.type??null,afterType:next?.type??null,geometryChanged,propertiesChanged,engineeringStateChanged,quantityChanged,propertyWitness:revisionPropertyWitness(left.length===1?{attributes:old.attributes??{},engineeringState:occurrenceEngineeringState(old)}:null,right.length===1?{attributes:next.attributes??{},engineeringState:occurrenceEngineeringState(next)}:null,{ambiguous:status==='ambiguous'}),quantityWitness:revisionQuantityWitness(beforeQuantity,afterQuantity,{ambiguous:status==='ambiguous',beforeType:old?.type,afterType:next?.type,beforeCount:left.length,afterCount:right.length}),beforeGeometry:left.map(geometryWitness),afterGeometry:right.map(geometryWitness),...(unique&&engineeringStateChanged?{beforeEngineeringState:occurrenceEngineeringState(old),afterEngineeringState:occurrenceEngineeringState(next)}:{})});
 }
 const quantities=totalChanges([...a.values()].flat(),[...b.values()].flat(),getQuantity),lineage=independent?[]:routeLineageChanges(before,after),connections=connectionRevisionChanges(before,after,{independent});
 const lifecycle=revisionLifecycleGroups({before,after,occurrencesBefore:a,occurrencesAfter:b,rows,lineage,connections,independent,aggregate:(x,y)=>totalChanges(x,y,getQuantity)});
 return {identityBasis,counts,rows,quantities,lineage,connections,lifecycle,warnings:[independent?'Independent projects: reused source IDs are not matched; lineage and connections are not inferred across projects. Unknown quantities remain unknown.':'Only explicit occurrence/source identities matched. Split, merge or re-ID without source lineage appears as added/removed or ambiguous. Unknown quantities remain unknown.']};
}
