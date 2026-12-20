/**
 * @file formats/uxml/ceg-uxml-bridge.js
 * @description CEG ↔ UXML bridge over the vendored pipe-component-data package.
 *              Gives the editor its first save/reopen round-trip:
 *                save:  CEG → fromCeg() → AdapterGraph → toUxmlXml() → .uxml file
 *                open:  .uxml text → fromUxmlXml() → toCeg() → enrich → CEG
 *
 * The round-trip is topology-preserving (per the package loss contract), not a
 * 1:1 generic-component copy. Vendored package files are read-only downstream.
 */

import {
  toCeg,
  fromUxmlXml,
} from '../../vendor/pipe-component-data/src/index.js';
import {cegToUxmlXml,cegToUxmlBlob} from './ceg-uxml-writer.js';
import {readNativeXmlStream,readNativeXmlText} from './native-xml-stream.js';
import {readNativePortLinks,advisoryPortConfidence,retainAdvisoryPortLink} from './native-port-topology.js';
import {readNativeSupportHosts} from './native-support-hosts.js';
import {readNativeSourceMetadata} from './native-source-metadata.js';
import {canonicalizeNativeUnits,retainNativeDocumentMetadata} from './native-unit-authority.js';
import {readNativeAxes,recordNativeAxes} from './native-axes.js';
import {captureNativeTopology,contradictoryNativePorts} from './native-topology-custody.js';
import {recoverNativePipeDimensions} from './source-dimension-authority.js';
import {nativePortConnectionWarnings} from './native-port-connection-warnings.js';
import {retainedGeometryConflicts} from './native-source-conflicts.js';
import {hydrateStandaloneExchange} from './imported-geometry-exchange.js';
import {nativeEditableAttributes} from './native-attribute-authority.js';
import {omitRedundantOutletAnalysisDatums} from './native-outlet-analysis-datums.js';
import {normalizeProcessAttributes} from '../../core/engineering/process-properties.js';
import {enrichCegFromCatalogue} from '../../data/catalogue/ceg-enrichment.js';
import { enrichCegWithPipeData } from '../../domains/piping/pipe-data-enrichment.js';
import { graphToGenericComponents } from '../../core/geometry/geometry-view.js';
import { derivePipingCegFromDxfDocument } from '../dxf/semantic/piping-semantic-projector.js';
import { pcfComponentsToCeg } from '../pcf/pcf-to-ceg.js';

/**
 * Serialize a CEG to UXML XML text.
 * @param {Object} ceg Canonical Edit Graph.
 * @returns {string} UXML XML (schemaVersion uxml-topology-v1).
 */
export {cegToUxmlXml,cegToUxmlBlob};

/**
 * Parse UXML XML text into a CEG plus renderer-compatible components.
 * Runs PipeData enrichment (miss → diagnostics, never fabricates dimensions).
 *
 * @param {string} text UXML XML text.
 * @param {Object} [options]
 * @param {string} [options.name]        Document name for the CEG.
 * @param {string} [options.idNamespace] Prefix applied to imported ids when
 *                                       merging into a live session.
 * @returns {{ ceg: Object, components: Array, enrichment: { enriched: number, missed: number } }}
 */
