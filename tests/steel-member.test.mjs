import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildMesh,buildLabel} from '../domains/piping/geometry-builder.js';
import {steelSections,steelSection,STEEL_CATALOGUE_VERSION} from '../data/catalogue/steel-catalogue.js';
import {createSteelMemberRoute,readSteelMember,steelFrame} from '../core/engineering/steel-member.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {projectImmutableRoute} from '../editor/immutable-route-projection.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createEmptyRoute,createRouteNode,createRouteSegment} from '../editor/route-contract.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {componentTreeLabel} from '../js/ui/engineering-readable-labels.js';
const P=(x,y,z)=>({x,y,z}),near=(a,b,e=1e-3)=>assert.ok(Math.abs(a-b)<=e,a+' vs '+b);
const route=(o={})=>createSteelMemberRoute({id:'M1',section:'UB 305x165x40',start:P(0,0,0),end:P(6000,0,0),grade:'S355',...o});
const component=o=>routeModelToComponents([route(o)])[0];
// Scene X is east, Y is up and Z is south (metres); measure back in model millimetres.
function box(root){root.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(root,true);return {x:[b.min.x*1000,b.max.x*1000],y:[-b.max.z*1000,-b.min.z*1000],z:[b.min.y*1000,b.max.y*1000]};}
const span=(got,want,e)=>got.forEach((v,i)=>near(v,want[i],e));
function volume(geometry){const p=geometry.getAttribute('position'),a=new THREE.Vector3(),b=a.clone(),c=a.clone();let v=0;for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);v+=a.dot(b.cross(c))/6;}return v;}
const live=e=>e.getState().model.routes.flatMap(projectImmutableRoute); // the projection the screen uses
const add=(e,r)=>e.execute(createCommand(CommandTypes.ADD_NATIVE_PIPING,{route:r}));

