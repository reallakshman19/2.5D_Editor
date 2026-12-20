import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewEngineeringExport} from '../core/engineering/export-preflight-review.js';
const node=(id,x)=>({id,x,y:0,z:0});
test('topology findings, catalogue and geometry-only labels are read-only and qualified',async()=>{
 const m={routes:[{id:'r',nodes:[node('a',0),node('b',1000)],segments:[{id:'s',kind:'PIPE',from:'a',to:'b'}],engineering:[]}],connections:[],components:[{id:'v',type:'VALVE',attributes:{'CATALOGUE-RECORD-ID':'checked','ENGINEERING-PLACEMENT-STATUS':'GEOMETRY_ONLY'}}]};
 const before=structuredClone(m),r=await reviewEngineeringExport({model:m,format:'UXML'});
 assert.deepEqual(m,before);assert.equal(r.counts['Open ends (may be intentional)'],2);
 assert.equal(r.counts['No catalogue record assigned'],1);
 assert.equal(r.counts['Geometry-only record; check fit and authority'],1);
 assert.match(r.caveat,/does not establish solver readiness/);
});
test('native CAD review never interprets plain drawing entities as an engineering network',async()=>{
 const r=await reviewEngineeringExport({format:'UXML',native:true});
 assert.equal(r.source,'Native CAD');assert.deepEqual(r.counts,{});assert.match(r.caveat,/Use Export DXF/);
});

test('source-bound visual corners are listed separately from physical and unmapped elbows',async()=>{
 const ids=['visual','physical','unmapped','not-imported'],components=ids.map(id=>({id,type:'ELBOW',metadata:{uxmlImported:id!=='not-imported'}}));
 const visual={type:'ELBOW',derived:{engineeringGeometryStatus:'VISUAL_CORNER_ONLY'}};
 const uxmlSource={projectionIds:[['visual','v'],['physical','p'],['not-imported','v']],graph:{components:{v:visual,p:{type:'ELBOW',derived:{dimensions:{bendRadiusMm:150,arcLengthMm:235.62}}},unmapped:visual}}};
 const out=await reviewEngineeringExport({model:{components,uxmlSource},format:'UXML'});
 const label='Source visual-only corners; not verified physical elbows';
 assert.equal(out.counts[label],1);
 assert.deepEqual(out.findings.filter(f=>f.text===label).map(f=>f.id),['visual']);
});
test('payload geometry-only authority survives absent top-level attachment status',async()=>{
 const route={id:'r',nodes:[],segments:[],engineering:[{id:'s',type:'SUPPORT',payload:{geometryStatus:'LAYOUT_ONLY'}}]};
 const result=await reviewEngineeringExport({model:{routes:[route]},format:'PCF'});
 assert.equal(result.counts['Geometry-only record; check fit and authority'],1);
});