export function uxmlToCeg(text, options = {}) {
  const input=String(text||'').replace(/^\uFEFF?\s*<\?xml\b[\s\S]*?\?>\s*/i,'');
  let adapterGraph;try{adapterGraph=readNativeXmlText(input,options);}catch(e){if(!String(e.message).startsWith('Unsupported UXML'))throw e;adapterGraph=fromUxmlXml(input,{idNamespace:options.idNamespace||''});}
  return adapterToCeg(adapterGraph,options);
}
export async function uxmlBlobToCeg(blob,options={}){
  let adapter;
  try{adapter=await readNativeXmlStream(blob,options);}
  catch(e){if(!String(e.message).startsWith('Unsupported UXML'))throw e;return uxmlToCeg(await blob.text(),options);}
  return adapterToCeg(adapter,options);
}
function adapterToCeg(adapterGraph,options){
  // Original imported attributes are historical evidence, not current editable
  // route/process authority. Capture before unit normalization and enrichment.
  const sourceAttributes=new Map((adapterGraph.components||[]).map(c=>{
    const prior=c.derived?.geometrySourceRecord;
    const raw=Object.fromEntries(Object.entries(c.rawAttributes||{}).filter(([k])=>k!=='pipeAdapter'));
    return [c.id,prior?.schema==='geometry-source-record/1'&&prior.rawAttributes&&typeof prior.rawAttributes==='object'&&!Array.isArray(prior.rawAttributes)
      ?structuredClone(prior):{schema:'geometry-source-record/1',sourceOccurrenceId:c.id,rawAttributes:structuredClone(raw)}];
  }));
  const sourceClassifications=new Map(adapterGraph.components.map(c=>[c.id,c.type]));
  const portConnectionWarnings=nativePortConnectionWarnings(adapterGraph.ports);
  const sourceConflicts=new Map(adapterGraph.components.map(c=>[c.id,retainedGeometryConflicts(c)]));
  const axes=readNativeAxes(adapterGraph);
  const unitAuthority=canonicalizeNativeUnits(adapterGraph);
  const nativeTopologySource=captureNativeTopology(adapterGraph);
  const contradictory=contradictoryNativePorts(nativeTopologySource),excludedPorts=new Set(contradictory.map(r=>r.record.id));
  if(excludedPorts.size){adapterGraph.ports=adapterGraph.ports.filter(p=>!excludedPorts.has(p.id));for(const c of adapterGraph.components){const evidence=contradictory.filter(r=>r.record.componentId===c.id);if(evidence.length){c.portIds=(c.portIds||[]).filter(id=>!excludedPorts.has(id));c.derived={...c.derived,uxmlContradictoryNativePorts:evidence};}}}
  omitRedundantOutletAnalysisDatums(adapterGraph);
  const cegRaw = retainNativeDocumentMetadata(adapterGraph,toCeg(adapterGraph, { name: options.name || 'UXML Import' }),unitAuthority);
  cegRaw.nativeTopologySource=nativeTopologySource;
  cegRaw.uxmlDocument.issues.push(...contradictory.map(r=>r.message+'; retained as source evidence, not live connectivity'));
  recordNativeAxes(cegRaw,axes);
  cegRaw.topologyLinks=[];
  const seen=new Set();
  for(const c of Object.values(cegRaw.components||{})){
    if(['DERIVED-SOLID','GUIDE','GENERIC-ASSEMBLY'].includes(c.derived?.engineeringOriginalType))c.type=c.derived.engineeringOriginalType;
    if(c.type==='DERIVED-SOLID'&&options.idNamespace){
      const m=c.derived?.engineeringGeometry?.solidMesh;
      if(m){const operands=m.operands.map(id=>Object.hasOwn(cegRaw.components,id)?id:Object.hasOwn(cegRaw.components,options.idNamespace+':'+id)?options.idNamespace+':'+id:id);c.derived={...c.derived,engineeringGeometry:{...c.derived.engineeringGeometry,solidMesh:{...m,operands}}};}
    }
    // Native source anchor roles are explicit even in pre-editor-extension files.
    // In particular, a tee CP must not be replaced by a derived midpoint.
    c.derived={...c.derived,sourceAnchorRolesExplicit:true,...(sourceAttributes.has(c.id)?{geometrySourceRecord:sourceAttributes.get(c.id)}:{})};
    const portEvidence=portConnectionWarnings.filter(r=>r.record.componentId===c.id);if(portEvidence.length){c.derived={...c.derived,geometrySourceTopologyWarnings:portEvidence};cegRaw.uxmlDocument.issues.push(...portEvidence.map(r=>r.message));}
    const conflicts=sourceConflicts.get(c.id)||[];if(conflicts.length){c.derived={...c.derived,geometrySourceConflicts:conflicts};cegRaw.uxmlDocument.issues.push(...conflicts.map(r=>c.id+': '+r.message));}
    for(const w of recoverNativePipeDimensions(c,unitAuthority.sourceUnits))cegRaw.uxmlDocument.issues.push(c.id+': '+w);
    hydrateStandaloneExchange(c,cegRaw,sourceClassifications.get(c.id)??c.type);
    const attrs=c.derived?.engineeringAttributes;
    c.attributes=nativeEditableAttributes(c.attributes,c.rawAttributes,attrs);
    if(c.derived?.uxmlUnresolvedBore){delete c.attributes.BORE;delete c.attributes.BRANCH_BORE;}
    else {if(c.derived?.bore!=null)c.attributes.BORE=c.derived.bore;if(c.derived?.branchBore!=null)c.attributes.BRANCH_BORE=c.derived.branchBore;}
    if(c.type==='DERIVED-SOLID'&&c.derived?.engineeringGeometry?.solidMesh){c.attributes={...c.attributes,'BOOLEAN-OPERANDS':JSON.stringify(c.derived.engineeringGeometry.solidMesh.operands)};c.derived={...c.derived,engineeringAttributes:{...c.attributes}};}
    for(const link of Array.isArray(c.derived?.engineeringTopologyLinks)?c.derived.engineeringTopologyLinks:[]){
      if(!Array.isArray(link?.anchorIds))continue;
      const key=JSON.stringify([link.anchorIds,link.metadata]);
      if(seen.has(key))continue;seen.add(key);
      if(advisoryPortConfidence(link.metadata?.confidence)){retainAdvisoryPortLink(cegRaw,link,c.id);continue;}
      cegRaw.topologyLinks.push(link);
      if(link.anchorIds.some(id=>!Object.hasOwn(cegRaw.anchors,id)))(c.diagnostics||=[]).push('ENGINEERING_CONNECTION_UNRESOLVED');
    }
  }
  // Canonical process attributes are C/kPa/mm; source declarations remain in the document envelope.
  for(const c of Object.values(cegRaw.components||{})){const p=normalizeProcessAttributes(c.attributes,unitAuthority.sourceUnits);c.attributes=p.attributes;if(p.unresolved.length)c.derived={...c.derived,uxmlUnresolvedProcess:[...(c.derived?.uxmlUnresolvedProcess||[]),...p.unresolved]};for(const w of p.warnings)(cegRaw.uxmlDocument.issues||=[]).push(c.id+': '+w);}
  cegRaw.uxmlDocument.canonicalUnits={...cegRaw.uxmlDocument.canonicalUnits,temperature:'C',pressure:'kPa'};
  readNativePortLinks(adapterGraph,cegRaw);
  readNativeSupportHosts(adapterGraph,cegRaw);
  readNativeSourceMetadata(adapterGraph,cegRaw);
  const { ceg, enriched, missed } = options.skipCatalogueEnrichment?{ceg:cegRaw,enriched:0,missed:0}:enrichCegWithPipeData(cegRaw);
  return { ceg, components: options.deferGeometry?null:graphToGenericComponents(ceg), enrichment: { enriched, missed } };
}

