import assert from 'node:assert/strict';
import {createEditTransfer} from '../editor/shared-edit-transfer.js';
import {constrainSourcePoint,planeFixedAxis,sourceSpanFeature,makeSourcePlane} from '../editor/shared-working-plane.js';
const engine={},model={},id='pipe',intent={operation:'reroute',waypoints:[{x:1,y:2,z:3}],plane:'XY'},b=createEditTransfer();
b.capture('viewer',{engine,model,componentId:id,intent});intent.waypoints[0].z=999;const r=b.take('threeEdit',engine,model,id);assert.equal(r.kind,'resume');assert.equal(r.intent.waypoints[0].z,3);assert.equal(b.take('viewer',engine,model,id).kind,'empty');
for(const [e,m,i] of [[{},model,id],[engine,{},id],[engine,model,'other']]){b.capture('viewer',{engine,model,componentId:id,intent});assert.equal(b.take('threeEdit',e,m,i).kind,'stale');assert.equal(b.take('viewer',engine,model,id).kind,'empty');}
const anchor={x:430665.59,y:-1165434.706,z:3036.542};for(const plane of ['XYZ','XY','XZ','YZ'])for(const step of [null,3.2,25])for(const sign of [-1,1,0]){
 const target={x:anchor.x+sign*11,y:anchor.y+sign*7,z:anchor.z+sign*4};const actual=constrainSourcePoint(anchor,target,plane,step),lock=planeFixedAxis(plane);
 for(const k of ['x','y','z']){const expected=k===lock?anchor[k]:step===null?target[k]:anchor[k]+Math.round((target[k]-anchor[k])/step)*step;assert.equal(actual[k],expected);}
}
assert.throws(()=>constrainSourcePoint(anchor,{x:NaN,y:0,z:0},'XY'));assert.throws(()=>constrainSourcePoint(anchor,anchor,'bad'));assert.throws(()=>constrainSourcePoint(anchor,anchor,'XY',0));console.log('Shared edit transfer and 36 source-plane cases passed');

const span=[{x:100,y:200,z:300},{x:120,y:260,z:340}];assert.deepEqual(sourceSpanFeature(span,'midpoint',span[0]),{x:110,y:230,z:320});assert.deepEqual(sourceSpanFeature(span,'start',span[0],'XY'),span[0]);assert.throws(()=>sourceSpanFeature(span,'end',span[0],'XY'));assert.throws(()=>sourceSpanFeature(span,'midpoint',span[0],'YZ'));assert.throws(()=>sourceSpanFeature(span,'invalid',span[0]));

const oblique=makeSourcePlane({x:0,y:1,z:1},'x'),base={x:100,y:200,z:300};const point=constrainSourcePoint(base,{x:112,y:210,z:310},oblique);assert.ok(Math.abs(point.x-112)<1e-10&&Math.abs(point.y-200)<1e-10&&Math.abs(point.z-300)<1e-10);const result=constrainSourcePoint(base,{x:106,y:204,z:296},oblique,5);assert.ok(Math.abs(result.x-105)<1e-10&&Math.abs(result.y+result.z-500)<1e-10);assert.throws(()=>makeSourcePlane({x:1,y:0,z:0},'x'));assert.throws(()=>makeSourcePlane({x:0,y:0,z:0},'y'));assert.throws(()=>sourceSpanFeature([{x:100,y:200,z:300},{x:110,y:210,z:310}],'end',base,oblique));

