import {PCF_EDITABLE_PROJECT} from './pcf-attribute-contract.js';
import {PCF_BLOCK_TYPES} from '../../js/vendor/splitPcfBlocks.js';
import {buildPcfExportGraph} from '../engineering/export-graph.js';
import {writeEngineeringPcf,isShortPipe} from './engineering-pcf-writer.js';
import {graphToGenericComponents} from '../../core/geometry/geometry-view.js';
import {PROJECT_FORMAT,PROJECT_VERSION,validateProject} from '../../core/engineering/project-format.js';

const MODEL_KEYS=['routes','components','guides','connections','specifications','projectDefaults','materials','propertySchema'];
const forbidden=new Set(['__proto__','constructor','prototype']);
const VERSION=1;
const MAX_EXTENSION_CHARS=8*1024*1024;
function safeJson(value,depth=0){
 if(depth>100)throw Error('Editable PCF extension nested too deeply');
 if(value&&typeof value==='object')for(const key of Object.keys(value)){
  if(forbidden.has(key))throw Error('Reserved editable PCF key');
  safeJson(value[key],depth+1);
 }
}
function ownedModel(model){
 const complete={routes:[],components:[],guides:[],...model};
 return Object.fromEntries(MODEL_KEYS.filter(key=>complete[key]!==undefined).map(key=>[key,complete[key]]));
}
// PCF is still a physical exchange format. Native records remain authoritative;
// the optional envelope preserves editor-owned route/node identities, corner
// intent, attached fittings, and connections that cannot be inferred from PCF.
export function makeEditablePcfProject(snapshot,warnings=[]){
 const model=snapshot.model||{};
 if(!(model.routes?.length||model.components?.length||model.guides?.length))return null;
 if(model.uxmlSource){warnings.push('Editable UXML source custody is not a PCF project; save the native engineering project for original editable ownership.');return null;}
 try{
  // A zero-length source pipe is not written, so it cannot be claimed as part of the saved reference.
  const graph=snapshot.sourceGraph,omitted=new Set(Object.values(graph?.components||{}).filter(c=>isShortPipe(c,graph)).map(c=>c.id));
  const sourceIds=[...new Set([...Object.keys(graph?.components||{}),...(snapshot.sourceComponents||[]).map(c=>String(c.id))])].filter(id=>!omitted.has(id));
  const envelope={version:VERSION,model:ownedModel(model),sourceIds};
  // The written header and materials list also hold entries for authored parts. The imported ones
  // are kept apart so that deleting an authored part later removes its entries again.
  const imported=graph?.document?.pcf;if(imported)envelope.sourceDocument={headerLines:imported.headerLines||[],materials:imported.materials||[]};
  const json=JSON.stringify(envelope);
  if(json.length>MAX_EXTENSION_CHARS)throw Error('Editable PCF extension exceeds supported size');
  // Round-trip JSON validation prevents silently writing an unrestorable project.
  const decoded=JSON.parse(json);safeJson(decoded);validateProject({format:PROJECT_FORMAT,version:PROJECT_VERSION,model:decoded.model});
  return decoded;
 }catch(error){warnings.push(error.message+'; physical PCF exported without editable project ownership. Save native engineering project.');return null;}
}
const lineList=v=>Array.isArray(v)&&v.every(l=>typeof l==='string'&&!/[\r\n]/.test(l));
function sourceSubset(graph,ids,sourceDocument){
 const set=new Set(ids);
 if(ids.length!==set.size||ids.some(id=>typeof id!=='string'||!Object.hasOwn(graph?.components||{},id)))throw Error('Editable PCF source identity unresolved');
 if(!ids.length)return null;
 const components=Object.fromEntries(ids.map(id=>[id,graph.components[id]])),anchorIds=new Set(Object.values(components).flatMap(c=>c.anchorIds||[]));
 let document=graph.document;
 if(sourceDocument&&document?.pcf){
  const {headerLines,materials}=sourceDocument;if(!lineList(headerLines)||!lineList(materials))throw Error('Invalid editable PCF source document');
  document={...document,pcf:{...document.pcf,headerLines,materials}};
 }
 return {...graph,document,components,anchors:Object.fromEntries([...anchorIds].map(id=>[id,graph.anchors[id]])),topologyLinks:(graph.topologyLinks||[]).filter(l=>(l.anchorIds||[]).every(id=>anchorIds.has(id)))};
}
// Only a single matching versioned envelope before the first native component
// authorizes editing. A stale/modified/malformed file remains a reference; no
// old route can silently overwrite edited native coordinates or attributes.
export function readEditablePcfProject(text,graph,sourceName='PCF Import'){
 if(typeof text!=='string'||!text.includes(PCF_EDITABLE_PROJECT+' '))return {project:null,warnings:[]};
 const lines=String(text).replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').split('\n');
 const entries=lines.map((line,i)=>({line,i})).filter(({line})=>line.trimStart().startsWith(PCF_EDITABLE_PROJECT+' '));
 if(!entries.length)return {project:null,warnings:[]};
 try{
  const firstBlock=lines.findIndex(line=>PCF_BLOCK_TYPES.has(line.trim().split(/\s+/)[0]));
  if(entries.length!==1||firstBlock<0||entries[0].i>=firstBlock)throw Error('Invalid editable PCF extension location');
  const {line,i}=entries[0],json=line.trimStart().slice(PCF_EDITABLE_PROJECT.length+1);
  if(json.length>MAX_EXTENSION_CHARS)throw Error('Editable PCF extension exceeds supported size');
  const payload=JSON.parse(json);safeJson(payload);
  if(payload.version!==VERSION||!Array.isArray(payload.sourceIds)||!payload.model||Array.isArray(payload.model)||Object.keys(payload.model).some(key=>!MODEL_KEYS.includes(key)))throw Error('Unsupported editable PCF project');
  const model={routes:[],components:[],guides:[],...payload.model};
  const sourceGraph=sourceSubset(graph,payload.sourceIds,payload.sourceDocument),sourceComponents=sourceGraph?graphToGenericComponents(sourceGraph):[];
  const project={format:PROJECT_FORMAT,version:PROJECT_VERSION,name:sourceName,model,selection:{ids:[]}};
  const {warnings}=validateProject(project);
  // Check the physical projection before adopting ownership; byte comparison
  // intentionally rejects external changes rather than guessing reconciliation.
  const expected=writeEngineeringPcf(buildPcfExportGraph({model,sourceGraph,sourceComponents})).text;
  const native=lines.filter((_,index)=>index!==i).join('\n');
  if(expected!==native)throw Error('Editable PCF physical records do not match saved project');
  if(sourceGraph)model.reference={kind:'pcf',name:sourceName,graph:sourceGraph,components:sourceComponents};
  return {project,warnings};
 }catch(error){return {project:null,warnings:[error.message+'; native PCF remains a read-only reference.']};}
}
