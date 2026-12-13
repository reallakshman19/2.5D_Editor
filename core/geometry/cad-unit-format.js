/**
 * core/geometry/cad-unit-format.js
 *
 * Shared pure formatter for document-aware CAD length/dimension readouts.
 * Reuses nativeMeasurementUnits without importing DOM, Three.js, or legacy scalers.
 */

import { nativeMeasurementUnits } from '../../formats/dxf/native-units.js';

export function getDocumentUnitLabel(cadDoc) {
  if (!cadDoc) return 'mm';
  return nativeMeasurementUnits(cadDoc).unit || 'drawing units';
}

export function formatDocLength(value, cadDoc = null, decimals = 1) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `${safe.toFixed(decimals)} ${getDocumentUnitLabel(cadDoc)}`;
}

/** Convert dimension text only; native geometry/definition points remain in source units. */
export function formatDimensionLength(value,doc,requested='doc'){
 const source=doc?nativeMeasurementUnits(doc):{unit:'drawing units',mmPerUnit:null},target={mm:1,m:1000,in:25.4}[requested];
 const unit=requested===''||requested==='none'?'':target&&source.mmPerUnit!=null?requested:source.unit;
 const v=target&&source.mmPerUnit!=null?value*source.mmPerUnit/target:value;
 const rounded=Number(v.toPrecision(10));
 return unit?String(rounded)+' '+unit:String(rounded);
}
