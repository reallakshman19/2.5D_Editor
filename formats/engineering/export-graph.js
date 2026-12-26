import {remapEquipmentGeometry,remapEquipmentAttributes} from './export-equipment-identity.js';
import {ADVISORY_SUPPORT_HOST,advisorySupportDeclaration} from '../uxml/advisory-support-exchange.js';
import {routeRecords} from '../../core/engineering/network-record-index.js';
import {pcfComponentsToCeg} from '../pcf/pcf-to-ceg.js';
import {deriveAssemblyBoltSets} from '../../core/engineering/assembly-bolt-sets.js';
import {routeAttachmentToComponent,routeModelToComponents} from '../../editor/route-engine-utils.js';
import {appendAuthoredTopology} from './export-topology.js';
import {reconcileEditableUxml} from '../uxml/editable-uxml-export.js';

// Preserve original graph envelopes and topology; add authored records without
// mutating the source graph or replacing it with a lossy generic projection.
export function buildEngineeringExportGraph({sourceGraph=null,sourceComponents=[],model={},mirrorEngineeringAttributes=true,boltSets=false}={}){
 if(model.uxmlSource){const {uxmlSource,...editable}=model;return reconcileEditableUxml(buildEngineeringExportGraph({model:editable,mirrorEngineeringAttributes,boltSets}),uxmlSource,editable);}
 const protectedNodes=new Map();for(const l of model.connections||[])for(const end of [l.a,l.b]){if(!end?.routeId)continue;if(!protectedNodes.has(end.routeId))protectedNodes.set(end.routeId,new Set());protectedNodes.get(end.routeId).add(end.nodeId);}
 for(const c of model.components||[])for(const end of Object.values(c.metadata?.portRefs||{})){if(!end?.routeId)continue;if(!protectedNodes.has(end.routeId))protectedNodes.set(end.routeId,new Set());protectedNodes.get(end.routeId).add(end.nodeId);}
 const authored=routeModelToComponents(model.routes||[],model.components||[],model.guides||[],null,{trimAtElbows:true,protectedNodes});
 if(boltSets)for(const route of model.routes||[])authored.push(...deriveAssemblyBoltSets(route,e=>routeAttachmentToComponent(route,e)));
 const extras=sourceComponents.filter(c=>!sourceGraph?.components?.[c.id]);
 const graph=sourceGraph?structuredClone(sourceGraph):null;
 const used=new Set(Object.keys(graph?.components||{}));
 const remap=new Map(),nativeComponents=new Map((model.components||[]).filter(c=>c.metadata?.nativeSource?.copyOnly).map(c=>[c.id,c.metadata.nativeSource])),nativeRoutes=new Map((model.routes||[]).filter(r=>r.nativeSource?.copyOnly).map(r=>[r.id,r.nativeSource]));
 const routeIndex=routeRecords(model.routes||[]);
 const entries=[...extras,...authored].map(c=>{
  let id=String(c.id),n=0;while(used.has(id))id=String(c.id)+':engineering:'+ ++n;used.add(id);remap.set(String(c.id),id);
  const attributes={...c.attributes};
  delete attributes[ADVISORY_SUPPORT_HOST];
  const advisory=advisorySupportDeclaration(c,routeIndex);if(advisory)attributes[ADVISORY_SUPPORT_HOST]=JSON.stringify(advisory);
  const source=nativeComponents.get(c.id)||nativeRoutes.get(attributes.ROUTE_ID);if(source){const {documentId,sourceRevision,cadEntityId,handle,rawType,mmPerSourceUnit,blockName}=source;attributes['ENGINEERING-NATIVE-SOURCE']=JSON.stringify({documentId,sourceRevision,cadEntityId,handle,rawType,mmPerSourceUnit,blockName,copyOnly:true});}
  if(c.type==='SUPPORT'&&Array.isArray(c.metadata?.restraints)||c.metadata?.restraints?.length)attributes['ENGINEERING-RESTRAINTS']=JSON.stringify(c.metadata.restraints);
  if(c.type==='NOZZLE'&&c.metadata?.shellJoint?.shellId)attributes['ENGINEERING-SHELL-JOINT']=JSON.stringify({shellId:c.metadata.shellJoint.shellId});
  if(c.metadata?.vesselMount)attributes['ENGINEERING-VESSEL-REFERENCE-SNAPSHOT']=JSON.stringify(c.metadata.vesselMount);
  if(c.metadata?.dimensionAssociation)attributes['ENGINEERING-DIMENSION-REFERENCE-SNAPSHOT']=JSON.stringify(
   {mode:c.metadata.dimensionAssociation.mode,plane:c.metadata.dimensionAssociation.plane,unit:c.metadata.dimensionAssociation.unit,refs:c.metadata.dimensionAssociation.refs});
  if(c.metadata?.ports)attributes['ENGINEERING-PORTS']=JSON.stringify(c.metadata.ports);
  if(c.metadata?.portRefs)attributes['ENGINEERING-PORT-REFS']=JSON.stringify(c.metadata.portRefs);
  if(c.metadata?.attachment)attributes['ENGINEERING-ATTACHMENT']=JSON.stringify(c.metadata.attachment);
  if(c.type==='SUPPORT'&&attributes['SUPPORT-KIND'])attributes.SUPPORT_KIND=attributes['SUPPORT-KIND'];
  return {...c,id,attributes};
 });
 for(const c of entries){c.geometry=remapEquipmentGeometry(c.geometry,remap);c.attributes=remapEquipmentAttributes(c.attributes,remap);}
 const added=pcfComponentsToCeg(entries,{name:graph?'Authored engineering':'Engineering export',graphOnly:true}).graph;
 // No imported envelope means these anchors and components already belong
 // exclusively to this export. Avoid a duplicate graph and renderer projection.
 if(!graph){if(mirrorEngineeringAttributes)for(const c of Object.values(added.components))c.derived={...c.derived,engineeringAttributes:{...c.attributes}};
  appendAuthoredTopology(added,model,entries.slice(extras.length));return added;}
 // Preserve the previous imported-envelope merge and collision behavior.
 // Components have distinct IDs, but imported anchor IDs may use arbitrary
 // names. Remap only colliding authored anchor IDs.
 const anchors=new Map();
 for(const [id,anchor] of Object.entries(added.anchors)){
  let key=id,n=0;while(Object.hasOwn(graph.anchors,key))key=id+':engineering:'+ ++n;
  anchors.set(id,key);graph.anchors[key]={...anchor,id:key};
 }
 for(const [id,comp] of Object.entries(added.components)){
  graph.components[id]={...comp,anchorIds:comp.anchorIds.map(a=>anchors.get(a)),derived:mirrorEngineeringAttributes?{...comp.derived,engineeringAttributes:{...comp.attributes}}:comp.derived};
 }
 appendAuthoredTopology(graph,model,entries.slice(extras.length));
 return graph;
}
// PCF carries the derived bolt sets. The exporter and the editable-project check must build the
// same graph, otherwise an untouched file would be rejected as changed.
export function buildPcfExportGraph(snapshot){return buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false,boltSets:true});}
