// Apply explicit owner-authored/documented dimensional changes; original raw
// records and original geometry are immutable evidence. Never infer from DN.
import {PHYSICAL_DIMENSION_FIELDS} from '../../core/engineering/physical-dimensions.js';
import {publishNativeGeometryDocument} from './native-geometry-document.js';
const numeric=new Set(['odMm',...PHYSICAL_DIMENSION_FIELDS.filter(k=>k.endsWith('Mm')||k==='flangeBoltCount')]);
const angle=new Set(['flangeBoltClockDeg','lineBlankClockDeg','valveSectionClockDeg']);
const vectors=new Set(['fittingRadialReference','reducerAxis','supportPlateNormal','supportPlateLengthDirection']);
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
export function amendSourceGeometry(document,{id,kind,locator,changes},policy){
 if(!['documented','authored'].includes(kind)||typeof locator!=='string'||!locator.trim()||!object(changes)||!Object.keys(changes).length)throw Error('Explicit documented or authored source locator and geometry values required');
 const matches=document.components.filter(c=>c.id===id);if(matches.length!==1)throw Error('Unique source occurrence required');
 const c=matches[0],d=c.derived||{},before=d.engineeringGeometry||{};
 if(d.geometryAssembly||d.geometryExchange?.bodies?.length||publishNativeGeometryDocument(document,policy).components.find(x=>x.id===id)?.derived?.geometryExchange?.bodies?.some(b=>b.role==='physical'))throw Error('Existing physical geometry retained; use explicit body or engineering editing');
 const next={...before},delta=[];
 for(const [k,v] of Object.entries(changes)){
  let valid=false,unit;
  if(numeric.has(k)){valid=typeof v==='number'&&Number.isFinite(v)&&v>0&&(k!=='flangeBoltCount'||Number.isSafeInteger(v)&&v>=2&&v<=128);unit=k.endsWith('Mm')?'mm':'count';}
  else if(angle.has(k)){valid=typeof v==='number'&&Number.isFinite(v);unit='deg';}
  else if(vectors.has(k)){valid=object(v)&&['x','y','z'].every(a=>typeof v[a]==='number'&&Number.isFinite(v[a]))&&Math.hypot(v.x,v.y,v.z)>0;unit='model XYZ direction';}
  else if(k==='flangeMatingFace'){valid=['EP1','EP2'].includes(v);unit='source anchor role';}
  else if(k==='valveSections'){valid=typeof v==='string'&&v.trim().length>0;unit='explicit mm section record';}
  if(!valid)throw Error('Unsupported, invalid, or missing explicit source geometry value: '+k);
  next[k]=structuredClone(v);delta.push({field:k,previous:Object.hasOwn(before,k)?structuredClone(before[k]):null,entered:structuredClone(v),unit});
 }
 if(next.odMm>0&&next.wallThicknessMm>0&&next.wallThicknessMm*2>=next.odMm)throw Error('Contradictory entered OD/wall; retain source and correct entered dimensions');
 if(next.reducerSmallOdMm>0&&next.odMm>0&&next.reducerSmallOdMm>next.odMm)throw Error('Entered reducer small end exceeds large end; explicit physical end ownership needed');
 const history=Array.isArray(d.geometrySourceAmendments)?d.geometrySourceAmendments:[];
 const amended={...d,engineeringGeometry:next,geometrySourceAmendments:[...history,{schema:'source-geometry-amendment/1',occurrenceId:id,kind,locator:locator.trim(),authority:'explicit entered values; not independently verified against original',changes:delta}]};
 // Old unresolved mesh caches cannot override the explicit entered geometry,
 // yet previous rejected and historical records must remain in evidence.
 if(d.geometryExchange){amended.geometryExchangeBeforeAmendment=d.geometryExchange;delete amended.geometryExchange;}
 return {...document,components:document.components.map(x=>x===c?{...c,derived:amended}:x)};
}
