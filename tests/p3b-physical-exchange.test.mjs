import test from 'node:test';
import assert from 'node:assert/strict';
import {lafeaExchangeFixture} from './engineering-lafea-exchange-fixture.mjs';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {appendAuthoredTopology} from '../formats/engineering/export-topology.js';
import {reconcileEditableUxml} from '../formats/uxml/editable-uxml-export.js';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {fromUxmlXml} from '../vendor/pipe-component-data/src/index.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {buildLafeaModel} from '../formats/engineering/export-lafea.js';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {CadModifyController} from '../js/renderer/cad-modify-controller.js';
import {DxfEntity} from '../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../core/commands/cad/index.js';
import {Worker} from 'node:worker_threads';
const point=(x,y,z=0)=>({x,y,z});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
const model=components=>({components,routes:[],guides:[],connections:[]});
const shift=(c,v)=>({...c,geometry:{...c.geometry,ep1:{x:c.geometry.ep1.x+v.x,y:c.geometry.ep1.y+v.y,z:c.geometry.ep1.z+v.z},ep2:{x:c.geometry.ep2.x+v.x,y:c.geometry.ep2.y+v.y,z:c.geometry.ep2.z+v.z}}});
function jointCheck(graph,sid,nid){const g=graph.components[nid];assert.equal(JSON.parse(g.attributes['ENGINEERING-SHELL-JOINT']).shellId,sid);assert.equal(g.derived.engineeringGeometry.equipmentJoint.shellId,sid);assert.equal(g.derived.engineeringGeometry.equipmentJoint.nozzleId,nid);const sg=graph.components[sid].derived.engineeringGeometry;assert.ok([...(sg.equipmentJoints||[]),sg.equipmentJoint].some(j=>j?.nozzleId===nid&&j.shellId===sid));}
// 12 actual UXML exchanges: three world-axis orientations × four radial/inclined profiles.
// The independent native reader checks physical dimensions and coordinates, not exporter DTO equality.
for(let axis=0;axis<3;axis++)for(let i=0;i<4;i++)test(`CF1 physical exchange axis ${axis} nozzle ${i}`,()=>{
 const f=lafeaExchangeFixture(axis),source=buildEngineeringExportGraph({model:model([f.shell,f.nozzles[i]])}),original=structuredClone(source),v=point(5000,3000,7000),s=shift(f.shell,v),n=shift(f.nozzles[i],v),live=model([s,n]);
 const g=buildEngineeringExportGraph({sourceGraph:source,model:live}),sid='S:engineering:1',nid=n.id+':engineering:1';jointCheck(g,sid,nid);jointCheck(g,'S',n.id);assert.deepEqual(source,original);
 const xml=cegToUxmlXml(g),raw=fromUxmlXml(xml),rn=raw.components.find(c=>c.id===nid),rs=raw.components.find(c=>c.id===sid),anchors=new Map(raw.anchors.map(a=>[a.id,a])),at=(c,role)=>c.anchorIds.map(id=>anchors.get(id)).find(a=>a.role===role).point;
 assert.equal(raw.components.length,4);assert.equal(new Set(raw.components.map(c=>c.id)).size,4);assert.equal(JSON.parse(rn.derived.engineeringAttributes['ENGINEERING-SHELL-JOINT']).shellId,sid);
 // Three physical comparisons per exchange: shell length, actual nozzle face-axis length, bore.
 close(dist(at(rs,'EP1'),at(rs,'EP2')),dist(s.geometry.ep1,s.geometry.ep2));close(dist(at(rn,'EP1'),at(rn,'EP2')),dist(n.geometry.ep1,n.geometry.ep2));close(rn.derived.dimensions.boreMm,n.geometry.odMm-2*n.geometry.wallThicknessMm);
 for(const [r,c] of [[rn,n],[rs,s]])for(const [role,key] of [['EP1','ep1'],['EP2','ep2']])close(dist(at(r,role),c.geometry[key]),0);
 const re=hydrateEditableUxml(uxmlToCeg(xml,{skipCatalogueEnrichment:true}));assert.deepEqual(re.warnings,[]);const m=re.project.model,nn=m.components.find(c=>c.id===nid);assert.equal(nn.metadata.shellJoint.shellId,sid);assert.equal(m.components.find(c=>c.id===n.id).metadata.shellJoint.shellId,'S');const exported=buildLafeaModel({model:m,revision:0,selectedId:nid,scope:'selected'});assert.deepEqual(exported.warnings,[]);assert.deepEqual(new Set(exported.exported),new Set([sid,nid]));console.log('P3B_PHYSICAL '+JSON.stringify({axis,case:i,shell:sid,nozzle:nid,bytes:Buffer.byteLength(xml),comparisons:3,exact:true}));
});
test('CF2 reconciled editable occurrence rename keeps both shell declarations and joint peers aligned',()=>{
 const f=lafeaExchangeFixture(2),m=model([f.shell,f.nozzles[0]]),live=buildEngineeringExportGraph({model:m}),original=structuredClone(live),old=structuredClone(live);old.components['shell-source']={...old.components.S,id:'shell-source'};delete old.components.S;old.components['nozzle-source']={...old.components.N0,id:'nozzle-source'};delete old.components.N0;
 const source={graph:old,projectionIds:[['S','shell-source'],['N0','nozzle-source']]},g=reconcileEditableUxml(live,source,m);jointCheck(g,'shell-source','nozzle-source');assert.deepEqual(live,original);const r=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(g),{skipCatalogueEnrichment:true}));assert.deepEqual(r.warnings,[]);assert.equal(r.project.model.components.find(c=>c.id==='nozzle-source').metadata.shellJoint.shellId,'shell-source');
});
const topologyFixture=()=>({graph:{components:{a:{id:'a',anchorIds:['a1']},b:{id:'b',anchorIds:['b1']}},anchors:{a1:{id:'a1',role:'EP1',point:point(0,0)},b1:{id:'b1',role:'EP1',point:point(0,0)}}},model:{routes:[{id:'R',nodes:[{id:'valid',...point(0,0)}],segments:[]}],connections:[]},entries:[{id:'a',attributes:{ROUTE_ID:'R'},metadata:{ports:{ep1:'missing'}}},{id:'b',attributes:{ROUTE_ID:'R'},metadata:{ports:{ep1:'missing'}}}]});
test('CF3 stale same-node references never create connectivity',()=>{const {graph,model,entries}=topologyFixture();appendAuthoredTopology(graph,model,entries);assert.deepEqual(graph.topologyLinks,[]);assert.equal(graph.diagnostics.length,2);assert.ok(graph.components.a.diagnostics.includes('ENGINEERING_PORT_NODE_UNRESOLVED'));assert.ok(graph.components.b.diagnostics.includes('ENGINEERING_PORT_NODE_UNRESOLVED'));});
test('CF4 valid explicit shared node and stale explicit cross-route connection are distinguished',()=>{const {graph,model,entries}=topologyFixture();for(const c of entries)c.metadata.ports.ep1='valid';model.connections=[{id:'stale',a:{routeId:'R',nodeId:'valid'},b:{routeId:'R',nodeId:'missing'}}];appendAuthoredTopology(graph,model,entries);assert.deepEqual(graph.topologyLinks.map(l=>l.anchorIds),[['a1','b1']]);assert.equal(graph.diagnostics[0].code,'ENGINEERING_CONNECTION_UNRESOLVED');});
test('CF5 delete acknowledgement preserves newer selection',async()=>{const s=new CadDocumentSession({transactionWorkerFactory:()=>new Worker(new URL('./cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'document'})});s.interactiveWorkerTransactions=true;s.createBlankDocument();try{for(let i=0;i<2;i++)s.executeCommand(new AddEntityCommand(new DxfEntity({type:'LINE',geometry:{start:point(i*20,0),end:point(i*20+10,0)}})));const [a,b]=s.document.entities,c=new CadModifyController({cadSession:s});s.selectionManager.select([a.id]);const pending=c.deleteSelection();s.selectionManager.select([b.id]);await pending;assert.deepEqual(s.document.entities.map(e=>e.id),[b.id]);assert.deepEqual(s.selectionManager.getIds(),[b.id]);}finally{s.clear();}});
test('GF1 twenty real model import/export transfers retain physical owner and exact face',()=>{const f=lafeaExchangeFixture(1),e=createRouteEngine();let m=model([f.shell,...f.nozzles]);try{for(let i=0;i<20;i++){const xml=cegToUxmlXml(buildEngineeringExportGraph({model:m})),h=hydrateEditableUxml(uxmlToCeg(xml,{skipCatalogueEnrichment:true}));assert.deepEqual(h.warnings,[]);e.replaceProject(h.project);m=e.getState().model;for(const n of f.nozzles){const actual=m.components.find(c=>c.id===n.id);assert.equal(actual.metadata.shellJoint.shellId,'S');close(dist(actual.geometry.ep2,n.geometry.ep2),0);}assert.equal(m.components.length,5);}console.log('P3B_MODEL_TRANSFERS '+JSON.stringify({count:20,sourceOwners:5,nozzles:4}));}finally{e.dispose();}});
test('GF2 distinct coincident nodes remain independent and input graph untouched',()=>{const {graph,model,entries}=topologyFixture();model.routes[0].nodes.push({id:'other',...point(0,0)});entries[0].metadata.ports.ep1='valid';entries[1].metadata.ports.ep1='other';const before=structuredClone({model,entries});appendAuthoredTopology(graph,model,entries);assert.deepEqual(graph.topologyLinks,[]);assert.deepEqual({model,entries},before);});
