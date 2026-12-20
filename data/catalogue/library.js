import {canonicalNps} from './nominal.js';
import {registerPipeSectionRows} from '../../core/engineering/pipe-section.js';
import {createPipeEndAuthority,enrichReducerPipeEnds} from './pipe-end-authority.js';
import {PCD_REVISION,familyForComponent} from './source-pin.js';
import {projectCatalogueRow,createNominalMap} from './project-row.js';
import {createMasterDbResolver} from '../masterdb-resolver.js';
import {createResolverResult} from '../masterdb-contract.js';
const base=new URL('./snapshot/',import.meta.url);
export function createCatalogueLibrary({read=async name=>{const response=await fetch(new URL(name,base));if(!response.ok)throw Error('Catalogue snapshot unavailable ('+response.status+'): '+name+'. Prepare the pinned browser runtime with npm run prepare:runtime or use the prepared deployment');return response.json();}}={}){
 let manifestPromise,pipeEndLookup,layoutPromise;
 const packs=new Map(),pending=new Map(),mapped=new Map(),byId=new Map(),conflicts=new Set();
 const manifest=()=>manifestPromise??=read('manifest.json').then(m=>{if(m.revision!==PCD_REVISION||!Array.isArray(m.families))throw Error('Catalogue version mismatch');return m;}).catch(e=>{manifestPromise=null;throw e;});
 async function rawFamily(family){
  if(packs.has(family))return packs.get(family);
  if(pending.has(family))return pending.get(family);
  const task=(async()=>{const m=await manifest(),f=m.families.find(x=>x.family===family);if(!f)throw Error('Unknown catalogue family '+family);
   const pack=await read(f.file);if(pack.revision!==m.revision||pack.family!==family||pack.rows.length!==f.rowCount)throw Error('Catalogue pack mismatch '+family);
   for(const row of pack.rows)byId.set(row.id,row);
   for(const item of pack.conflicts||[])conflicts.add(item.id);
   packs.set(family,pack.rows);return pack.rows;
  })().finally(()=>pending.delete(family));pending.set(family,task);return task;
 }
 async function loadFamily(family){
  if(mapped.has(family))return mapped.get(family);
  const [rows,pipes]=await Promise.all([rawFamily(family),rawFamily('PIPE')]);
  if(mapped.has(family))return mapped.get(family);
  const nominalMap=createNominalMap(pipes);let result=rows.map(row=>projectCatalogueRow(row,family,nominalMap,PCD_REVISION));if(family==='REDUCER'){pipeEndLookup??=createPipeEndAuthority(pipes.map(row=>projectCatalogueRow(row,'PIPE',nominalMap,PCD_REVISION)),id=>conflicts.has(id));result=result.map(row=>enrichReducerPipeEnds(row,pipeEndLookup));}
  mapped.set(family,result);return result;
 }
 async function loadLayoutReferences(family){
  if(family!=='VALVE')return [];
  return layoutPromise??=manifest().then(async m=>{
   const meta=m.layoutReferences;if(!meta)return [];
   const found=await read(meta.file),ordinary=await rawFamily('VALVE');
   if(meta.family!==family||found.family!==family||found.revision!==m.revision||!Array.isArray(found.rows)||found.rows.length!==meta.rowCount)
    throw Error('Layout reference snapshot mismatch');
   const ids=new Set(ordinary.map(r=>r.id));
   return found.rows.map(row=>{
    if(ids.has(row.id)||!row.id||row.usage!=='LAYOUT_ONLY'||Object.keys(row.weights||{}).length||Object.keys(row.dimensions||{}).join()!=='buttWeldLengthMm')throw Error('Invalid layout reference '+row.id);
    ids.add(row.id);
    return {...projectCatalogueRow(row,family,new Map(),m.revision),usage:row.usage,referenceOnly:row.referenceOnly};
   });
  }).catch(e=>{layoutPromise=null;throw e;});
 }
 return {manifest,loadFamily,loadLayoutReferences,rows:family=>mapped.get(family)||null,raw:id=>byId.get(id)||null,hasConflict:id=>conflicts.has(id)};
}
// WT-01 SP-05: load the PIPE rows so size + schedule resolve OD and wall without a record.
export function preloadPipeSections(library){library.loadFamily('PIPE').then(registerPipeSectionRows).catch(e=>console.warn('Pipe table unavailable; OD/wall need a catalogue record:',e?.message||e));return library;}
const clean=v=>String(v??'').trim().toUpperCase();
function nominalQuery(query,rows){
 const q={...query};
 for(const [field,npsField] of [['size','nominalNps'],['branchSize','branchNps']]){
  const raw=clean(q[field]);if(!raw)continue;
  if(/^DN\s*\d+$/.test(raw))q[field]=raw.replace(/^DN\s*/,'');
  else if(/^NPS\s*/.test(raw)){
   const n=raw.replace(/^NPS\s*/,''),values=[...new Set(rows.filter(r=>canonicalNps(n)&&canonicalNps(r[npsField])===canonicalNps(n)).map(r=>r[field]).filter(Boolean))];
   q[field]=values.length===1?values[0]:raw;
  }
 }
 if(clean(q.endType)==='BUTTWELD')q.endType='BW';
 return q;
}
export function createDesignerCatalogueResolver(store,library){
 const legacy=createMasterDbResolver(store),resolvers=new Map();
 return {library,async prepare(component){const family=familyForComponent(component);return family?library.loadFamily(family):[];},
 resolveComponent(query={}, {publish=true}={}){
  const family=familyForComponent(query.component),rows=family&&library.rows(family);
  const flangeSourceId=family==='FLANGE'&&typeof query.recordId==='string'&&query.recordId.startsWith('FLANGE|');
  // A project row cannot stand in for an unverified shared flange identity.
  if(flangeSourceId&&!rows){
   const result=createResolverResult({warnings:['CATALOGUE_NOT_LOADED','FLANGE_SOURCE_VERIFICATION_REQUIRED']});
   if(publish)store.setLastResolution(result);return result;
  }
  const sourceFlange=flangeSourceId?rows.find(r=>r.id===query.recordId):null;
  const held=sourceFlange?.placementHold?sourceFlange:null;
  if(held){
   const result=createResolverResult({alternatives:[held],warnings:['CATALOGUE_PLACEMENT_HELD',held.placementHold.code]});
   if(publish)store.setLastResolution(result);return result;
  }
  // Explicit project record selection is retained, never automatic seed fallback.
  if(!sourceFlange&&query.recordId&&store.getRows().some(r=>r.id===query.recordId))return legacy.resolveComponent(query);
  if(!rows){const result=createResolverResult({warnings:[family?'CATALOGUE_NOT_LOADED':'NO_CATALOGUE_FAMILY']});if(publish)store.setLastResolution(result);return result;}
  if(!resolvers.has(family))resolvers.set(family,createMasterDbResolver({getRows:()=>library.rows(family),setLastResolution:()=>{}}));
  const normalized=nominalQuery(query,rows);
  // Line pressure class is not a dimensional key for schedule-based pipe/BW records.
  // Only omit the contextual class for families whose source key has no class rating.
  if(['ELBOW','TEE','REDUCER','PIPE'].includes(clean(normalized.component)))delete normalized.rating;
  // A route schedule can coexist with a class-keyed component; it must not be mistaken for a source schedule.
  if(['VALVE','FLANGE','GASKET','LINE_BLANK'].includes(family)&&rows.every(r=>!r.schedule))delete normalized.schedule;
  const result=resolvers.get(family).resolveComponent(normalized);
  if(result.ok&&result.resolved.placementHold){
   result.alternatives=[result.resolved,...result.alternatives.filter(r=>r.id!==result.resolved.id)];
   result.ok=false;result.resolved=null;result.matchKey=null;result.source='manual';result.warnings=['CATALOGUE_PLACEMENT_HELD',result.alternatives[0].placementHold.code];
  }
  if(result.ok&&library.hasConflict(result.resolved.id)&&!query.recordId){
   result.alternatives=[result.resolved,...result.alternatives];result.ok=false;result.resolved=null;result.matchKey=null;result.source='manual';result.warnings=['CATALOGUE_SOURCE_CONFLICT'];
  }
  if(result.ok){result.source='pipe-component-data';if(result.resolved.dataStatus!=='READY')result.warnings.push('CATALOGUE_PARTIAL_DATA');if(library.hasConflict(result.resolved.id))result.warnings.push('CATALOGUE_SOURCE_CONFLICT_EXPLICIT_SELECTION');}
  if(publish)store.setLastResolution(result);return result;
 }};
}
