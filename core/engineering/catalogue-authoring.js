import {PCD_REVISION} from '../../data/catalogue/source-pin.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {nominalSizeToDn} from './nominal-size.js';
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function isPinnedCatalogueRow(row,component){
 return !!(row&&row.component===component&&row.id&&row.source&&row.revision===PCD_REVISION);
}
// The selected source is an occurrence definition, not its occurrence ID.
export function catalogueOccurrencePayload(row){
 if(!isPinnedCatalogueRow(row,row?.component))throw Error('Select an actual pinned catalogue record');
 const {id,source,fieldSources,...values}=row;
 return {...values,catalogueRecordId:id,catalogueSource:source,catalogueFieldSources:{...fieldSources},
  catalogueNominalNps:row.nominalNps,catalogueNominalDn:row.size,provenance:'pipe-component-data',
  ...(positive(row.weight)&&fieldSources?.weight?{dryMassKg:row.weight}:{})};
}
export function pipeCatalogueProperties(prior,row,{classManaged=false}={}){
 if(!isPinnedCatalogueRow(row,'PIPE')||!row.size||!row.schedule)throw Error('Choose an identified source pipe and schedule');
 const next={...prior,custom:{...prior?.custom}};
 for(const key of ['odMm','OD_MM','OUTSIDE-DIAMETER','wallThicknessMm','size','schedule','materialGrade','catalogueWeightKgPerM','catalogueNominalNps','CATALOGUE-RECORD-ID','CATALOGUE-SOURCE','CATALOGUE-VERSION','CATALOGUE-REVISION','CATALOGUE-FIELD-SOURCES','CATALOGUE-OVERRIDES','CATALOGUE-IDENTITY','ENGINEERING-ORIGINAL-CATALOGUE-ID','PIPE-SECTION-TABLE-RECORD-ID','PIPE-SECTION-TABLE-FIELDS']){
  delete next[key];delete next.custom[key];
 }
 // Explicit missing dimensions suppress inherited physical authority.
 Object.assign(next,{size:row.size,schedule:row.schedule,odMm:positive(row.odMm)?row.odMm:null,
  wallThicknessMm:positive(row.wallThicknessMm)&&positive(row.odMm)&&row.wallThicknessMm<row.odMm/2?row.wallThicknessMm:null,
  catalogueClassManaged:classManaged,...(row.nominalNps?{catalogueNominalNps:row.nominalNps}:{})});
 if(row.materialGrade&&row.fieldSources?.materialGrade)next.materialGrade=row.materialGrade;
 Object.assign(next.custom,{'CATALOGUE-RECORD-ID':row.id,'CATALOGUE-SOURCE':row.source,'CATALOGUE-VERSION':row.datasetVersion||'',
  'CATALOGUE-REVISION':row.revision,'CATALOGUE-FIELD-SOURCES':JSON.stringify(row.fieldSources||{})});
 next.custom['CATALOGUE-IDENTITY']=JSON.stringify({size:next.size,schedule:next.schedule,odMm:next.odMm,wallThicknessMm:next.wallThicknessMm});
 if(positive(row.weightKgPerM)&&row.fieldSources?.weightKgPerM)next.custom.catalogueWeightKgPerM=row.weightKgPerM;
 return next;
}
export function applyCataloguePipeRow(route,segmentId,row,options={}){
 const i=route.segments.findIndex(s=>s.id===segmentId&&(!s.kind||s.kind==='PIPE'));
 if(i<0)throw Error('Selected pipe span no longer exists');
 const original=route.segments[i],properties=pipeCatalogueProperties(original.properties,row,options),warnings=[];
 if(properties.odMm===null||properties.wallThicknessMm===null)warnings.push('Source pipe has unresolved physical dimensions; previous wall/OD not reused');
 const priorSize=original.properties?.size??route.spec?.size,priorDn=spanNominalDn(route,original);
 // WT-01 SP-05: compare nominal sizes, not text ('NPS8' and '200' are the same size).
 if(priorSize&&(priorDn!==null?priorDn!==Number(String(row.size).replace(/^DN\s*/i,'')):String(priorSize).replace(/^DN\s*/i,'')!==String(row.size)))warnings.push('Pipe nominal size changed; review adjacent fittings and transitions');
 return {route:{...route,segments:replaceFixedRecords(route.segments,[[i,{...original,properties}]])},warnings};
}

