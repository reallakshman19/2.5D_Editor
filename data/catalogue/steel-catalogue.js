// Read-only access to the pinned steel sections, and to cable tray, which is drawn with the same tools.
// Lists hold steel unless trays are asked for; a name is found in both. All dimensions are millimetres.
import {STEEL_ROWS} from './steel-sections.generated.js';
import {TRAY_CATALOGUE_VERSION,TRAY_ROWS} from './tray-catalogue.js';
import {STEEL_CATALOGUE_VERSION} from './steel-source-pin.js';
export {STEEL_CATALOGUE_VERSION};
const key=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase();
const rows=new Map([...STEEL_ROWS,...TRAY_ROWS].map(r=>[key(r.id),Object.freeze(r)]));
export const isTray=section=>section?.use==='TRAY';
export const steelSections=({trays=false}={})=>[...rows.values()].filter(r=>isTray(r)===trays);
export const steelFamilies=options=>[...new Set(steelSections(options).map(r=>r.family))];
/** The version to store beside a section, so that a later change of its table can be seen. */
export const sectionVersion=section=>isTray(section)?TRAY_CATALOGUE_VERSION:STEEL_CATALOGUE_VERSION;
/** Exact designation only (letter case and repeated spaces ignored); no nearest match. */
export const steelSection=id=>rows.get(key(id))||null;
