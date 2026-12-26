import {SOLID_TYPES} from './shape-solid.js';
import {reportedPhysicalInventoryGroup} from './inventory-grouping.js';
import {componentQuantities,QUANTITY_FIELDS} from './engineering-quantities.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {routeDependencies,routeSegment} from './route-dependencies.js';
import {classQualificationContext,fittingClassValues,pipeClassValues,validateClassOccurrence} from './piping-class-validation.js';
import {physicalGeometryFields} from './physical-dimensions.js';
// Walls and objects are no piping parts, and steel members have their own schedule (steel-schedule.js), so piping counts stay piping only.
export function inventoryIncludes(c){return !['GUIDE','LINE_GUIDE','SPLINE_GUIDE','STEEL-MEMBER',...SOLID_TYPES].includes(String(c.type||'UNKNOWN'));}
function quantityEvidence(c,q){
 const a=c.attributes||{},g=c.geometry||{},pipe=c.type==='PIPE',support=c.type==='SUPPORT',details=[];
 if(pipe&&!(g.odMm>0))details.push('OD unavailable');
 if(pipe&&(!(g.wallThicknessMm>0)||g.wallThicknessMm>=g.odMm/2))details.push('Wall unavailable or incompatible');
 if(pipe&&q.catalogueProcurementMassKg===null)details.push('No sourced pipe stock mass');
 if(support&&q.metalVolumeM3===null)details.push('Support hardware volume unavailable');
 if(c.type==='BOLT'&&!(Number(a['BOLT-QUANTITY'])>0))details.push('Bolt quantity unavailable');
 if(q.dryMassKg===null)details.push('Dry mass unavailable');
 if(q.operatingMassKg===null&&!support&&c.type!=='BOLT')details.push('Operating mass inputs incomplete');
 const dryMassBasis=q.dryMassKg===null?'UNKNOWN':a['DRY-MASS-KG']!=null?
  (a['CATALOGUE-RECORD-ID']&&a['CATALOGUE-FIELD-SOURCES']?'Declared mass · see catalogue field trace':'Authored dry mass'):
  'Modeled mass';
 return {dryMassBasis,quantityInputsMissing:details.join(' · ')};
}
export function* inventoryOccurrenceRows(components,owner,route=null){
 const ctx=route&&classQualificationContext(route),index=route&&routeDependencies(route);
 for(const c of components){
  if(!inventoryIncludes(c))continue;
  const a=c.attributes||{},g=c.geometry||{},solidAssembly=c.type==='SUPPORT'&&g.supportProfile==='SOLID_ASSEMBLY'?supportSolidAssembly(c):undefined;
  const q=componentQuantities(c,{solidAssembly}),warnings=[...new Set([...(c.metadata?.warnings||[]),...(c.warnings||[]),...(solidAssembly?.materialWarnings||[]),...(a['ENGINEERING-WARNING']?[a['ENGINEERING-WARNING']]:[])])];
  const span=route&&routeSegment(route,a.SEGMENT_ID,index),attachment=route?.engineering?.[index.attachments.get(a.ENGINEERING_ATTACHMENT_ID)],
   values=span?pipeClassValues(route,span):attachment?fittingClassValues(route,attachment):null;
  const qualification=ctx&&values&&ctx.pack&&c.type!=='SUPPORT'?validateClassOccurrence(ctx,c.type,values):null;
  const ruleRefs=qualification?[...new Set(qualification.checks.flatMap(check=>check.rules.map(rule=>rule.id+' @ '+rule.reference)))].join(' · '):'';
  const section=span&&physicalGeometryFields(values),fields=a['CATALOGUE-FIELD-SOURCES']||'';
  let identity;
  if(span&&values.custom?.['CATALOGUE-IDENTITY'])try{identity=JSON.parse(values.custom['CATALOGUE-IDENTITY']);}catch{}
  const pinned=identity&&identity.size===values.size&&identity.schedule===values.schedule&&identity.odMm===section.odMm&&
   identity.wallThicknessMm===section.wallThicknessMm&&a['CATALOGUE-REVISION'];
  const dimensionBasis=span?(section.odMm?(pinned?'Pinned section, see field trace':identity?'Authored section differs from source pin':
   span.properties?.odMm>0?'Occurrence OD':'Authored section'):'OD unknown'):'';
  yield {...reportedPhysicalInventoryGroup(c,q),owner,occurrenceId:String(c.id),routeId:a.ROUTE_ID??'',segmentId:a.SEGMENT_ID??'',attachmentId:a.ENGINEERING_ATTACHMENT_ID??'',
   sourceSegmentId:span?.sourceSegmentId??attachment?.sourceSegmentId??'',hostSegmentId:attachment?.anchor?.segmentId??'',
   sourceGeometry:span?.sectionFlipSource?JSON.stringify(span.sectionFlipSource):attachment?.payload?.productionTee?JSON.stringify(attachment.payload.productionTee):
    c.metadata?.vesselMount?JSON.stringify(c.metadata.vesselMount):'',
   vesselId:c.metadata?.vesselMount?.vesselId??'',vesselHardwareSource:c.metadata?.saddleHardware?.sourceRef??'',
   pipeline:a['PIPELINE-REFERENCE']??'',assemblyId:a['ASSEMBLY-ID']??'',assemblyRole:a['ASSEMBLY-ROLE']??'',
   classId:ctx?.id||'',classRevision:ctx?.revision??'',classStatus:qualification?.status||(span||attachment&&c.type!=='SUPPORT'?'UNKNOWN':''),
   classSource:ctx?.pack?ctx.pack.source.document+' · '+ctx.pack.source.edition:'',classRules:ruleRefs,dimensionBasis,
   catalogueSource:a['CATALOGUE-SOURCE']??'',catalogueFieldSources:fields,catalogueOverrides:a['CATALOGUE-OVERRIDES']??'',originalCatalogueId:a['ENGINEERING-ORIGINAL-CATALOGUE-ID']??'',
   quantityStatus:c.metadata?.equipmentQuantityStatus??a['ENGINEERING-QUANTITY-STATUS']??'',...quantityEvidence(c,q),warningText:warnings.join('; '),count:1,
   lengthMm:c.type==='PIPE'&&g.ep1&&g.ep2?Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z):0,
   unresolved:Number(Boolean(warnings.length||c.type==='PIPE'&&(!g.ep1||!g.ep2))),...q,known:Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,Number(q[k]!==null)]))};
 }
}
