import {finiteTriple,triple} from '../../core/engineering/generic-assembly.js';
export function sourceAnchorSnapshot(component,graph){
 const ids=component.anchorIds||[];
 if(!ids.length||new Set(ids).size!==ids.length)throw Error('Unique source-owned anchors required');
 return ids.map(id=>{const a=graph.anchors[id],pointMm=triple(a?.point);if(!a||(a.componentId!=null&&a.componentId!==component.id)||!finiteTriple(pointMm))throw Error('Invalid source-owned anchor: '+id);if(Object.values(graph.components).some(c=>c.id!==component.id&&c.anchorIds?.includes(id)))throw Error('Ambiguous source anchor ownership: '+id);return {id,role:a.role,pointMm};}).sort((a,b)=>a.id.localeCompare(b.id));
}
export function verifySourceAuthority(component,graph,authority){
 if(authority?.schema!=='source-geometry-authority/1'||authority.occurrenceId!==component.id||authority.sourceType!==component.type||typeof authority.evidence!=='string'||!authority.evidence.trim())throw Error('Source geometry identity or evidence conflict');
 const snapshot=sourceAnchorSnapshot(component,graph);
 if(JSON.stringify(snapshot)!==JSON.stringify(authority.sourceAnchors))throw Error('Source geometry anchor custody changed');
 const anchor=snapshot.find(a=>a.id===authority.anchorId);
 if(!anchor)throw Error('Geometry origin does not belong to source occurrence');
 return anchor.pointMm;
}
