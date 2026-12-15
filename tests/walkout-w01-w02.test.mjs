import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClosedPlanarGuide} from '../geometry/engineering-planar-guide.js';
import {createPlanarConicGuide,conicGuidePoint} from '../geometry/engineering-conic-guide.js';
import {guideMeasurement} from '../geometry/engineering-guide-line-edit.js';
import {intersectConstructionPlane,constructionPlaneForView} from '../geometry/construction-plane.js';
import {inspectorPoint3,inspectorPointPatch} from '../js/ui/cad/inspector-point3.js';
import {engineeringEditCapabilities} from '../editor/engineering-edit-capabilities.js';
const near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-7,JSON.stringify({a,b}));
const ref=(plane,x,y,c)=>plane==='XY'?{x,y,z:c}:plane==='XZ'?{x,y:c,z:y}:{x:c,y:x,z:y};
test('W01 F2 root package and lock agree for all direct dependencies',()=>{const p=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))),l=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url))).packages[''];assert.deepEqual(p.dependencies,l.dependencies);assert.deepEqual(p.devDependencies,l.devDependencies);});
test('W02 F5 30 independent principal-plane rectangle polygon conic geometry witnesses',()=>{let n=0;for(const plane of ['XY','XZ','YZ'])for(const sign of [-1,1]){
 const p=(a,b)=>ref(plane,100+a,200+sign*b,350*sign),origin=p(0,0),a=p(40,0),b=p(0,20),c=p(40,20);
 for(const kind of ['RECTANGLE','POLYGON','CIRCLE','ARC','ELLIPSE']){
  if(kind==='RECTANGLE'){const g=createClosedPlanarGuide(kind,[origin,c],{plane});near(g.vertices[1],a);near(g.vertices[3],b);assert.ok(Math.abs(guideMeasurement({planar:g},'area').value-800)<1e-7);}
  else if(kind==='POLYGON'){const g=createClosedPlanarGuide(kind,[origin,a],{plane,sides:4});assert.equal(g.vertices.length,4);assert.ok(g.vertices.some(q=>Math.hypot(q.x-a.x,q.y-a.y,q.z-a.z)<1e-7));for(const q of g.vertices)assert.ok(Math.abs(Math.hypot(q.x-origin.x,q.y-origin.y,q.z-origin.z)-40)<1e-7);}
  else{const g=createPlanarConicGuide(kind,kind==='CIRCLE'?[origin,a]:[origin,a,b],{plane});near(g.center,origin);near(conicGuidePoint(g,0),a);if(kind==='ARC')near(conicGuidePoint(g,1),p(0,40));if(kind==='CIRCLE')assert.ok(Math.abs(guideMeasurement({conic:g},'area').value-1600*Math.PI)<1e-7);if(kind==='ELLIPSE')assert.ok(Math.abs(guideMeasurement({conic:g},'area').value-800*Math.PI)<1e-7);}
  n++;
 }
}assert.equal(n,30);});
test('W02 F5 ray intersection is camera independent, edge-on and off-plane inputs do not invent geometry',()=>{for(const plane of ['XY','XZ','YZ']){const a=ref(plane,13,24,100),b=ref(plane,13,24,-1),p=intersectConstructionPlane(a,{x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},plane,7);near(p,ref(plane,13,24,7));assert.equal(intersectConstructionPlane(a,ref(plane,1,0,0),plane,7),null);assert.throws(()=>createClosedPlanarGuide('RECTANGLE',[a,ref(plane,30,40,101)],{plane}));}assert.equal(constructionPlaneForView('front'),'YZ');assert.equal(constructionPlaneForView('right'),'XZ');});
test('W02 F3 WCS line patch changes only chosen axis without rounding, OCS center/insert roundtrip',()=>{const point={x:1.23456789,y:2.987654,z:1500};assert.deepEqual(inspectorPointPatch({type:'LINE'},'end',point,'z',1750),{z:1750});for(const type of ['CIRCLE','ARC','INSERT']){const e={type,geometry:{extrusion:{x:0,y:1,z:0}}},key=type==='INSERT'?'insertionPoint':'center',w=inspectorPoint3(e,key,point);near(w,{x:-point.x,y:point.z,z:point.y});const changed=inspectorPointPatch(e,key,w,'z',1750);near(inspectorPoint3(e,key,changed),{...w,z:1750});}});
test('W02 F9 authoritative inline versus bound fitting placement and equipment routing',()=>{const c={id:'v',type:'VALVE',geometry:{origin:{x:1,y:2,z:3}}},m={routes:[],components:[c]};assert.equal(engineeringEditCapabilities(m,c).placement,true);const bound={...c,metadata:{portRefs:{EP1:{routeId:'r',nodeId:'n'}}}};assert.equal(engineeringEditCapabilities({...m,components:[bound]},bound).placement,false);const e={id:'e',type:'EQUIPMENT-SHELL',fixed:true};assert.equal(engineeringEditCapabilities({...m,components:[e]},e).equipment,true);assert.equal(engineeringEditCapabilities(m,{id:'not-source',type:'VALVE'}).owner,null);});
