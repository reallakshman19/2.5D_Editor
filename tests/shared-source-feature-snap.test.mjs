import assert from 'node:assert/strict';
import {makeSourcePlane} from '../editor/shared-working-plane.js';
import {rankSourceFeatures as rank,sourceFeatureRows as rows,eligibleSourceFeatures,sourceNdcToCss} from '../editor/shared-source-feature-snap.js';
const features=[{key:'a',ownerId:'pipe-A',sourceId:'A',role:'EP1',point:{x:10,y:20,z:30}},{key:'b',ownerId:'pipe-B',sourceId:'B',role:'EP2',point:{x:10,y:20,z:33.2}},{key:'c',ownerId:'pipe-C',sourceId:'C',role:'EP1',point:{x:13,y:24,z:30}},{key:'d',ownerId:'hidden',sourceId:'D',role:'EP1',point:{x:10,y:20,z:30}}];
const anchor={x:10,y:20,z:30},project=q=>({x:q.x*2,y:q.y*2,depth:q.z,visible:true}),cursor={x:20,y:40},visible=new Set(['pipe-A','pipe-B','pipe-C']);
for(const scale of [.5,1,2,4,8])for(const aperture of [1,5,10,20,40,80]){const pr=q=>({x:q.x*scale,y:q.y*scale,depth:q.z,visible:true});assert.deepEqual(rank(features,{x:10*scale,y:20*scale},aperture,pr,anchor,'XYZ',visible).map(r=>r.key),aperture>=5*scale?['a','b','c']:['a','b']);}
assert.deepEqual(rank(features,cursor,1,project,anchor,'XYZ',visible).map(r=>r.key),['a','b']);
assert.deepEqual(rank(features,cursor,1,project,anchor,'XY',visible).map(r=>r.key),['a']);
assert.deepEqual(rank(features,cursor,1,project,anchor,'XYZ',visible)[1].point,features[1].point);
assert.ok(!rank(features,cursor,100,project,anchor,'XYZ',visible).some(r=>r.key==='d'));
assert.equal(rank(features,cursor,100,q=>({...project(q),visible:false}),anchor,'XYZ',visible).length,0);
assert.throws(()=>rank(features,cursor,0,project,anchor,'XYZ',visible));
assert.throws(()=>rank(features,{x:NaN,y:0},10,project,anchor,'XYZ',visible));
assert.deepEqual(features[1].point,{x:10,y:20,z:33.2});
const a={key:'start',ownerId:'p',sourceId:'P',role:'EP1',point:{x:10,y:20,z:30}},b={key:'end',ownerId:'p',sourceId:'P',role:'EP2',point:{x:20,y:40,z:50}},g={key:'g',ownerId:'g',sourceId:'G',role:'EP1',point:{x:0,y:0,z:0}};
const out=rows({ports:new Map([[a.key,a],[b.key,b],[g.key,g]]),byId:new Map([['p',{id:'p',sourceId:'P',type:'PIPE',ports:[a,b]}],['g',{id:'g',sourceId:'G',type:'GASKET',ports:[g]}]])});
assert.deepEqual(out.find(r=>r.role==='MIDPOINT').point,{x:15,y:30,z:40});assert.equal(out.filter(r=>r.role==='MIDPOINT').length,1);assert.equal(rank(features,cursor,1,project,anchor,makeSourcePlane({x:0,y:1,z:1},'x'),visible).length,1);
console.log('41 source feature snap checks passed');

assert.deepEqual(eligibleSourceFeatures(features,anchor,'XY',visible).map(r=>r.key),['a','c']);
assert.deepEqual(sourceNdcToCss({x:0,y:0,z:0},800,600,10),{x:400,y:300,depth:10,visible:true});
assert.deepEqual(sourceNdcToCss({x:1,y:-1,z:1},800,600,10),{x:800,y:600,depth:10,visible:true});
assert.equal(sourceNdcToCss({x:0,y:0,z:1.01},800,600,10).visible,false);
assert.equal(sourceNdcToCss({x:0,y:0,z:0},800,600,-1,true).visible,false);
assert.equal(sourceNdcToCss({x:0,y:0,z:0},800,600,-1,false).visible,true);
assert.equal(sourceNdcToCss({x:0,y:0,z:0},0,600,10),null);
assert.equal(sourceNdcToCss({x:NaN,y:0,z:0},800,600,10),null);
console.log('8 additional projection and eligible-marker checks passed');
