import assert from 'node:assert/strict';
import {mountedFamilyCases} from './m02-mounted-family-fixture.mjs';
import {createProject} from '../core/engineering/project-format.js';
import {pipeCatalogueProperties} from '../core/engineering/catalogue-authoring.js';
import {reducerDownstreamResizePlan} from '../core/engineering/reducer-downstream-resize.js';
// Real archived catalogue/physical plate data, rehosted on a controlled geometry.
// These are not independent historical industrial projects.
export async function mountedWt01Cases(root=process.env.PR41_BENCHMARK){
 const families=await mountedFamilyCases(root),pipe=families.find(c=>c.family==='PIPE'),support=families.find(c=>c.family==='SUPPORT'),reducer=families.find(c=>c.family==='REDUCER');
 const supportSource=structuredClone(support.project.model.routes[0].engineering.find(x=>x.id===support.targetId));assert.ok(supportSource);
 const routeId='wt01-free-end',segmentId='wt01-run',supportId='wt01-support',a={id:'wt01-fixed',x:0,y:6000,z:4000,fixed:true},b={id:'wt01-open',x:6000,y:6000,z:4000},point={x:3000,y:6000,z:4000};
 const source={...supportSource,id:supportId,payload:{...supportSource.payload,id:supportId,routeId,segmentId,name:'WT01-SOURCE-SUPPORT',stationMm:3000,point},anchor:{segmentId,fraction:.5},lastPoint:point};
 const free=createProject({model:{routes:[{id:routeId,nodes:[a,b],segments:[{id:segmentId,kind:'PIPE',from:a.id,to:b.id,orientation:'HORIZONTAL'}],spec:pipeCatalogueProperties({},pipe.row),engineering:[source]}],components:[],connections:[],guides:[]},selection:{ids:[]}});
 const model=structuredClone(reducer.project.model),r=model.routes.find(r=>r.id===reducer.payload.routeId),f=r.engineering.find(x=>x.id===reducer.targetId),down=r.segments.find(s=>s.from===f.ports.runOut||s.to===f.ports.runOut);assert.ok(down);
 // Deliberately model the real mismatch that WT-01 must correct: the run has
 // inherited the upstream exact catalogue section after a smaller reducer.
 down.properties=pipeCatalogueProperties({},pipe.row);const plan=reducerDownstreamResizePlan(r,f.id);assert.deepEqual(plan.changeIds,[down.id]);
 return {free:{project:free,routeId,segmentId,supportId,pipeId:'route:'+routeId+':seg:'+segmentId,point,od:pipe.row.odMm},reducer:{project:createProject({model,selection:{ids:[]}}),routeId:r.id,targetId:f.id,segmentId:down.id,expectedSize:plan.size,priorRecord:pipe.row.id}};
}
