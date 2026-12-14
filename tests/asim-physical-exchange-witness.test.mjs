import assert from 'node:assert/strict';
import {inspectAsimPhysicalExchange as inspect} from './asim-physical-exchange-witness.mjs';
// Explicit analytical gasket, support and two coincident route ends; no application mock.
const p=(x,y=0,z=0)=>({x,y,z});
const anchors=[{id:'G1',componentId:'G',role:'EP1',point:p(0)},{id:'G2',componentId:'G',role:'EP2',point:p(3.2)},{id:'S1',componentId:'S',role:'ORIGIN',point:p(100,0,-20)},{id:'A1',componentId:'A',role:'EP1',point:p(-100)},{id:'A2',componentId:'A',role:'EP2',point:p(0)},{id:'B1',componentId:'B',role:'EP1',point:p(0)},{id:'B2',componentId:'B',role:'EP2',point:p(100)}];
const items=[{id:'G',type:'GASKET'},{id:'S',type:'SUPPORT'},{id:'A',type:'PIPE',derived:{engineeringTopologyLinks:[{anchorIds:['A2','B1']}]}},{id:'B',type:'PIPE'}];
const rows={items,anchors,ports:[{id:'P',anchorId:'A2',componentId:'A',connectsTo:'Q',connectionConfidence:'EXPLICIT_ENGINEERING'},{id:'Q',anchorId:'B1',componentId:'B',connectsTo:'P',connectionConfidence:'EXPLICIT_ENGINEERING'}],supports:[{componentId:'S',supportAnchorId:'S1',hostCandidates:[]}],segments:[]};
const model={uxmlSource:{graph:{components:{G:{type:'GASKET'},S:{type:'SUPPORT'}}},projectionIds:[['route:a:seg:source','A'],['route:b:seg:source','B']]},routes:[{id:'a',segments:[{id:'source',from:'in',to:'out'}]},{id:'b',segments:[{id:'source',from:'in',to:'out'}]}],connections:[{id:'join',a:{routeId:'a',nodeId:'out'},b:{routeId:'b',nodeId:'in'}}]};
const live=[{id:'G',geometry:{ep1:p(0),ep2:p(3.2)}},{id:'S',geometry:{origin:p(100,0,-20)}}];
const base=inspect(rows,model,live,1);assert.deepEqual(base.errors,[]);assert.equal(base.gaskets[0].actualMm,3.2);assert.equal(base.connections[0].status,'MATCH');assert.equal(base.supports.length,1);
const falsify=(mutate,reason)=>{const bad=structuredClone(rows);mutate(bad);assert.ok(inspect(bad,model,live,1).errors.some(e=>e.reason===reason),reason);};
falsify(r=>r.anchors[1].point.x=0,'gasket thickness lost or changed');
falsify(r=>r.anchors[0].point.x=1,'gasket face coordinates differ');
falsify(r=>r.anchors[2].point.z=0,'support origin differs');
falsify(r=>r.supports[0].supportAnchorId='G1','support native anchor ownership differs');
falsify(r=>r.ports[1].connectsTo='ENDPOINT','nonreciprocal or self native port');
falsify(r=>r.items[2].derived.engineeringTopologyLinks=[],'explicit route connection lost');
falsify(r=>r.items[2].derived.engineeringTopologyLinks[0].anchorIds.push('missing'),'dangling structured topology anchor');
falsify(r=>r.anchors.push(r.anchors[0]),'duplicate native anchor identity');
falsify(r=>r.items.splice(0,1),'missing or mistyped source occurrence');
falsify(r=>r.supports[0].hostCandidates=[{confidence:'EXACT_SOURCE',componentId:'A',segmentId:'unknown',stationMm:200}],'invalid explicit support station');
const metres=structuredClone(rows);for(const a of metres.anchors)for(const k of ['x','y','z'])a.point[k]/=1000;assert.deepEqual(inspect(metres,model,live,1000).errors,[]);assert.equal(rows.anchors[1].point.x,3.2);
console.log('ASIM native physical witness: 10 negative cases and positive/unit/purity checks passed');

// An imported fitting may own terminal nodes without any pipe segment.
const portModel=structuredClone(model);portModel.routes[0]={id:'a',segments:[],engineering:[{id:'A',ports:{runOut:'out'}}]};portModel.routes[1]={id:'b',segments:[]};portModel.components=[{id:'B',metadata:{portRefs:{ep1:{routeId:'b',nodeId:'in'}}}}];
assert.equal(inspect(rows,portModel,live,1).connections[0].status,'MATCH');
const wrongRole=structuredClone(portModel);wrongRole.components[0].metadata.portRefs={ep2:{routeId:'b',nodeId:'in'}};assert.equal(inspect(rows,wrongRole,live,1).connections[0].status,'MISSING');
const missingOwner=structuredClone(portModel);missingOwner.components=[];assert.ok(inspect(rows,missingOwner,live,1).errors.some(e=>e.reason==='unresolved explicit connection endpoint'));
const ambiguous=structuredClone(rows);ambiguous.anchors.push({...ambiguous.anchors.find(a=>a.id==='B1'),id:'B1-duplicate'});assert.equal(inspect(ambiguous,portModel,live,1).connections[0].status,'UNRESOLVED_ENDPOINT');
const wrongGroup=structuredClone(rows);wrongGroup.items[2].derived.engineeringTopologyLinks=[{anchorIds:['A1','B1']}];assert.equal(inspect(wrongGroup,portModel,live,1).connections[0].status,'MISSING');
const branch=structuredClone(portModel),branchRows=structuredClone(rows);branch.components[0].metadata.portRefs={bp:{routeId:'b',nodeId:'in'}};branchRows.anchors.find(a=>a.id==='B1').role='BP';assert.equal(inspect(branchRows,branch,live,1).connections[0].status,'MATCH');
console.log('Segment-free attachment/inline/branch incidence and four negative ownership cases passed');