import {sourceModelSpanFeature} from '../editor/shared-working-plane.js';
const doc={},session={},ids=['a','b'],raw={operation:'native-transform',kind:'move',delta:{x:'0',y:'0',z:'25'}};
b.capture('threeEdit',{engine:session,model:doc,revision:3,componentId:'b',selectionIds:ids,intent:raw});assert.equal(b.take('viewer',session,doc,'b',4,ids).kind,'stale');
b.capture('threeEdit',{engine:session,model:doc,revision:3,componentId:'b',selectionIds:ids,intent:raw});assert.equal(b.take('viewer',session,doc,'b',3,['c','b']).kind,'stale');
b.capture('threeEdit',{engine:session,model:doc,revision:3,componentId:'b',selectionIds:ids,intent:raw});assert.deepEqual(b.take('viewer',session,doc,'b',3,ids).intent,raw);assert.equal(b.take('viewer',session,doc,'b',3,ids).kind,'empty');
const sourceModel={routes:[{id:'r',nodes:[{id:'a',x:100,y:200,z:300},{id:'b',x:120,y:240,z:300}],segments:[{id:'s',from:'a',to:'b'}]}]};assert.deepEqual(sourceModelSpanFeature(sourceModel,'r','s','midpoint',{x:0,y:0,z:300},'XY'),{x:110,y:220,z:300});assert.throws(()=>sourceModelSpanFeature(sourceModel,'r','missing','end',{x:0,y:0,z:300},'XY'));assert.throws(()=>sourceModelSpanFeature(sourceModel,'r','s','end',{x:0,y:0,z:301},'XY'));

const engineeringDraft={engine,model,componentId:'b',intent:{operation:'copy',copyId:'source-copy',delta:[25,0,0]}};
const selected=['a','b'],ctx={engine,model,componentId:'b',selectionIds:selected};
b.capture('viewer',engineeringDraft,ctx);selected[0]='changed';assert.equal(b.take('threeEdit',engine,model,'b',undefined,['a','b']).kind,'resume');
b.capture('viewer',engineeringDraft,{...ctx,selectionIds:['a','b']});assert.equal(b.take('threeEdit',engine,model,'b',undefined,['c','b']).kind,'stale');
b.capture('viewer',engineeringDraft,{...ctx,selectionIds:['a','c','b']});assert.equal(b.take('threeEdit',engine,model,'b',undefined,['c','a','b']).kind,'stale');
b.capture('viewer',engineeringDraft,{...ctx,selectionIds:['a','b']});assert.equal(b.take('threeEdit',engine,model,'b',undefined,['b']).kind,'stale');
b.capture('viewer',engineeringDraft,{...ctx,model:{}});assert.equal(b.take('threeEdit',engine,model,'b',undefined,selected).kind,'empty');
b.capture('viewer',engineeringDraft,{...ctx,componentId:'other'});assert.equal(b.take('threeEdit',engine,model,'other',undefined,selected).kind,'empty');
b.capture('viewer',engineeringDraft,{...ctx,engine:{}});assert.equal(b.take('threeEdit',engine,model,'b',undefined,selected).kind,'empty');
b.capture('threeEdit',{engine:session,model:doc,revision:3,componentId:'b',selectionIds:ids,intent:raw},{engine:session,model:doc,revision:4,componentId:'b',selectionIds:ids});assert.equal(b.take('viewer',session,doc,'b',4,ids).kind,'empty');
b.capture('threeEdit',{engine:session,model:doc,revision:3,componentId:'b',selectionIds:ids,intent:raw},{engine:session,model:doc,revision:3,componentId:'b',selectionIds:['c','b']});assert.equal(b.take('viewer',session,doc,'b',3,['c','b']).kind,'empty');
b.capture('viewer',engineeringDraft,ctx);b.capture('viewer',null,ctx);assert.equal(b.take('threeEdit',engine,model,'b',undefined,selected).kind,'empty');
b.capture('viewer',engineeringDraft,ctx);const resume=b.take('threeEdit',engine,model,'b',undefined,selected);assert.deepEqual(resume.intent,engineeringDraft.intent);assert.equal(b.take('viewer',engine,model,'b',undefined,selected).kind,'empty');
console.log('12 additional ordered-selection custody assertions passed');

import {captureGeometrySource} from '../editor/catalogue-source-custody.js';
let revision=1;const state=()=>({active:true,engine,model,revision,selectionIds:['b']});const source=captureGeometrySource(state),value={operation:'copy',delta:{x:1}};const draft=source.draft(value);value.delta.x=999;assert.equal(draft.intent.delta.x,1);assert.equal(draft.revision,1);revision=2;assert.equal(source.isCurrent(),false);assert.equal(source.draft(value),null);
