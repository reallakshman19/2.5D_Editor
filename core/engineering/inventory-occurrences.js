import {SOLID_TYPES} from './shape-solid.js';
import {reportedPhysicalInventoryGroup} from './inventory-grouping.js';
import {componentQuantities,QUANTITY_FIELDS} from './engineering-quantities.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
// Walls and objects are no piping parts, and steel members have their own schedule (steel-schedule.js), so piping counts stay piping only.
export function inventoryIncludes(c){return !['GUIDE','LINE_GUIDE','SPLINE_GUIDE','STEEL-MEMBER',...SOLID_TYPES].includes(String(c.type||'UNKNOWN'));}
export function* inventoryOccurrenceRows(components,owner){
 for(const c of components){
  if(!inventoryIncludes(c))continue;
  const a=c.attributes||{},g=c.geometry||{},solidAssembly=c.type==='SUPPORT'&&g.supportProfile==='SOLID_ASSEMBLY'?supportSolidAssembly(c):undefined;
  const q=componentQuantities(c,{solidAssembly}),warnings=[...new Set([...(c.metadata?.warnings||[]),...(c.warnings||[]),...(solidAssembly?.materialWarnings||[]),...(a['ENGINEERING-WARNING']?[a['ENGINEERING-WARNING']]:[])])];
  yield {...reportedPhysicalInventoryGroup(c,q),owner,occurrenceId:String(c.id),routeId:a.ROUTE_ID??'',segmentId:a.SEGMENT_ID??'',attachmentId:a.ENGINEERING_ATTACHMENT_ID??'',pipeline:a['PIPELINE-REFERENCE']??'',assemblyId:a['ASSEMBLY-ID']??'',assemblyRole:a['ASSEMBLY-ROLE']??'',catalogueSource:a['CATALOGUE-SOURCE']??'',catalogueFieldSources:a['CATALOGUE-FIELD-SOURCES']??'',catalogueOverrides:a['CATALOGUE-OVERRIDES']??'',originalCatalogueId:a['ENGINEERING-ORIGINAL-CATALOGUE-ID']??'',quantityStatus:c.metadata?.equipmentQuantityStatus??a['ENGINEERING-QUANTITY-STATUS']??'',warningText:warnings.join('; '),count:1,lengthMm:c.type==='PIPE'&&g.ep1&&g.ep2?Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z):0,unresolved:Number(Boolean(warnings.length||c.type==='PIPE'&&(!g.ep1||!g.ep2))),...q,known:Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,Number(q[k]!==null)]))};
 }
}
