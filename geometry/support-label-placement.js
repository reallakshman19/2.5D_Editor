// WT-01 SP-13 (E-31): a support label sits on its support, just above the pipe surface.
// Before this, labels were lifted 6 scene units (6 m) above the support point, so they
// floated far from the pipes, and supports without a SUPPORT-NAME attribute had no label.
import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
import {nominalOutsideDiameterMm} from '../core/engineering/nominal-size.js';

export const SUPPORT_LABEL_CLEARANCE_MM = 50;
const finite = p => p && [p.x, p.y, p.z].every(Number.isFinite);

/** The support's tag: SUPPORT-NAME first, then other name fields, then its id. */
export function supportLabelText(comp){
 const a = comp?.attributes || {};
 for (const k of ['<SUPPORT_NAME>', 'SUPPORT_NAME', 'SUPPORT-NAME', 'NAME', 'TAG', 'ENGINEERING_ATTACHMENT_ID']) {
  const v = a[k]; if (v != null && String(v).trim()) return String(v).trim();
 }
 return comp?.id != null && String(comp.id).trim() ? String(comp.id).split(':')[0] : null;
}

/** Pipe outside diameter at the support, in mm (explicit OD, else nominal size, else 0). */
export function supportPipeOdMm(comp){
 const od = componentOutsideDiameter(comp || {});
 if (Number.isFinite(od) && od > 0) return od;
 const a = comp?.attributes || {}, size = a.SIZE ?? a.size ?? a['NOMINAL-SIZE'] ?? comp?.geometry?.size;
 // A bare number is read as DN first, then NPS (the same rule as the end-fitting sizes).
 const t = String(size ?? '').trim(), bare = /^\d+(\.\d+)?$/.test(t);
 const nominal = !t ? null : bare ? (nominalOutsideDiameterMm('DN' + t) ?? nominalOutsideDiameterMm('NPS' + t)) : nominalOutsideDiameterMm(t);
 return Number.isFinite(nominal) && nominal > 0 ? nominal : 0;
}

/**
 * Label anchor in model mm: the support point, lifted OD/2 + clearance along the model's
 * vertical (+Z model, which the scene shows as up).
 */
export function supportLabelPoint(origin, odMm = 0, clearanceMm = SUPPORT_LABEL_CLEARANCE_MM){
 if (!finite(origin)) return null;
 const lift = Math.max(0, Number(odMm) || 0) / 2 + clearanceMm;
 return {x: origin.x, y: origin.y, z: origin.z + lift};
}
