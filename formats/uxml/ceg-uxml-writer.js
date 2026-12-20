import {stampSourceGeometryAuthority} from './native-source-conflicts.js';
import {restoreNativeTopology} from './native-topology-custody.js';
import {projectRouteGeometry} from './route-geometry-projection.js';
import {publishResolvedGeometry} from './resolved-geometry-publication.js';
// Pure CEG publication path; no import, catalogue or renderer dependencies.
import {indexedNativeAdapter} from './indexed-native-adapter.js';
import {compactNativeEnvelope} from './compact-native-envelope.js';
import {nativeXmlBlob,nativeXmlChunks} from './native-xml-stream.js';
import {writeNativePortLinks} from './native-port-topology.js';
import {writeNativeSupportHosts} from './native-support-hosts.js';
import {writeNativeSourceMetadata} from './native-source-metadata.js';
import {publishNativeDocumentMetadata} from './native-unit-authority.js';
import {publishNativeAxes} from './native-axes.js';
import {liveNativeProcessAttributes} from './native-process-publication.js';
import {nativeDimensions} from './native-dimension-publication.js';
import {publishNativeFittings} from './native-fitting-publication.js';
import {publishExchangeSummary,exchangeWarnings} from './native-exchange-summary.js';
export function prepareNativeUxmlAdapter(ceg,policy) {
  if (!ceg) throw new Error('cegToUxmlXml: no CEG provided');
  const adapter=publishNativeAxes(publishNativeDocumentMetadata(indexedNativeAdapter(ceg),ceg),ceg),byAnchor=new Map(adapter.anchors.map(a=>[a.id,a.componentId])),byComponent=new Map(adapter.components.map(c=>[c.id,c]));
  // Vendor adapter rebuilds internal ports but has no CEG link mapping.
  // Preserve explicit links through its structured Derived payload; anchor
  // ID arrays are rewritten by the vendor namespace importer.
  const linksByOwner=new Map();
  for(const link of ceg.topologyLinks||[]){
    const anchorIds=[...new Set(link.anchorIds||[])],owner=byAnchor.get(anchorIds.find(id=>byAnchor.has(id)));
    if(!owner)continue;
    if(!linksByOwner.has(owner))linksByOwner.set(owner,[]);
    linksByOwner.get(owner).push({...link,anchorIds});
  }
  const geometryGraph=ceg.nativeGeometryAuthority||ceg;
  const routeProjection=policy?.exportUxmlResolvedGeometry===1?projectRouteGeometry(geometryGraph,policy):null;
  for(const c of adapter.components){
    const original=ceg.components?.[c.id];
    for(const key of ['geometryBodyEdits','geometryBodyEditHistorical','geometryBodyEditOriginalAssembly','geometrySourceAmendments','geometryExchangeBeforeAmendment'])if(original?.derived?.[key])c.derived={...c.derived,[key]:original.derived[key]};
    if(original?.derived?.uxmlContradictoryNativePorts)c.derived={...c.derived,uxmlContradictoryNativePorts:original.derived.uxmlContradictoryNativePorts};
    if(original?.derived?.geometrySourceConflicts)c.derived={...c.derived,geometrySourceConflicts:original.derived.geometrySourceConflicts};
    if(original?.derived?.geometrySourceTopologyWarnings)c.derived={...c.derived,geometrySourceTopologyWarnings:original.derived.geometrySourceTopologyWarnings};
    if(original?.derived?.geometrySourceRecord)c.derived={...c.derived,geometrySourceRecord:original.derived.geometrySourceRecord};
    if(original?.derived?.geometryAssembly)c.derived={...c.derived,geometryAssembly:original.derived.geometryAssembly};
    else if(c.derived?.geometryAssembly){const {geometryAssembly,...rest}=c.derived;c.derived=rest;}
    if(policy?.exportUxmlResolvedGeometry===1){
      // Source-authored route ownership survives independent editable routes.
      // Current explicit body/assembly edits still own their material pose.
      const currentBody=original?.derived?.geometryExchange||original?.derived?.geometryAssembly||original?.derived?.geometryBodyEdits;
      const authority=currentBody?original:geometryGraph.components?.[c.id]||original;
      c.derived={...c.derived,geometryExchange:publishResolvedGeometry(authority,currentBody?ceg:geometryGraph,policy,routeProjection)};
    }
    else if(c.derived?.geometryExchange){const {geometryExchange,...rest}=c.derived;c.derived=rest;}
    // Preserve current explicit attributes independently of the vendor's normalized subset.
    if(original?.attributes||original?.derived?.engineeringAttributes){const attrs={...original.derived?.engineeringAttributes,...original.attributes};c.derived={...c.derived,engineeringAttributes:attrs};c.rawAttributes=liveNativeProcessAttributes(c.rawAttributes,attrs);}
    if(original?.derived?.engineeringGeometry){
      // The vendored adapter may carry an older imported Derived envelope.
      // The current canonical geometry, not that source snapshot, owns edits.
      c.derived={...c.derived,engineeringGeometry:original.derived.engineeringGeometry};
    }
    if(original){
      const attrs={...original.derived?.engineeringAttributes,...original.attributes},dims=nativeDimensions(c.type,original.derived?.engineeringGeometry||{},attrs,c.derived?.dimensions||{});
      if(Object.keys(dims).length)c.derived={...c.derived,dimensions:dims};
      else if(c.derived?.dimensions){const {dimensions,...liveDerived}=c.derived;c.derived=liveDerived;}
    }
    if(original?.type==='GUIDE'){
      c.derived={...c.derived,engineeringOriginalType:'GUIDE'};
      for(const key of ['guideConic','guidePlanar','guidePath','guideAnnotation','guideCoordinateUnit','guideBasisVersion'])delete c.derived[key];
      for(const key of ['guideConic','guidePlanar','guidePath','guideAnnotation','guideCoordinateUnit','guideBasisVersion'])if(original.derived?.[key]!=null)c.derived[key]=structuredClone(original.derived[key]);
      // Preserve unit/basis declarations from authored authority or retained source.
    }
    if(['DERIVED-SOLID','GENERIC-ASSEMBLY'].includes(original?.type))c.derived={...c.derived,engineeringOriginalType:original.type};
    if(c.derived?.engineeringTopologyLinks||linksByOwner.has(c.id)){
      c.derived={...c.derived};delete c.derived.engineeringTopologyLinks;
      if(linksByOwner.has(c.id))c.derived.engineeringTopologyLinks=linksByOwner.get(c.id);
    }
  }
  const generated=writeNativeSourceMetadata(writeNativeSupportHosts(writeNativePortLinks(publishNativeFittings(adapter,ceg),ceg),ceg),ceg);
  const published=restoreNativeTopology(generated,ceg.nativeTopologyCustody);
  return publishExchangeSummary({...published,components:published.components.map(c=>{const original=ceg.components?.[c.id],sourceClass=original?.derived?.engineeringSourceClassification;return compactNativeEnvelope(stampSourceGeometryAuthority(sourceClass&&original?.derived?.geometryAssembly?{...c,type:sourceClass}:c));})},{preserveSegmentLengths:published!==generated});
}


