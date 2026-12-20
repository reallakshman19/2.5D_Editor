// Native explicit OD/wall are engineering dimensions, not nominal bore.
// A raw bend has its own physical wall authority; the circular radius is
// derived separately from typed CP/EP tangent datums, never from nominal size.
// This recovery is for raw-only imports, never stale editable history.
import {nativeCoordinateScaleMm} from './native-unit-authority.js';
const aliases={odMm:'OUTSIDE-DIAMETER',wallThicknessMm:'WALL-THICKNESS'};
const canonical=k=>k.trim().toUpperCase().replace(/[_ ]+/g,'-');
const own=(o,k)=>Object.hasOwn(o||{},k);
function dimensionValue(value,scale){
 const m=typeof value==='number'?[null,String(value),null]:typeof value==='string'?value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]+)?$/i):null;
 if(!m)return null;
 const factor=m[2]?nativeCoordinateScaleMm(m[2]):scale,n=Number(m[1]);
 return factor!==null&&Number.isFinite(n)&&n>0?n*factor:null;
}
export function recoverNativePipeDimensions(component,sourceUnits={}){
 if(!['PIPE','ELBOW','BEND'].includes(component.type)||component.derived?.engineeringAttributes)return [];
 const d=component.derived||{},g=d.engineeringGeometry||{},dims=d.dimensions||{},raw=component.rawAttributes||{},next={...g},evidence={},warnings=[];
 // Older UXML has no separate length declaration. Accept implicit numeric
 // dimensions only when both coordinate and bore declarations agree in mm.
 const scale=sourceUnits.length!=null?nativeCoordinateScaleMm(sourceUnits.length):
  nativeCoordinateScaleMm(sourceUnits.coordinates)===1&&nativeCoordinateScaleMm(sourceUnits.bore)===1?1:null;
 for(const [key,alias] of Object.entries(aliases)){
  if(own(g,key)||own(dims,key)||(key==='wallThicknessMm'&&(own(g,'wallMm')||own(dims,'wallMm'))))continue;
  const rows=Object.entries(raw).filter(([k])=>canonical(k)===alias);
  if(!rows.length)continue;
  const values=rows.map(([,v])=>dimensionValue(v,scale));
  if(values.some(v=>v===null)||values.some(v=>v!==values[0])){
   warnings.push('Ambiguous or invalid explicit source '+alias+'; retained without geometry inference');continue;
  }
  next[key]=values[0];evidence[key]={sourceKeys:rows.map(([k])=>k),values:rows.map(([,v])=>v),sourceUnits:{...sourceUnits},valueMm:values[0]};
 }
 const od=next.odMm??dims.odMm,wall=next.wallThicknessMm??next.wallMm??dims.wallThicknessMm??dims.wallMm;
 if(od!=null&&wall!=null&&wall*2>=od){
  warnings.push('Contradictory source OD/wall: nonpositive inner diameter; not recovered');
  return warnings;
 }
 if(Object.keys(evidence).length)component.derived={...d,engineeringGeometry:next,sourcePipeDimensionAuthority:evidence};
 return warnings;
}