test('every catalogue section draws as a closed solid, a plan outline and a line',()=>{
 for(const s of steelSections())for(const end of [P(2000,0,0),P(0,0,2000),P(1200,-900,800)]){
  const c=component({section:s.id,end}),mesh=buildMesh(c,'NavisDark',{visualProfile:'3d'}),L=Math.hypot(end.x,end.y,end.z);
  assert.ok(mesh.isMesh&&mesh.geometry.userData.physicalSolid,s.id+' closed');assert.equal(mesh.userData.compId,c.id);
  near(volume(mesh.geometry)/(s.areaMm2*1e-6*L/1000),1,.04); // positive: faces point outwards
  for(const profile of ['draft2d','lineDiagram']){const root=buildMesh(c,'NavisDark',{visualProfile:profile});let n=0;root.traverse(x=>{if(x.isLineSegments)n+=x.geometry.getAttribute('position').count/2;});assert.ok(profile==='draft2d'?n>=8:n===1,s.id+' '+profile+' '+n);}
  if(end.x===2000){const b=box(mesh);near(b.y[1]-b.y[0],s.B);near(b.z[1]-b.z[0],s.D);span(b.x,[0,2000],1e-2);}
 }
});
test('plan outline of every hollow section shows its full width, at any roll',()=>{
 for(const [id,rollDeg,width] of [['CHS 88.9x5',0,88.9],['RHS 120x60x5',0,60],['RHS 120x60x5',90,120]]){const b=box(buildMesh(component({section:id,rollDeg}),'NavisDark',{visualProfile:'draft2d'}));near(b.y[1]-b.y[0],width,.2);}
});
test('looking from start to end: x right, y up, roll clockwise',()=>{
 const f=steelFrame(P(0,0,0),P(1,0,0));assert.deepEqual([f.right.y,f.up.z],[-1,1]);
 const r=steelFrame(P(0,0,0),P(1,0,0),90);near(r.up.y,-1,1e-12);near(r.right.z,-1,1e-12);
 const column=steelFrame(P(0,0,0),P(0,0,3000));near(column.up.y,1,1e-12);near(column.right.x,-1,1e-12);
 // A plumb column that is 1 mm out over 4 m must not turn round.
 near(steelFrame(P(0,0,0),P(1,0,4000)).up.y,1,1e-6);assert.equal(steelFrame(P(1,1,1),P(1,1,1)),null);
 // Heading +X the right-hand side is -Y: an angle has its heel at bottom left, a channel its web on the left.
 const ea=box(buildMesh(component({section:'EA 100x100x10',insertionPoint:'BOTTOM-LEFT'}),'NavisDark'));span(ea.y,[-100,0]);span(ea.z,[0,100]);
 const pfc=box(buildMesh(component({section:'PFC 200x75x23',insertionPoint:'MIDDLE-LEFT'}),'NavisDark'));span(pfc.y,[-75,0]);span(pfc.z,[-100,100]);
});
test('insertion point and roll place the section on the member line',()=>{
 const {D,B}=steelSection('UB 305x165x40');
 span(box(buildMesh(component({insertionPoint:'TOP-CENTRE'}),'NavisDark')).z,[-D,0]);
 const rolled=box(buildMesh(component({insertionPoint:'TOP-CENTRE',rollDeg:90}),'NavisDark'));span(rolled.y,[0,D]);span(rolled.z,[-B/2,B/2]);
});
test('a member carries no pipe size and never forms an elbow',()=>{
 const c=component({mark:'B1'});assert.equal(c.geometry.bore,null);assert.equal(c.attributes.SIZE,undefined);
 assert.equal(componentTreeLabel(c),'STEEL-MEMBER · B1 · UB 305x165x40 · 6000 mm · (0,0,0)→(6000,0,0)');
 const plain=componentTreeLabel(component({mark:undefined}));assert.equal(plain,'STEEL-MEMBER · UB 305x165x40 · 6000 mm · (0,0,0)→(6000,0,0)'); // no mark: the section, not a repeated internal name
 globalThis.document={createElement:()=>({style:{},setAttribute(){}})};try{assert.equal(buildLabel(c).element.textContent,'B1 · UB 305x165x40');assert.equal(buildLabel(component({end:P(900,0,0)})),null);}finally{delete globalThis.document;}
 const bent=kinds=>{const r=createEmptyRoute('R',{size:'100'});r.nodes=[createRouteNode('a',0,0,0),createRouteNode('b',1000,0,0),createRouteNode('c',1000,1000,0)];r.segments=[createRouteSegment('1','a','b',kinds[0]),createRouteSegment('2','b','c',kinds[1])];return r;};
 assert.equal(routeModelToComponents([bent(['STEEL-MEMBER','STEEL-MEMBER'])]).length,2);
 assert.equal(routeModelToComponents([bent(['PIPE','PIPE'])]).filter(x=>x.type==='ELBOW').length,1);
 for(const [kinds,elbows] of [[['STEEL-MEMBER','STEEL-MEMBER'],0],[['PIPE','PIPE'],1]]){const e=createRouteEngine({});add(e,bent(kinds));assert.equal(live(e).filter(x=>x.type==='ELBOW').length,elbows);}
});
test('orientation follows the member, also after a move',()=>{
 assert.equal(component().attributes.ORIENTATION,'HORIZONTAL');assert.equal(component({end:P(0,0,3000)}).attributes.ORIENTATION,'VERTICAL');
 const e=createRouteEngine({});add(e,route({end:P(0,0,3000)}));
 e.execute(createCommand(CommandTypes.ROUTE_NODE_MOVE,{routeId:'M1',nodeId:'end',absolute:P(3000,0,0)}));assert.equal(live(e)[0].attributes.ORIENTATION,'HORIZONTAL');
});
test('the record survives save, open and undo unchanged',()=>{
 const e=createRouteEngine({}),input={mark:'C1',section:'pfc 200x75x23',rollDeg:90,insertionPoint:'bottom-left',grade:'S275JR'};
 add(e,route(input));const saved=serializeProject(createProject(e.getState(),'Steel')),opened=parseProject(saved),model=(opened.project||opened).model;
 assert.deepEqual(model.routes,e.getState().model.routes);
 const m=readSteelMember(routeModelToComponents(model.routes)[0].attributes);
 assert.deepEqual([m.section.id,m.catalogue,m.grade,m.rollDeg,m.insertionPoint,m.mark,m.problems,m.warnings],['PFC 200x75x23',STEEL_CATALOGUE_VERSION,'S275JR',90,'BOTTOM-LEFT','C1',[],[]]);
 e.undo();assert.equal(e.getState().model.routes.length,0);e.redo();assert.equal(readSteelMember(live(e)[0].attributes).rollDeg,90);
});
test('bad input is refused, and an unusable record is shown as a line with a reason',()=>{
 for(const [bad,why] of [[{section:'UB 1x1x1'},/not in the catalogue/],[{section:''},/No steel section/],[{grade:' '},/grade/],[{end:P(0,0,0)},/same point/],[{end:P(NaN,0,0)},/finite/],[{rollDeg:'90'},/number/],[{rollDeg:NaN},/number/],[{insertionPoint:'TOP'},/insertion point/],[{id:''},/ID/]])assert.throws(()=>route(bad),why);
 const r=route();r.spec.custom['STEEL-SECTION']='IPE 200';const c=routeModelToComponents([r])[0];
 assert.match(c.attributes['ENGINEERING-WARNING'],/IPE 200 is not in the catalogue; only the member line/);assert.equal(c.metadata.warnings.length,1);
 for(const visualProfile of ['3d','draft2d','lineDiagram']){const root=buildMesh(c,'NavisDark',{visualProfile});let meshes=0;root.traverse(x=>{if(x.isMesh)meshes++;});assert.equal(meshes,0);assert.match(root.userData.geometryWarning,/IPE 200/);}
 const old=route();old.spec.custom['STEEL-CATALOGUE']='SteelSections@older';const o=routeModelToComponents([old])[0];
 assert.match(o.attributes['ENGINEERING-WARNING'],/assigned from SteelSections@older/);assert.ok(buildMesh(o,'NavisDark').isMesh);
});
