// WT-01 E-18: Draft 2D showed support names but no line or size labels. A route pipe span of
// at least LINE_LABEL_MIN_SPAN_MM gets "<line> · NPS n" 30% along it (supports often sit at
// mid-span, and in Plan the lift is along the view direction), just above the pipe
// (the same lift as support labels). Overlapping labels are thinned by the label publication,
// support labels first.
import {nominalSizeLabel} from '../core/engineering/nominal-size.js';
import {supportLabelPoint,supportPipeOdMm} from './support-label-placement.js';

export const LINE_LABEL_MIN_SPAN_MM = 1000;
export const LINE_LABEL_SPAN_FRACTION = 0.3;
const finite = p => p && [p.x, p.y, p.z].every(Number.isFinite);

export function lineLabelText(comp){
 const a = comp?.attributes || {}, ref = String(a['PIPELINE-REFERENCE'] ?? '').trim();
 const raw = String(a.SIZE ?? a.size ?? '').trim(), size = raw ? nominalSizeLabel(raw).replace(/\s*\(DN [^)]*\)$/, '') : '';
 const text = [ref, size].filter(Boolean).join(' · ');
 return text || null;
}

/** Label point for an engineering route span, or null for short or non-route pipes. */
export function lineLabelPoint(comp){
 if (comp?.type !== 'PIPE' || !comp.attributes?.ROUTE_ID) return null;
 const a = comp.geometry?.ep1, b = comp.geometry?.ep2;
 if (!finite(a) || !finite(b) || Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < LINE_LABEL_MIN_SPAN_MM) return null;
 const t = LINE_LABEL_SPAN_FRACTION;
 return supportLabelPoint({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t}, supportPipeOdMm(comp));
}
