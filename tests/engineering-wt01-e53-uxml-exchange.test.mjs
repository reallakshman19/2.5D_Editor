// WT-01 E-53: segment lengths, Pipelines section and the spring-stiffness warning.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {fromUxmlXml} from '../vendor/pipe-component-data/src/index.js';
import {publishPipelines,springStiffnessDiagnostics} from '../formats/uxml/native-exchange-summary.js';
import {createRouteEngine} from '../editor/route-engine.js';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));
// The fixture's three components sit on line LINE-A (layerId). Move the support to a second line.
const twoLines=()=>({...fixture,components:{...fixture.components,S1:{...fixture.components.S1,layerId:'LINE-B'}}});
const unlined=()=>({...fixture,components:Object.fromEntries(Object.entries(fixture.components).map(([id,{layerId,...c}])=>[id,c]))});

test('E-53a every two-anchor segment carries its length in mm',()=>{
 const raw=fromUxmlXml(cegToUxmlXml(fixture)),points=new Map(raw.anchors.map(a=>[a.id,a.point]));
 const axial=raw.segments.filter(s=>s.startAnchorId&&s.endAnchorId);
 assert.ok(axial.length>=2);
 for(const s of axial){const a=points.get(s.startAnchorId),b=points.get(s.endAnchorId);assert.equal(s.length,Math.round(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)*1000)/1000,s.id);assert.equal(s.lengthUnit,'MM');}
 const pipe=raw.segments.find(s=>s.type==='PIPE_AXIS');assert.ok(pipe.length>0);
 for(const s of raw.segments.filter(s=>!s.endAnchorId))assert.equal(s.length,null,'no end anchor keeps length null: '+s.id);
});

test('E-53b Pipelines lists each line reference with its components and pipe length',()=>{
 const raw=fromUxmlXml(cegToUxmlXml(twoLines()));
 assert.deepEqual(raw.pipelines.map(p=>p.pipelineRef),['LINE-A','LINE-B']);
 for(const line of raw.pipelines){
  const ids=raw.components.filter(c=>c.pipelineRef===line.pipelineRef).map(c=>c.id).sort();
  assert.deepEqual([...line.componentIds].sort(),ids);assert.equal(line.componentCount,ids.length);assert.equal(line.id,'pipeline:'+line.pipelineRef);
 }
 const a=raw.pipelines[0],pipeLength=raw.segments.filter(s=>s.type==='PIPE_AXIS').reduce((n,s)=>n+s.length,0);
 assert.ok(pipeLength>0);assert.equal(a.pipeLength,Math.round(pipeLength*1000)/1000);assert.equal(raw.pipelines[1].pipeLength,0,'a support adds no pipe length');
 assert.equal(fromUxmlXml(cegToUxmlXml(unlined())).pipelines.length,0,'no line reference, no invented line');
 const kept={components:[{id:'a',pipelineRef:'X'}],segments:[],pipelines:[{id:'source-line'}]};
 assert.equal(publishPipelines(kept),kept,'existing Pipelines items are kept');
});

test('E-53b namespaced import rewrites Pipelines component IDs with the components',()=>{
 const raw=fromUxmlXml(cegToUxmlXml(twoLines()),{idNamespace:'NS'}),ids=new Set(raw.components.map(c=>c.id));
 for(const id of raw.pipelines[0].componentIds)assert.ok(ids.has(id),id);
});

test('E-53b UXML with a filled Pipelines section still opens as an editable project',()=>{
 const {project}=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(twoLines()),{skipCatalogueEnrichment:true}));
 const e=createRouteEngine();e.replaceProject(project);assert.ok(e.getRoutes().length>=1);
});

test('E-53c a SPRING support with no rate or stiffness warns at export',async()=>{
 const e=createRouteEngine();e.replaceProject(hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true})).project);
 const before=serializeEngineeringUxml({model:e.getState().model});assert.deepEqual(before.warnings,[],'a guide is not a spring');
 await e.executeAsync({type:'SET_INLINE_SUPPORT_RESTRAINT',payload:{id:'S1',action:'add',fields:{kind:'SPRING',frame:'GLOBAL',direction:'Z'}}});
 const spring=serializeEngineeringUxml({model:e.getState().model});
 assert.equal(spring.warnings.length,1);assert.match(spring.warnings[0],/^Support \S+ is a SPRING with no spring rate or stiffness/);
 const raw=fromUxmlXml(spring.text),d=raw.diagnostics.find(x=>x.code==='SPRING_WITHOUT_STIFFNESS');
 assert.ok(d);assert.equal(d.severity,'WARNING');assert.ok(raw.components.some(c=>c.id===d.componentId));
});

test('E-53c a spring rate or stiffness clears the warning; a SPRING type with no rows still warns',async()=>{
 const e=createRouteEngine();e.replaceProject(hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true})).project);
 await e.executeAsync({type:'SET_INLINE_SUPPORT_RESTRAINT',payload:{id:'S1',action:'add',fields:{kind:'SPRING',frame:'GLOBAL',direction:'Z',springRateNPerMm:50}}});
 assert.deepEqual(serializeEngineeringUxml({model:e.getState().model}).warnings,[]);
 const rated=springStiffnessDiagnostics({components:[{id:'S',rawAttributes:{SUBTYPE:'SPRING','ENGINEERING-RESTRAINTS':JSON.stringify([{kind:'SPRING',springRateNPerMm:50,stiffness:null}])}}]});
 assert.deepEqual(rated,[],'a spring with a rate does not warn');
 const typedOnly=springStiffnessDiagnostics({components:[{id:'S',rawAttributes:{SUBTYPE:'SPRING',NAME:'S-06'}}]});
 assert.equal(typedOnly.length,1);assert.match(typedOnly[0].message,/^Support S-06 is a SPRING/);
});
