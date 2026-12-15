// Run with exact owner source only; this measures Three.js CPU geometry preparation,
// NOT browser raster text, WebGL submission, FPS or actual GPU draw calls.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {partitionNativePublication} from '../js/renderer/native-cad-scene-publication.js';
import {CadNativeLinePages,fitsCadPage} from '../js/renderer/cad-native-line-pages.js';
import {CadPlanarMeshPages} from '../js/renderer/cad-planar-mesh-pages.js';
import {buildCadScene} from '../js/renderer/cad-scene-builder.js';
import {drainCadSteps} from '../core/cad-work-slices.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
const path=process.argv[2];if(!path)throw Error('Provide original PEFS DXF');
const source=fs.readFileSync(path),sourceHash=createHash('sha256').update(source).digest('hex');
assert.equal(sourceHash,'2cd6224c7c988f40d05975847f02a8560e9d6c3ecbcca89088b20c3bfa0916b7');
const capacity=normalizeRuntimeSettings().nativeCadPageCapacity,s=new CadDocumentSession(),t=performance.now();
await s.loadDxfAsync(source,'PEFS_improved(1).dxf');const nativeMs=performance.now()-t;
let at=performance.now();const parts=partitionNativePublication(s.renderModel),partitionMs=performance.now()-at;
at=performance.now();const lines=new CadNativeLinePages(parts.lines,'NavisDark',capacity),lineMs=performance.now()-at;
at=performance.now();const root=buildCadScene({...s.renderModel,primitives:parts.other},THREE,{theme:'NavisDark'}),sceneMs=performance.now()-at;
const drawables=root=>{let n=0,vertices=0;root.traverse(x=>{if(x.isMesh||x.isLine||x.isPoints){n++;vertices+=x.geometry?.attributes.position?.count||0;}});return {count:n,vertices};};
const before=drawables(root);at=performance.now();const pages=new CadPlanarMeshPages(),dispose=root=>root.traverse(n=>{n.geometry?.dispose();if(n.material?.map&&!n.material.map.userData?.sharedAtlas)n.material.map.dispose();n.material?.dispose();});
drainCadSteps(pages.packSteps(root,capacity,dispose));const packingMs=performance.now()-at,after=drawables(root);
const owners=new Set([...lines.bySource.keys(),...pages.bySource.keys()]);root.traverse(x=>{if(x.userData.sourceEntityId)owners.add(x.userData.sourceEntityId)});
assert.equal(s.document.entities.length,33037);assert.equal(owners.size,33037);
assert.ok([...lines.entries.values()].every(e=>fitsCadPage(e.prim,e.page.origin)),'Every batched primitive satisfies the unchanged precision policy');
const result={mode:'Actual source and production Three geometry CPU preparation only; no DOM, raster text, WebGL submission or browser FPS',sourceHash,checkout:fs.existsSync('PEFS_REPLAY_HEAD.txt')?fs.readFileSync('PEFS_REPLAY_HEAD.txt','utf8').trim():process.env.GITHUB_SHA??null,entities:s.document.entities.length,owners:owners.size,nativeMs,partitionMs,lineMs,sceneMs,packingMs,lineBufferBytes:[...lines.pages].reduce((n,p)=>n+p.mesh.geometry.attributes.position.array.byteLength+p.mesh.geometry.attributes.color.array.byteLength,0),lineBufferActiveBytes:[...lines.pages].reduce((n,p)=>n+p.items.length*p.vertices*24,0),lineBufferFullReservationBytes:[...lines.pages].reduce((n,p)=>n+p.capacity*p.vertices*24,0),arrayBuffers:process.memoryUsage().arrayBuffers,linePages:lines.pages.size,lineEntities:lines.bySource.size,hatchOutlineEntities:[...lines.entries.values()].filter(e=>e.comp.type==='hatch').length,unbatchedBeforeMeshPacking:before,unbatchedAfterMeshPacking:after,planar:pages.stats,drawableCount:lines.pages.size+pages.stats.pages+after.count,heap:process.memoryUsage().heapUsed};
console.log(JSON.stringify(result,null,2));lines.clear();pages.clear(dispose);dispose(root);
