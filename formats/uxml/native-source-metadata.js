// Preserve native source provenance without restoring obsolete live geometry.
import {rowProblem} from '../../vendor/uxml-axes/uxml-axes.mjs';

const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const fields=['sourceField','confidence','fallbackLevel','derivationMethod','sourceRef','diagnostics'];
const samePoint=(a,b)=>a&&b&&['x','y','z'].every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&Math.abs(a[k]-b[k])<=1e-9);
const key='ENGINEERING-RESTRAINTS';
function legacyRows(attributes){
 const value=attributes[key];
 try{const rows=typeof value==='string'?JSON.parse(value):value;return Array.isArray(rows)?rows:null;}catch{return null;}
}
function nativeRows(row){
 if(!object(row)||typeof row.kind!=='string')return null;
 const {additionalRestraints,...primary}=row;
 return [primary,...(Array.isArray(additionalRestraints)?additionalRestraints:[])];
}
function report(graph,c,message){
 (graph.uxmlDocument?.issues||[]).push(c.id+': '+message);
}
export function readNativeSourceMetadata(adapter,graph){
 for(const a of adapter.anchors||[]){const target=graph.anchors[a.id];if(!target)continue;target.uxmlSource={point:a.point??null,...Object.fromEntries(fields.filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]))};}
 for(const s of adapter.supports||[]){const c=graph.components[s.componentId];if(c?.type!=='SUPPORT')continue;
  const a=c.attributes||={};if(!a['SUPPORT-KIND']&&!a.SUPPORT_KIND&&!a.SUBTYPE&&typeof s.supportKind==='string'&&s.supportKind&&s.supportKind!=='SUPPORT')a.SUPPORT_KIND=s.supportKind;
  const restraint=s.restraint,legacy=legacyRows(a);
  const populated=object(restraint)&&Object.keys(restraint).length>0;
  if(populated)c.derived={...c.derived,uxmlNativeRestraint:structuredClone(restraint)};
  const rows=nativeRows(restraint)??(adapter.header?.axes&&!populated&&legacy?[]:null);
  if(rows){
   const json=JSON.stringify(rows);
   if(legacy&&JSON.stringify(legacy)!==json)report(graph,c,'native UXML restraint rows supersede the older editor copy');
   a[key]=json;
   if(c.derived?.engineeringAttributes)c.derived={...c.derived,engineeringAttributes:{...c.derived.engineeringAttributes,[key]:json}};
  }else if(populated)report(graph,c,'native restraint not understood; retained as source data');
  for(const [i,row] of (rows??legacy??[]).entries()){
   const problem=rowProblem(row);
   if(problem)report(graph,c,'restraint '+(i+1)+' not understood: '+problem);
   else if(row.frame==='PIPE'&&!c.derived?.uxmlNativeHost&&!a['ENGINEERING-ATTACHMENT'])report(graph,c,'restraint '+(i+1)+' has no confirmed host pipe');
  }
 }
 return graph;
}
export function writeNativeSourceMetadata(adapter,graph){
 for(const a of adapter.anchors||[]){const prior=graph.anchors[a.id]?.uxmlSource;if(!prior)continue;
  for(const k of fields)if(Object.hasOwn(prior,k))a[k]=structuredClone(prior[k]);
  if(!samePoint(prior.point,a.point)){a.confidence='EXPLICIT_ENGINEERING';a.derivationMethod='EDITED_CEG_ANCHOR';}
 }
 for(const s of adapter.supports||[]){const c=graph.components[s.componentId],a=c?.attributes||{},prior=c?.derived?.uxmlNativeRestraint;
  // Do not reintroduce source restraints after deletion or overwrite edited rows.
  const rows=legacyRows(a);
  if(Array.isArray(rows)){
   const priorRows=nativeRows(prior);
   if(priorRows&&JSON.stringify(priorRows)===JSON.stringify(rows))s.restraint=structuredClone(prior);
   else if(rows.length===1&&object(rows[0]))s.restraint=structuredClone(rows[0]);
   // Multiple rows stay authoritative in engineeringAttributes. Publish the
   // first authored row as the native restraint so single-row readers keep the
   // primary action, and the rest as additionalRestraints so none is lost.
   else if(rows.length>1&&object(rows[0]))s.restraint={...structuredClone(rows[0]),additionalRestraints:structuredClone(rows.slice(1))};
  }else if(object(prior)&&!nativeRows(prior))s.restraint=structuredClone(prior);
 }
 return adapter;
}
