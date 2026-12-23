// Read-only access to the pinned steel sections. All dimensions are millimetres.
import {STEEL_ROWS} from './steel-sections.generated.js';
export {STEEL_CATALOGUE_VERSION} from './steel-source-pin.js';
const key=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase();
const rows=new Map(STEEL_ROWS.map(r=>[key(r.id),Object.freeze(r)]));
export const steelSections=()=>[...rows.values()];
export const steelFamilies=()=>[...new Set(STEEL_ROWS.map(r=>r.family))];
/** Exact designation only (letter case and repeated spaces ignored); no nearest match. */
export const steelSection=id=>rows.get(key(id))||null;
