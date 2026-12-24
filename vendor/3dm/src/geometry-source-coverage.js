// Every original occurrence gets an ordinal even when its UID is absent or
// ambiguous. Only unambiguous source/body identities can become RVM nodes.
import {nativePortConnectionWarnings} from './native-port-connection-warnings.js';
import {retainedGeometryConflicts,sourceGeometryAuthority} from './native-source-conflicts.js';
import {collectGeometry,SCHEMA,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
const uidOf=c=>String(c?.id??'');
function countBy(values,key){const counts=new Map();for(const v of values){const k=key(v);counts.set(k,(counts.get(k)||0)+1);}return counts;}
export function analyzeSourceGeometry(doc){
 const anchors=new Map();for(const a of doc.anchors||[])anchors.set(a.id,anchors.has(a.id)?null:a);
 const portIssues=new Map();for(const p of doc.ports||[])if(!p.anchorId||anchors.get(p.anchorId)?.componentId!==p.componentId){const rows=portIssues.get(p.componentId)||[];rows.push(p.id+': native port anchor is absent, ambiguous or owned by a different occurrence');portIssues.set(p.componentId,rows);}
 for(const r of nativePortConnectionWarnings(doc.ports||[])){const owner=r.record.componentId,rows=portIssues.get(owner)||[];rows.push(r.message);portIssues.set(owner,rows);}
 const original=doc.components||[],counts=countBy(original,uidOf),issues=[],safe=[],occurrences=[];
 for(const [sourceIndex,c] of original.entries()){
  const uid=uidOf(c),v=c?.derived?.geometryExchange,sourceBodyCount=Array.isArray(v?.bodies)?v.bodies.length:0;
  const sourceConflicts=retainedGeometryConflicts(c),sourceAuthority=sourceGeometryAuthority(c,sourceConflicts);
  occurrences.push({sourceIndex,uid,classification:String(c?.type??''),sourceBodyCount,sourceAuthority,sourceConflicts});
  if(!uid.trim()||counts.get(uid)!==1){issues.push({uid,sourceIndex,status:'invalid-owner',message:'Missing or ambiguous source occurrence identity; no geometry written for this occurrence'});continue;}
  for(const message of new Set([...(portIssues.get(uid)||[]),...(c.derived?.uxmlContradictoryNativePorts||[]).map(r=>r.message),...sourceConflicts.map(r=>r.message)]))issues.push({uid,sourceIndex,status:'source-warning',message});
  if(v?.schema===SCHEMA&&v.frame===FRAME&&Array.isArray(v.bodies)){
   const ids=countBy(v.bodies,b=>b?.id);const duplicates=v.bodies.filter(b=>ids.get(b?.id)>1);
   if(duplicates.length){for(const b of duplicates)issues.push({uid,sourceIndex,bodyId:b?.id,status:'invalid-body',message:'Ambiguous body identity; conflicting bodies retained in source only'});
    safe.push({...c,derived:{...c.derived,geometryExchange:{...v,bodies:v.bodies.filter(b=>ids.get(b?.id)===1)}}});continue;}
  }
  safe.push(c);
 }
 const a=collectGeometry({...doc,components:safe});return {bodies:a.bodies,issues:[...issues,...a.issues],occurrences};
}
export function summarizeSourceCoverage(occurrences,bodies,ledger){
 const excluded=countBy(ledger.filter(r=>r.status==='excluded-role'),r=>r.uid),eligible=countBy(bodies,b=>b.uid),written=countBy(ledger.filter(r=>r.status==='written'),r=>r.uid),messages=new Map(),indexed=new Map();
 for(const r of ledger){if(r.status==='written'||r.status==='excluded-role')continue;const by=r.sourceIndex==null?messages:indexed,key=r.sourceIndex??r.uid;let list=by.get(key);if(!list)by.set(key,list=[]);list.push({status:r.status,bodyId:r.bodyId,message:r.message||r.status});}
 const rows=occurrences.map(o=>{const issues=[...(indexed.get(o.sourceIndex)||[]),...(messages.get(o.uid)||[])],e=indexed.get(o.sourceIndex)?.some(x=>x.status==='invalid-owner')?0:eligible.get(o.uid)||0,w=e?written.get(o.uid)||0:0;
  const x=e?excluded.get(o.uid)||0:0;return {...o,eligibleBodies:e,writtenBodies:w,excludedBodies:x,status:!w?(e?(x===e&&!issues.length?'excluded-role':'not-written'):'unresolved'):issues.length||w+x<e?'partial':'written',issues};});
 return {sourceOccurrences:rows.length,eligibleOccurrences:rows.filter(r=>r.eligibleBodies).length,writtenOccurrences:rows.filter(r=>r.writtenBodies).length,unresolvedOccurrences:rows.filter(r=>r.status==='unresolved').length,notWrittenOccurrences:rows.filter(r=>r.status==='not-written').length,excludedOccurrences:rows.filter(r=>r.status==='excluded-role').length,partialOccurrences:rows.filter(r=>r.status==='partial').length,rows};
}