export function cegToUxmlXml(ceg){return [...nativeXmlChunks(prepareNativeUxmlAdapter(ceg))].join('');}
export function cegToUxmlBlob(ceg){return nativeXmlBlob(prepareNativeUxmlAdapter(ceg));}
// One adapter pass for both the file and its export warnings.
export function cegToUxmlXmlWithWarnings(ceg,policy){const adapter=prepareNativeUxmlAdapter(ceg,policy);return {text:[...nativeXmlChunks(adapter)].join(''),warnings:[...exchangeWarnings(adapter),...geometryWarnings(adapter,policy)]};}
export function cegToUxmlBlobWithWarnings(ceg,policy){const adapter=prepareNativeUxmlAdapter(ceg,policy);return {blob:nativeXmlBlob(adapter),warnings:[...exchangeWarnings(adapter),...geometryWarnings(adapter,policy)]};}

function geometryWarnings(adapter,policy){return adapter.components.flatMap(c=>{const warnings=(c.derived?.uxmlContradictoryNativePorts||[]).map(r=>r.message+'; original contradiction retained as evidence');for(const r of c.derived?.geometrySourceConflicts||[])warnings.push(c.id+': '+r.message);if(c.derived?.geometryExchange?.warning)warnings.push(c.id+': '+c.derived.geometryExchange.warning);if(policy?.exportUxmlResolvedGeometry!==1&&c.derived?.geometryBodyEdits)warnings.push(c.id+': physical body edits retained as edit records, but resolved geometry export is disabled');return warnings;});}