// WT-01 SP-05 (E-16): apply one exact pipe record to every PIPE span of the line (route)
// with the same nominal size, in one transaction. Spans of another size (after a reducer)
// and spans already on this exact record are left alone.
export function spanNominalDn(route,segment){
 const size=segment?.properties?.size??route?.spec?.size;if(size===undefined||size===null||size==='')return null;
 const dn=nominalSizeToDn(size);if(dn!==null)return dn;const n=Number(String(size).replace(/^DN\s*/i,''));return Number.isFinite(n)&&n>0?n:null;
}
// Record identity alone does not prove the active dimensions and provenance still
// match the selected source. Re-applying a named row explicitly restores stale
// overrides, but leaves exact matches and unrelated nominal sizes untouched.
export function catalogueRecordMatchesSpan(segment,row){
 if(!isPinnedCatalogueRow(row,'PIPE'))return false;
 const current=segment?.properties||{},expected=pipeCatalogueProperties(current,row,{classManaged:current.catalogueClassManaged===true});
 const keys=['size','schedule','odMm','wallThicknessMm','materialGrade','catalogueNominalNps'];
 const custody=['CATALOGUE-RECORD-ID','CATALOGUE-SOURCE','CATALOGUE-VERSION','CATALOGUE-REVISION','CATALOGUE-FIELD-SOURCES','CATALOGUE-IDENTITY','catalogueWeightKgPerM','CATALOGUE-OVERRIDES','ENGINEERING-ORIGINAL-CATALOGUE-ID','PIPE-SECTION-TABLE-RECORD-ID','PIPE-SECTION-TABLE-FIELDS'];
 return keys.every(k=>Object.is(current[k],expected[k]))&&custody.every(k=>Object.is(current.custom?.[k],expected.custom?.[k]));
}
export function lineCataloguePipeSpans(route,row){
 const dn=Number(String(row?.size??'').replace(/^DN\s*/i,''));
 return (route?.segments||[]).filter(s=>(!s.kind||s.kind==='PIPE')&&spanNominalDn(route,s)===dn&&!catalogueRecordMatchesSpan(s,row)).map(s=>s.id);
}
export function applyCataloguePipeRowToLine(route,row){
 const ids=lineCataloguePipeSpans(route,row);if(!ids.length)throw Error('No '+row.size+' pipe span on this line needs this record');
 let current=route;const warnings=[];
 for(const id of ids){const next=applyCataloguePipeRow(current,id,row);current=next.route;warnings.push(...next.warnings);}
 return {route:current,warnings:[ids.length+' span(s) on this line set to '+row.id,...new Set(warnings)],count:ids.length};
}

// Explicit model-space endpoints, no implicit coordinates or geometry.
export function cataloguePipeRoutePayload(row,a,b){
 if(![a,b].every(p=>p&&[p.x,p.y,p.z].every(Number.isFinite))||Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)<=1e-6)throw Error('Enter two distinct finite XYZ endpoints in mm');
 return {points:[{x:a.x,y:a.y,z:a.z},{x:b.x,y:b.y,z:b.z}],spec:pipeCatalogueProperties({},row)};
}

// A named source pipeline is not the same as an authored route or a connected network.
export function explicitPipeline(route){const value=route?.spec?.pipeline||route?.spec?.pipelineRef;return typeof value==='string'&&value.trim()&&value!=='ROUTE-AUTHORED'?value:null;}
export function pipelineCatalogueRoutes(routes,root){const name=explicitPipeline(routes.find(r=>r.id===root));if(!name)throw Error('Selected route has no explicit source pipeline designation');return routes.filter(r=>explicitPipeline(r)===name);}
export function applyCataloguePipeRowToPipeline(routes,root,row){
 if(!isPinnedCatalogueRow(row,'PIPE'))throw Error('Choose an actual pinned pipe record');
 const selected=pipelineCatalogueRoutes(routes,root),changed=[],warnings=[];let count=0;
 for(const route of selected){if(!lineCataloguePipeSpans(route,row).length)continue;const result=applyCataloguePipeRowToLine(route,row);changed.push(result.route);count+=result.count;warnings.push(...result.warnings.map(w=>route.id+': '+w));}
 return {routes:changed,count,warnings:[count+' same-size spans across '+changed.length+' source routes on '+explicitPipeline(selected[0]),...warnings]};
}
