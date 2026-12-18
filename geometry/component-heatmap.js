import {colorForMaterial,heatMapColor} from './pipe-geometry.js';
import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
import {PROCESS_FIELDS,PROCESS_LEGACY_ALIASES,parseProcessValue} from '../core/engineering/process-properties.js';
// E-32: the heatmap menu offers T1/T2/T3/P1, but engineering components carry
// the canonical TEMPERATURE-n / PRESSURE-1 attributes (in °C / kPa). Read the
// canonical attribute first, then the LFEA and legacy aliases.
const PROCESS_HEATMAP=Object.freeze(Object.fromEntries(PROCESS_FIELDS.flatMap(([,attr,,kind,alias])=>{
  const names=[attr,...(alias?[alias]:[]),...(PROCESS_LEGACY_ALIASES[attr]||[])];
  return names.filter(n=>/^[TP]\d$/.test(n)||n===attr).map(n=>[n,{names,kind}]);
})));
function processHeatmapValue(comp,field){
  const spec=PROCESS_HEATMAP[field];if(!spec)return undefined;
  for(const source of [comp.attributes,comp.raw]){
    if(!source)continue;
    for(const name of spec.names){const raw=source[name];if(raw===undefined||raw===null||raw==='')continue;const parsed=parseProcessValue(raw,spec.kind);if(parsed)return parsed.value;}
  }
  return null;
}
export function heatmapValue(comp,field){
  if(field==='OD')return componentOutsideDiameter(comp);
  const processValue=processHeatmapValue(comp,field);if(processValue!==undefined)return processValue;
  const raw=field==='bore'?(comp.geometry?.bore??comp.attributes?.BORE??comp.raw?.BORE):comp.attributes?.[field];
  if(raw===undefined||raw===null||raw==='')return null;
  const n=Number(raw);return Number.isFinite(n)?n:null;
}

export function assignedHeatmapRange(components, field) {
  let min = Infinity;
  let max = -Infinity;

  for (const comp of components) {
    const val = heatmapValue(comp,field);

    if (val !== null && !isNaN(val)) {
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }

  return min === Infinity ? null : { min, max };
}

export function buildHeatmapRange(components,field){
  return assignedHeatmapRange(components,field)??{min:0,max:1};
}

export function componentHeatmapColor(comp,field,range={min:0,max:1}){
  const rangeDiff=range.max-range.min||1;
  let colorHex = 0xb8c4d2;

  if (field === 'material') {
    let mat = 'UNKNOWN';
    if (comp.attributes?.['MATERIAL']) mat = comp.attributes['MATERIAL'];
    else if (comp.raw?.['MATERIAL']) mat = comp.raw['MATERIAL'];
    else if (comp.attributes?.['MATERIAL-1']) mat = comp.attributes['MATERIAL-1'];
    else if (comp.raw?.['MATERIAL-1']) mat = comp.raw['MATERIAL-1'];
    colorHex = colorForMaterial(mat);
  } else {
    const val = heatmapValue(comp,field);

    if (val !== null && !isNaN(val)) {
      const normalized = (val - range.min) / rangeDiff;
      colorHex = heatMapColor(normalized);
    }
  }

  return colorHex;
}