/**
 * Heuristic: does this text look like a package-dialect UXML document?
 * @param {string} text
 * @returns {boolean}
 */
export async function uxmlToCegWithCatalogue(text,options,resolver){
 const config={...options,skipCatalogueEnrichment:true,deferGeometry:!!resolver};
 const raw=text instanceof Blob?await uxmlBlobToCeg(text,config):uxmlToCeg(text,config);
 if(!resolver)return raw;
 const {ceg,enriched,missed}=await enrichCegFromCatalogue(raw.ceg,resolver,{takeOwnership:true});
 return {ceg,components:graphToGenericComponents(ceg),enrichment:{enriched,missed}};
}

export function looksLikeUxml(text) {
  return /<UXML\b/i.test(String(text || ''));
}

/**
 * Export a CEG as a UXML file download (browser only).
 * Mirrors exportCegToDXF()'s download mechanics.
 *
 * @param {Object} ceg      Canonical Edit Graph.
 * @param {string} filename Download filename.
 */
export function exportCegToUXML(ceg, filename = 'scene.uxml') {
  const blob = cegToUxmlBlob(ceg);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 100);
}

export function pcfToUxmlCeg(components, name = 'PCF Import') {
  return components?.length ? pcfComponentsToCeg(components, { name }).graph : null;
}

export function prepareModelUXML({ cegGraph = null, cadDoc = null, sourceName = 'Export', sceneComponents = [] } = {}) {
  // A native document owns its current source; a prior reference graph
  // must never override the live DXF or invent piping semantics.
  if (cadDoc) {
    const proj = derivePipingCegFromDxfDocument(cadDoc);
    const generic = (proj.components || []).map((c) => ({
      id: c.componentId,
      type: c.componentType,
      attributes: { ...(c.properties || {}) },
      geometry: { ep1: c.properties?.start, ep2: c.properties?.end, origin: c.properties?.point || c.properties?.center },
    }));
    if (!generic.length) return {ok:false,kind:'warning',source:'native-dxf',alternatives:['DXF','GLB'],message:'No piping semantics recognized in native DXF. Original geometry retained; use Export DXF for editable geometry or Export GLB for visual geometry.'};
    return {ok:true,kind:'warning',source:'native-dxf',projectedCount:generic.length,graph:pcfComponentsToCeg(generic,{name:sourceName}).graph,message:'UXML contains '+generic.length+' recognized piping components; native drafting geometry is retained in DXF.'};
  }
  if (cegGraph) return {ok:true,graph:cegGraph};
  if (sceneComponents?.length) {
    return {ok:true,graph:pcfComponentsToCeg(sceneComponents,{name:'Scene Export'}).graph};
  }
  return { ok: false, message: 'Export UXML needs a CEG, PCF, or piping DXF model first' };
}

export function exportModelToUXML(options){const {graph,...receipt}=prepareModelUXML(options);if(receipt.ok)exportCegToUXML(graph,'scene.uxml');return receipt;}
