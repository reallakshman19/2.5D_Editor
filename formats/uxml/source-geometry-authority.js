// Explicit source-owned attachment; does not infer missing geometry from type,
// nominal bore or catalogue names. Canonical anchor custody survives exchange.
import {toCeg} from '../../vendor/pipe-component-data/src/index.js';
import {canonicalizeNativeUnits} from './native-unit-authority.js';
import {readNativeAxes} from './native-axes.js';
import {createAssemblyRecord,finiteTriple} from '../../core/engineering/generic-assembly.js';
import {publishNativeGeometryDocument} from './native-geometry-document.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {sourceAnchorSnapshot} from './source-anchor-custody.js';
export function attachSourceGeometry(document,{id,anchorId,evidence,originMm,bodies},config,publicationSettings){
 if(!id||!anchorId||typeof evidence!=='string'||!evidence.trim())throw Error('Occurrence, owned anchor and source evidence reference required');
 const original=document.components.filter(c=>c.id===id);
 if(original.length!==1)throw Error('Unique source occurrence required');
 if(original[0].derived?.geometryAssembly)throw Error('Existing authored geometry retained; use its original authoring workflow');
 const copy=structuredClone(document);readNativeAxes(copy);
 if(canonicalizeNativeUnits(copy).issues.some(x=>x.startsWith('Unknown native coordinate')))throw Error('Unknown source coordinate unit');
 if(!original[0].anchorIds?.every(a=>document.anchors.filter(x=>x.id===a&&x.componentId===id).length===1))throw Error('Native source anchor ownership conflict');
 const graph=toCeg(copy),component=graph.components[id];
 const sourceAnchors=sourceAnchorSnapshot(component,graph),anchor=sourceAnchors.find(a=>a.id===anchorId);
 if(!anchor||!finiteTriple(originMm)||originMm.some((x,i)=>x!==anchor.pointMm[i]))throw Error('Entered XYZ contradicts selected source anchor');
 const policy=normalizeRuntimeSettings({...publicationSettings,exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1});
 const existing=publishNativeGeometryDocument(document,policy).components.find(c=>c.id===id);
 if(existing?.derived?.geometryExchange?.bodies?.length)throw Error('Current source geometry already resolved; original geometry retained');
 const record=createAssemblyRecord({id,originMm,bodies,attributes:{}},config);
 const geometryAssembly={...record.geometry.geometryAssembly,authority:{schema:'source-geometry-authority/1',occurrenceId:id,sourceType:component.type,anchorId,sourceAnchors,evidence:evidence.trim()}};
 return {...document,components:document.components.map(c=>c.id===id?{...c,derived:{...c.derived,geometryAssembly}}:c)};
}
