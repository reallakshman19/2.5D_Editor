// An elbow that was placed without catalogue dimensions sits at its corner. It goes with the pipes, the views keep
// showing the bend, and without it the corner is open again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {engineeringEditCapabilities} from '../editor/engineering-edit-capabilities.js';
import {isShownCurve,ShownCorners} from '../core/engineering/shown-corners.js';
import {asCornerPoint,isVisualRouteCorner} from '../core/engineering/visual-route-corner.js';
import {componentTreeLabel} from '../js/ui/engineering-readable-labels.js';
import {createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
// These two belong to the page. Without one a small stand-in is enough.
globalThis.window??={addEventListener(){}};globalThis.document??={readyState:'loading',addEventListener(){}};
const {sharedGeometryActions}=await import('../js/ui/shared-engineering-edit-controller.js'),{autoBendRouteOp,deleteSelectedRouteComponentOp}=await import('../js/tabs/viewer-route-ops.js');

const P=(x,y,z=0)=>({x,y,z}),spec={size:'NPS8',odMm:219.1,wallThicknessMm:8.18};
/** A run with one corner, and an elbow placed there although the catalogue has no single match for it. */
function placed(){
 const engine=createRouteEngine({});engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R1',points:[P(0,0),P(2500,0),P(2500,2000)],spec}});
 const node=engine.getState().model.routes[0].nodes[1].id;engine.execute({type:'AUTO_BEND',payload:{routeId:'R1',nodeId:node,resolved:{}}});
 const model=()=>engine.getState().model,parts=()=>[...routeModelToComponents(model().routes),...model().components],elbow=()=>model().components.find(c=>c.type==='ELBOW');
 /** Where the views show a bend, and where the pipes meet. */
 const curve=()=>{const all=parts(),rule=new ShownCorners().load(all),shown=all.map(c=>rule.shown(c)).filter(isShownCurve);assert.equal(shown.length,1,'one bend is shown');const {cp,bendRadiusMm}=shown[0].geometry;assert.ok(bendRadiusMm>0);return [cp.x,cp.y,cp.z].map(v=>Math.round(v*1000)/1000);};
 const corner=()=>{const n=model().routes[0].nodes.find(x=>x.id===node);return [n.x,n.y,n.z].map(v=>Math.round(v*1000)/1000);};
 return {engine,node,model,parts,elbow,curve,corner};
}
test('it has no dimensions, keeps the pipes whole, and is shown as a bend',()=>{
 const {model,parts,elbow,curve}=placed();assert.equal(elbow().attributes['ENGINEERING-PLACEMENT-STATUS'],'UNRESOLVED');assert.equal(elbow().geometry.ep1??null,null);assert.deepEqual(curve(),[2500,0,0]);
 assert.deepEqual(parts().filter(c=>c.type==='PIPE').map(c=>Math.hypot(c.geometry.ep2.x-c.geometry.ep1.x,c.geometry.ep2.y-c.geometry.ep1.y)),[2500,2000]);
 // It has no place of its own to edit: pulled off its corner it would be an elbow in the air.
 const can=engineeringEditCapabilities(model(),elbow());assert.equal(can.placement,false);assert.match(can.reason,/stays at its corner\. Move the pipes instead/);
});
test('it follows its corner, whatever moves the pipes',async()=>{
 const {engine,node,model,elbow,curve,corner}=placed(),at=()=>{const o=elbow().geometry.origin,p=elbow().metadata.source.point;assert.deepEqual([p.x,p.y,p.z],[o.x,o.y,o.z]);return [o.x,o.y,o.z].map(v=>Math.round(v*1000)/1000);};
 const together=want=>{assert.deepEqual(corner(),want);assert.deepEqual(at(),want);assert.deepEqual(curve(),want);};
 engine.execute({type:'ROUTE_NODE_MOVE',payload:{routeId:'R1',nodeId:node,dx:0,dy:0,dz:400}});together([2500,0,400]);
 engine.execute({type:'ROUTE_SEGMENT_EDIT',payload:{routeId:'R1',segmentId:model().routes[0].segments[0].id,mode:'stretch',endpoint:'to',dx:300,dy:0,dz:0}});together([2800,0,400]);
 await engine.executeNetwork({type:'nodeEdit',routeId:'R1',commands:[{type:'ROUTE_NODE_MOVE',payload:{routeId:'R1',nodeId:node,dx:0,dy:200,dz:-400}}]});together([2800,200,0]);
 await engine.executeNetwork({type:'translate',routeId:'R1',delta:P(0,0,1000),dx:0,dy:0,dz:1000});together([2800,200,1000]);
 await engine.executeNetwork({type:'rotateNetwork',routeId:'R1',pivot:P(0,0,0),axis:'Z',angle:90});together([-200,2800,1000]);
 engine.undo();together([2800,200,1000]);engine.undo();together([2800,200,0]);engine.redo();together([2800,200,1000]);
});
test('without it the corner is open again, and still shown as a bend',async()=>{
 const {engine,node,model,parts,elbow,curve}=placed(),open=()=>parts().filter(isVisualRouteCorner).length;assert.equal(open(),0);assert.deepEqual(model().routes[0].convertedBendNodes,[node]);
 await engine.executeNetwork({type:'deleteInlineOwner',ownerId:elbow().id,disposition:'retain-open-ends'});
 assert.equal(elbow(),undefined);assert.equal(model().routes[0].segments.length,2,'both pipes stay');assert.equal(open(),1,'the corner is open work again');assert.deepEqual(curve(),[2500,0,0]);
 engine.undo();assert.ok(elbow());assert.equal(open(),0);assert.deepEqual(curve(),[2500,0,0]);engine.redo();assert.equal(elbow(),undefined);assert.equal(open(),1);
});
test('lists and panels call the corner what it is, with one place and no length',()=>{
 const engine=createRouteEngine({});engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R1',points:[P(0,0),P(2500,0),P(2500,2000)],spec}});
 const corner=engine.getDerivedComponents().find(c=>c.type==='ELBOW'),told=asCornerPoint(corner);
 assert.equal(told.type,'CORNER WITHOUT ELBOW');assert.equal(told.label,'The views show a bend here. The model has no elbow yet.');assert.deepEqual(told.geometry.cp,{x:2500,y:0,z:0});assert.equal(told.geometry.ep1,undefined);assert.equal(told.geometry.bendRadiusMm,undefined);
 assert.match(JSON.stringify(componentTreeLabel(corner)),/corner without elbow/i);const pipe=engine.getDerivedComponents().find(c=>c.type==='PIPE');assert.equal(asCornerPoint(pipe),pipe);
});
test('Delete on a corner leaves the pipes alone, and a corner that came from a file can be taken out of the list',()=>{
 const engine=createRouteEngine({});engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R1',points:[P(0,0),P(2500,0),P(2500,2000)],spec}});
 const press=part=>{const said=[],opened=[];assert.equal(deleteSelectedRouteComponentOp({routeEngine:engine,selectedComponent:part,selectedComponentId:part.id,setViewerStatus:t=>said.push(t)},{getSelection:()=>[part.id],openScope:(c,op)=>{opened.push(op+' '+c.id);return true;},isCurrent:()=>true}),true);return {said,opened};};
 const corner=engine.getDerivedComponents().find(c=>c.type==='ELBOW'),before=engine.getState().model;
 assert.deepEqual(press(corner),{said:['There is no elbow here yet to delete. To remove a pipe, select the pipe.'],opened:[]});assert.equal(engine.getState().model,before);assert.deepEqual(sharedGeometryActions(corner),[['Place elbow','elbow']]);
 // A UXML file brings the corner as an entry of its own, without its run. It has no place of its own to edit, and it can go.
 const {nodeId,routeId,...source}=corner.metadata.source,entry={id:'from-file',type:'ELBOW',geometry:corner.geometry,attributes:{SIZE:'NPS8','ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'},metadata:{source}};
 const model={...before,components:[entry]};assert.ok(isVisualRouteCorner(entry));assert.deepEqual(sharedGeometryActions(entry),[]);
 const can=engineeringEditCapabilities(model,entry);assert.equal(can.placement,false);assert.match(can.reason,/only the corner of two pipes\. Move the pipes instead/);
 const own=engine.getState;engine.getState=()=>({...own(),model});assert.deepEqual(press(entry),{said:[],opened:['delete from-file']});
});
test('Place elbow takes the one elbow of the catalogue that fits, and says what is missing otherwise',async()=>{
 // Rows as the fitting catalogue has them: metric size, centre to end, outside diameter.
 const row=(nps,size,subtype,angle,centerToEnd,odMm,schedule='40')=>({id:['FITTING',subtype,angle,nps,schedule].join('|'),component:'ELBOW',subtype,nominalNps:nps,size,schedule,endType:'BW',angle,centerToEnd,odMm,source:'test',dataStatus:'READY'});
 const rows=[row('8','200','LR',90,305,219.075),row('8','200','SR',90,203,219.075),row('8','200','LR',45,127,219.075),row('8','200','LR',90,305,219.075,'80'),row('2+1/2','65','LR',90,95,73.025)],catalogue=(loadFamily,found)=>createDesignerCatalogueResolver(createMasterDbStore(),{loadFamily,rows:()=>found,hasConflict:()=>false}),there=catalogue(async()=>rows,rows),away=catalogue(async()=>{throw Error('offline');},null);
 async function place(given,{defaults,source='corner',to=P(2500,2000),masterDbResolver=there}={}){
  const engine=createRouteEngine({}),said=[];engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R1',points:[P(0,0),P(2500,0),to],spec:{odMm:219.1,wallThicknessMm:8.18,...given}}});if(defaults)await engine.executeNetwork({type:'setProjectDefaults',values:defaults});
  await autoBendRouteOp({routeEngine:engine,selectedComponent:engine.getDerivedComponents().find(c=>c.type==='ELBOW'),masterDbResolver,refreshScene(){},selectComponent(){},emit(){},setViewerStatus:(text,tone)=>said.push(tone+': '+text)},{source});
  return {engine,said:said.join(),elbow:engine.getState().model.components.find(c=>c.type==='ELBOW'),pipes:engine.getDerivedComponents().filter(c=>c.type==='PIPE').map(({geometry:{ep1:a,ep2:b}})=>Math.round(Math.hypot(b.x-a.x,b.y-a.y)))};
 }
 // However the size is written, and although nobody has named a type: the views show a long radius bend, and this is it.
 for(const size of ['NPS8','NPS 8','8"','DN 200','200']){const {said,elbow,pipes}=await place({size,schedule:'40'});assert.equal(said,'ok: Placed a 90° elbow (LR, BW) for NPS 8 (DN 200), schedule 40');assert.equal(elbow.geometry.ep1.x,2195);assert.deepEqual(pipes,[2195,1695],size);}
 assert.deepEqual((await place({size:'NPS2+1/2',schedule:'40',odMm:73})).pipes,[2405,1905]);assert.match((await place({size:'NPS8',schedule:'40'},{to:P(4000,1500)})).said,/^ok: Placed a 45° elbow/);
 // The project can name another type, and the piping class of the run comes before the project.
 const sr={size:'NPS8',schedule:'40'},rules=[{component:'ELBOW',size:'NPS8',fields:{subtype:'SR'}}];
 assert.deepEqual((await place(sr,{defaults:{elbowSubtype:'SR'}})).pipes,[2297,1797]);assert.deepEqual((await place({...sr,catalogueRules:rules},{defaults:{elbowSubtype:'LR'}})).pipes,[2297,1797]);
 assert.equal((await place(sr,{defaults:{elbowEndType:'THREADED'}})).said,'active: No elbow yet: the catalogue has no single 90° elbow (LR, THREADED) for NPS 8 (DN 200), schedule 40');
 // Without a match the corner stays as it is.
 const needs=what=>`it needs a ${what}, see Advanced engineering properties of a pipe in Smart 2D Model`;
 for(const [given,reason,options] of [[{size:'NPS8'},needs('schedule')],[{schedule:'40'},needs('pipe size')],[sr,'the catalogue is not available (offline)',{masterDbResolver:away}]]){
  const {said,elbow,pipes}=await place(given,options);assert.equal(said,'active: No elbow yet: '+reason);assert.equal(elbow,undefined);assert.deepEqual(pipes,[2500,2000]);
 }
 const short=await place(sr,{to:P(2500,200)});assert.equal(short.said,'active: No elbow yet: Bend tangent exceeds adjacent pipe; original corner retained');assert.equal(short.elbow,undefined);assert.deepEqual(short.pipes,[2500,200]);
 // Auto bend still places one without dimensions, and says why it has none.
 const open=await place({size:'NPS8'},{source:'toolbar-auto-bend'});assert.equal(open.said,'active: Elbow placed without dimensions: '+needs('schedule'));assert.equal(open.elbow.attributes['ENGINEERING-PLACEMENT-STATUS'],'UNRESOLVED');assert.deepEqual(open.pipes,[2500,2000]);
 // An elbow of another size is refused as before.
 const {engine}=await place({size:'NPS8'});engine.execute({type:'AUTO_BEND',payload:{routeId:'R1',nodeId:engine.getState().model.routes[0].nodes[1].id,resolved:row('6','150','LR',90,229,168.275)}});assert.match(engine.getState().diagnostics.networkWarnings.join(),/size conflicts with adjacent pipe/);
});
test('while pipes are dragged the bend goes along, and a pipe that leaves the other one behind is straight to its end',async()=>{
 const THREE=await import('three'),{createModelGhost}=await import('../js/edit/model-ghost.js'),root=[],ghost=createModelGhost({getThree:()=>THREE,_visualProfile:'draft2d',addOverlayGroup:g=>root.push(g),removeOverlayGroup:()=>root.pop(),invalidatePresentation(){}});
 // Corner points of all lines that are shown, in model millimetres without the shift of the drag.
 const lines=()=>{const all=[];root[0].traverse(o=>{if(o.isLineSegments){const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++)all.push([p.getX(i),-p.getZ(i)].map(v=>Math.round(v*1e4)/10+0).join());}});return new Set(all);},moved=()=>root[0].children[0].matrix.elements.slice(12,15).map(v=>Math.round(v*1000)+0);
 const engine=createRouteEngine({});engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R1',points:[P(0,0),P(2500,0),P(2500,2000)],spec}});const parts=engine.getDerivedComponents(),one=parts.find(c=>c.type==='PIPE'),push={kind:'move',delta:P(0,100,0)};
 ghost.show([one],push);assert.deepEqual([...lines()],['0,0','2500,0']);
 ghost.extend(parts.filter(c=>c!==one));const all=lines();assert.ok(all.has('0,0')&&all.has('2195.2,0')&&all.has('2500,304.8')&&all.has('2500,2000')&&!all.has('2500,0'));assert.equal(all.size,2+9);assert.deepEqual(moved(),[0,0,-100],'the drag goes on from where it was');
 ghost.show(parts,{kind:'move',delta:P(300,0,0)});assert.deepEqual(moved(),[300,0,0]);ghost.clear();assert.equal(root.length,0);
});
test('a selected bend at a corner without an elbow has the colour of a selected pipe, and gets its own colour back',async()=>{
 const THREE=await import('three'),{SceneSelectionHighlighter}=await import('../js/renderer/scene-selection-highlighter.js'),group=new THREE.Group(),make=(compId,basis)=>{const m=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({color:0x808890}));m.userData={compId,'ENGINEERING-BEND-BASIS':basis};group.add(m);return m;};
 const open=make('corner','VISUAL_CORNER_ONLY'),shown=make('curve','SHOWN_CURVE'),elbow=make('elbow',undefined),look=m=>[m.material.color.getHex(),m.material.emissive.getHex()],plain=[0x808890,0],light=new SceneSelectionHighlighter();
 light.highlightEntityIds(group,['corner','curve','elbow']);assert.deepEqual([open,shown].map(look),[[0xf59e0b,0],[0xf59e0b,0]]);assert.deepEqual(look(elbow),[0x808890,0x223344],'a real elbow keeps its tint');
 light.clear();assert.deepEqual([open,shown,elbow].map(look),[plain,plain,plain]);
});
