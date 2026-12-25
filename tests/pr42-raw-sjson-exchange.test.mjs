import test from 'node:test';
import assert from 'node:assert/strict';
import {readRawSjsonFixture} from './three-edit-asim-source.mjs';
import {readStagedSjson} from '../formats/sjson/staged-sjson-import.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {resolveAdvisoryHost} from '../core/engineering/advisory-support-association.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {ADVISORY_SUPPORT_HOST} from '../formats/uxml/advisory-support-exchange.js';
const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const id=n=>String(n.attributes?.REF||n.attributes?.NAME||n.name);
const supports=m=>m.components.filter(c=>c.type==='SUPPORT');
const reopen=m=>hydrateEditableUxml(uxmlToCeg(serializeEngineeringUxml({model:m}).text,{skipCatalogueEnrichment:true})).project.model;
function witness(m,expected){
 const rows=supports(m),routes=new Map(m.routes.map(r=>[r.id,r]));
 assert.equal(rows.length,139);
 let resolved=0;
 for(const c of rows){
  const source=expected.get(c.id);assert.ok(source,c.id);assert.ok(gap(c.geometry.origin,source.point)<=1e-6,c.id);
  assert.equal(c.attributes?.ROUTE_ID,undefined);assert.equal(c.metadata?.attachment,undefined);
  if(source.host){const r=routes.get(c.metadata?.advisoryHostRouteId),h=resolveAdvisoryHost(c,r?[r]:[]);assert.ok(h,c.id);assert.equal(h.segment.uxmlSourceId,source.host);assert.ok(Math.abs(h.fraction-source.fraction)*gap(h.a,h.b)<=1e-6);resolved++;}
  else assert.equal(c.metadata?.advisoryHostRouteId,undefined,c.id);
 }
 return resolved;
}
// Derive independent expected geometry directly from the immutable original bytes.
function expectedRows(roots){
 const result=new Map();
 for(const branch of roots){const children=branch.children||[],pipes=children.filter(n=>n.type==='PIPE');
  for(const n of children.filter(n=>n.type==='SUPPORT')){
   const p=n.attributes.POS||n.attributes.APOS,hits=[];
   for(const pipe of pipes){const a=pipe.attributes.APOS,b=pipe.attributes.LPOS;if(!a||!b)continue;
    const d=[b.x-a.x,b.y-a.y,b.z-a.z],v=[p.x-a.x,p.y-a.y,p.z-a.z],l2=d.reduce((s,x)=>s+x*x,0);if(!l2)continue;
    const t=v.reduce((s,x,i)=>s+x*d[i],0)/l2;
    if(t>=0&&t<=1&&Math.hypot(...v.map((x,i)=>x-t*d[i]))<=1e-6)hits.push({host:id(pipe),fraction:t});
   }
   result.set(id(n),{point:p,...(hits.length===1?hits[0]:{})});
  }
 }
 return result;
}
test('B02 raw Sjson original 139 support coordinates, 135 advisory stations, 4 unresolved; actual SOLIDPLAN and UXML two-cycle exchange',()=>{
 const {parsed,receipt}=readRawSjsonFixture(),expected=expectedRows(parsed);
 assert.equal(parsed.length,13);assert.equal(expected.size,139);assert.equal([...expected.values()].filter(s=>s.host).length,135);
 const original=readStagedSjson(parsed,'Sjson.json').project.model;
 assert.equal(witness(original,expected),135);
 const native=parseProject(serializeProject(createProject({model:original,selection:{ids:[]}}),{compact:true})).project.model;
 assert.equal(witness(native,expected),135);
 let m=original;
 for(let cycle=0;cycle<2;cycle++){
  const graph=buildEngineeringExportGraph({model:m});
  for(const [key,row] of expected){const c=graph.components[key];assert.ok(c,key);assert.equal(c.attributes?.['ENGINEERING-ATTACHMENT'],undefined);assert.equal(c.attributes?.ROUTE_ID,undefined);if(row.host)assert.equal(JSON.parse(c.attributes[ADVISORY_SUPPORT_HOST]).status,'UNIQUE_GEOMETRIC_CANDIDATE');}
  m=reopen(m);assert.equal(witness(m,expected),135);assert.equal(m.routes.flatMap(r=>r.engineering||[]).filter(a=>a.type==='SUPPORT').length,0);
 }
 console.log('A42_RAW_EXCHANGE '+JSON.stringify({source:receipt,supports:139,advisory:135,unassociated:4,native:139,uxmlCycles:2}));
});
test('B02 delete host: unresolved state and coordinates retained on actual UXML reopen, never resurrected by original source graph',async()=>{
 const {parsed}=readRawSjsonFixture(),e=createRouteEngine();try{
  e.replaceProject(readStagedSjson(parsed,'Sjson.json').project,{takeFreshUxmlModelOwnership:true});
  const before=e.getState().model,c=supports(before).find(c=>c.metadata?.advisoryHostRouteId);assert.ok(c);
  const host=c.metadata.advisoryHostRouteId,segment=c.metadata.advisoryHostSegmentId,affected=supports(before).filter(s=>s.metadata?.advisoryHostRouteId===host&&s.metadata?.advisoryHostSegmentId===segment);
  const command={type:'deletePipeScope',routeId:host,segmentId:segment};
  const preview=await e.previewNetwork(command);assert.equal(e.getState().model,before);assert.ok(affected.every(c=>preview.components.some(p=>p.id===c.id&&p.metadata.advisoryHostStatus==='UNRESOLVED')));
  await e.executeNetwork(command);const edited=e.getState().model,reopened=reopen(edited);
  for(const a of affected){const c=supports(reopened).find(c=>c.id===a.id);assert.ok(c,a.id);assert.ok(gap(c.geometry.origin,a.geometry.origin)<=1e-6);assert.equal(c.metadata.advisoryHostStatus,'UNRESOLVED');assert.equal(c.metadata.advisoryHostRouteId,undefined);}
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  console.log('A42_RAW_DELETE_EXCHANGE '+JSON.stringify({affected:affected.length,sourceId:c.metadata.advisoryHostSourceId,undo:true}));
 }finally{e.dispose();}
});
test('B02 tampered exchange station is advisory-unresolved, not nearest-host or strict attachment',()=>{
 const {parsed}=readRawSjsonFixture(),model=readStagedSjson(parsed,'Sjson.json').project.model,graph=buildEngineeringExportGraph({model});
 const c=Object.values(graph.components).find(c=>c.type==='SUPPORT'&&c.attributes?.[ADVISORY_SUPPORT_HOST]);const row=JSON.parse(c.attributes[ADVISORY_SUPPORT_HOST]);
 c.attributes[ADVISORY_SUPPORT_HOST]=JSON.stringify({...row,fraction:row.fraction>.5?0:1});
 // Canonical graph publication path is exercised; no forged source association.
 const native=uxmlToCeg(cegToUxmlXml(graph),{skipCatalogueEnrichment:true});
 const h=hydrateEditableUxml(native),s=supports(h.project.model).find(s=>s.id===c.id);
 assert.ok(s);assert.equal(s.metadata.advisoryHostStatus,'UNRESOLVED');assert.equal(s.metadata.advisoryHostRouteId,undefined);assert.ok(h.warnings.some(w=>w.includes(c.id+': advisory support declaration unresolved')));
});
