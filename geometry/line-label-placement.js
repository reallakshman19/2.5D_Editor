// WT-01 E-18: Draft 2D showed support names but no line or size labels. A route pipe span of
// at least LINE_LABEL_MIN_SPAN_MM gets "<line> · NPS n SCH m" 30% along it (supports often sit at
// mid-span, and in Plan the lift is along the view direction), just above the pipe
// (the same lift as support labels). Overlapping labels are thinned by the label publication,
// support labels first. The DXF has the same text beside the same spans (formats/dxf/line-texts.js).
import {nominalSizeLabel} from '../core/engineering/nominal-size.js';
import {lineNumber} from '../core/engineering/line-number.js';
import {supportLabelPoint,supportPipeOdMm} from './support-label-placement.js';

export const LINE_LABEL_MIN_SPAN_MM = 1000;
export const LINE_LABEL_SPAN_FRACTION = 0.3;
const finite = p => p && [p.x, p.y, p.z].every(Number.isFinite), text = v => String(v ?? '').trim();

/** Line number, size and schedule, as far as the pipe has them. A pipe without a line number is not named after the app's own word for that. */
export function lineLabelText(comp, join = ' · '){
 const a = comp?.attributes || {}, raw = text(a.SIZE ?? a.size), schedule = text(a.SCHEDULE);
 const size = [raw && nominalSizeLabel(raw).replace(/\s*\(DN [^)]*\)$/, ''), /^\d+S?$/i.test(schedule) ? 'SCH ' + schedule.toUpperCase() : schedule].filter(Boolean).join(' ');
 return [lineNumber(a), size].filter(Boolean).join(join) || null;
}

/** Is this an engineering route span that is long enough for a label? */
export const hasLineLabel = (comp, a = comp?.geometry?.ep1, b = comp?.geometry?.ep2) =>
 comp?.type === 'PIPE' && !!comp.attributes?.ROUTE_ID && finite(a) && finite(b) && Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) >= LINE_LABEL_MIN_SPAN_MM;

/** Label point for an engineering route span, or null for short or non-route pipes. */
export function lineLabelPoint(comp){
 if (!hasLineLabel(comp)) return null;
 const a = comp.geometry.ep1, b = comp.geometry.ep2, t = LINE_LABEL_SPAN_FRACTION;
 return supportLabelPoint({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t}, supportPipeOdMm(comp));
}
