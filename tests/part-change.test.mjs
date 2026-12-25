// Safe changes for piping: every part follows, or the list says what does not. The lengths of L-101 are worked out by
// hand in tests/designer/expected.mjs, apart from the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newEngine,sketchL101,finishL101,routeOf,drawLine,addValveSet,pipeAt,addTee,joinLines,at,dist} from './designer/models.mjs';
import {loadCatalogue} from './designer/catalogue.mjs';
import {EXPECTED,totalPipe} from './designer/expected.mjs';
import {planPartChange} from '../core/engineering/part-change-plan.js';
import {partsAgree} from '../core/engineering/parts-agree.js';
import {createCommand,CommandTypes as T} from '../editor/command-types.js';
const near=(a,b,t=.11,msg)=>assert.ok(Math.abs(a-b)<=t,(msg||'')+' expected '+b+', got '+a),dn=v=>String(v).replace(/^DN\s*/,'');
const model=e=>e.getState().model,run=(e,type,p)=>e.executeAsync(createCommand(type,p,{source:'test'}));
const plan=async(e,request,options)=>planPartChange(model(e),request,(await loadCatalogue()).resolver,options);
async function change(e,request,options){const p=await plan(e,request,options);assert.equal(p.blocked,false,JSON.stringify(p.rows.filter(r=>r.status!=='OK').map(r=>[r.what,r.change])));const before=model(e);await e.executeNetwork(p.command);assert.notEqual(model(e),before,'nothing changed: '+e.getState().diagnostics.networkWarnings);return p;}
const line=async()=>{const e=newEngine();await sketchL101(e);await finishL101(e);return e;};
const pipe=(e,id='L-101',i=2)=>({routeId:id,id:routeOf(e,id).segments[i].id});
const eng=(e,id,route='L-101')=>routeOf(e,route).engineering.find(x=>x.id===id),find=(p,what)=>p.rows.find(r=>r.what.startsWith(what));
const node=(e,route,id)=>routeOf(e,route).nodes.find(n=>n.id===id),span=(e,route,x)=>dist(node(e,route,x.ports.runIn),node(e,route,x.ports.runOut));
/** Every joint of the lines: same size and outside diameter on both sides, and no gap. */
function assertJoints(e){
 for(const l of model(e).connections||[])near(dist(node(e,l.a.routeId,l.a.nodeId),node(e,l.b.routeId,l.b.nodeId)),0,1e-6,'gap at a line joint');
 for(const r of e.getRoutes())for(const s of r.segments)for(const n of [s.from,s.to])for(const x of r.engineering||[]){
  const role=Object.entries(x.ports||{}).find(([,v])=>v===n)?.[0];if(!role)continue;
  const own=role==='branch'||x.type==='REDUCER'&&role==='runOut'||x.type==='OLET'?x.payload.branchSize:x.payload.size;if(own)assert.equal(dn(own),dn(s.properties?.size||r.spec.size),(x.id+' '+role));
 }
}
async function assertUndo(e,start){let n=0;while(JSON.stringify(model(e))!==start&&n<20){await e.undoAsync();n++;}assert.equal(JSON.stringify(model(e)),start,'undo gives the start');return n;}

test('J3: DN 150 to DN 200, the whole line follows in one undo step',async()=>{
 const e=await line();near(totalPipe(routeOf(e,'L-101')),EXPECTED.L101.finished);
 const start=JSON.stringify(model(e)),corners=routeOf(e,'L-101').engineering.filter(x=>x.type==='ELBOW').map(x=>node(e,'L-101',x.ports.center)),valves=['HV-07','HV-08'].map(id=>eng(e,id+':VALVE').lastPoint);
 const p=await change(e,{parts:[pipe(e)],scope:'LINE',to:{size:'200'}}),r=routeOf(e,'L-101');
 near(totalPipe(r),EXPECTED.L101.dn200);near(p.totals.after.shortest,EXPECTED.L101.dn200Shortest);
 assert.deepEqual(p.rows.map(x=>[x.status,x.what,x.count,x.change]),[
  ['OK','Pipe',10,'DN 150 S40 → DN 200 S40'],['OK','Elbow 90°, 45°',6,'229, 95 → 305, 127 mm'],['OK','Gate valve set',2,'447.6 → 498.6 mm long'],['OK','Tee to L-118',1,'150x100 → 200x100'],['ADD','Reducer at L-100',1,'200x150, 152 mm'],['ASK','Support shoe',5,'made for DN 150']]);
 assert.equal(find(p,'Tee').effect,'L-118: 26 mm less');
 assert.deepEqual(r.engineering.filter(x=>x.type==='ELBOW').map(x=>node(e,'L-101',x.ports.center)),corners,'corners stay');
 ['HV-07','HV-08'].forEach((id,i)=>near(dist(eng(e,id+':VALVE').lastPoint,valves[i]),0,1e-6,'valve centre'));
 for(const s of r.segments)assert.equal(s.properties.size,'200');assert.equal(r.spec.size,'200');
 for(const x of r.engineering)if(x.type==='SUPPORT')assert.equal(x.payload.madeForSize,'150');else if(x.type!=='REDUCER')assert.equal(dn(x.payload.size),'200',x.id);
 const old=JSON.parse(start).routes.find(x=>x.id==='L-101').engineering;for(const x of r.engineering.filter(x=>x.type==='SUPPORT'))near(dist(x.lastPoint,old.find(o=>o.id===x.id).lastPoint),0,1e-6,'support stays');
 for(const x of r.engineering.filter(x=>x.anchor?.segmentId)){const s=r.segments.find(s=>s.id===x.anchor.segmentId),a=node(e,'L-101',s.from),b=node(e,'L-101',s.to),f=x.anchor.fraction;near(dist({x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f},x.lastPoint),0,1e-6,'station of a support');}
 assert.equal(JSON.stringify(routeOf(e,'TP-1')),JSON.stringify(JSON.parse(start).routes.find(x=>x.id==='TP-1')),'the existing pipe is not touched');
 assertJoints(e);assert.equal(await assertUndo(e,start),1);
});
test('J4: CL150 to CL300 changes the flanges, gaskets and valves, centres stay',async()=>{
 const e=await line();await change(e,{parts:[pipe(e)],scope:'LINE',to:{size:'200'}});
 const flange=span(e,'L-101',eng(e,'HV-07:INLET_FLANGE')),valve=span(e,'L-101',eng(e,'HV-07:VALVE')),centre=eng(e,'HV-07:VALVE').lastPoint;near(flange,100);near(valve,292);
 await change(e,{parts:[pipe(e)],scope:'LINE',to:{rating:'300'}});
 near(span(e,'L-101',eng(e,'HV-07:INLET_FLANGE')),110);near(span(e,'L-101',eng(e,'HV-07:VALVE')),419);near(dist(eng(e,'HV-07:VALVE').lastPoint,centre),0,1e-6);
 assert.equal(eng(e,'HV-08:OUTLET_GASKET').payload.rating,'300');assert.equal(routeOf(e,'L-101').spec.rating,'300');assertJoints(e);
});
test('J4 by class: the class gives rating, schedule and types, and what does not follow is listed',async()=>{
 const e=await line();
 const rules=(rating,schedule)=>['150','100'].flatMap(size=>[{component:'PIPE',size,fields:{schedule}},{component:'ELBOW',size,fields:{schedule,subtype:'LR'}},{component:'TEE',size,fields:{schedule}},{component:'VALVE',size,fields:{rating,facing:'RF'}},{component:'FLANGE',size,fields:{rating,facing:'RF',subtype:'WN'}},{component:'GASKET',size,fields:{rating,facing:'RF'}}]);
 await e.executeNetwork({type:'saveSpecification',specId:'CS300',values:{rating:'300',catalogueRules:rules('300','80')}});
 const p=await change(e,{parts:[pipe(e)],scope:'LINE',to:{specId:'CS300'}}),r=routeOf(e,'L-101');
 assert.equal(r.specTemplateId,'CS300');assert.equal(r.spec.rating,'300');assert.equal(find(p,'Pipe').change,'DN 150 S40 → DN 150 S80');
 for(const s of r.segments){assert.equal(s.properties.schedule,'80');assert.equal(s.properties.catalogueClassManaged,true);}
 assert.equal(eng(e,'HV-07:VALVE').payload.rating,'300');assert.equal(eng(e,'TEE-1').payload.schedule,'80');assert.ok(r.engineering.filter(x=>x.type==='ELBOW').every(x=>x.payload.schedule==='80'));assertJoints(e);
});
test('J5: gate to ball valve, 82.5 mm less pipe on each side',async()=>{
 const e=await line();await change(e,{parts:[pipe(e)],scope:'LINE',to:{size:'200'}});
 const x=eng(e,'HV-07:VALVE'),before=totalPipe(routeOf(e,'L-101')),centre=x.lastPoint,start=JSON.stringify(model(e));
 const p=await change(e,{parts:[{routeId:'L-101',id:x.id}],to:{subtype:'BALL'}});assert.equal(p.rows.length,1);assert.equal(p.rows[0].what,'Gate valve set → ball valve');assert.equal(p.rows[0].detail,'valve 292 → 457 mm');
 near(span(e,'L-101',eng(e,'HV-07:VALVE')),457);near(totalPipe(routeOf(e,'L-101')),before-165);near(dist(eng(e,'HV-07:VALVE').lastPoint,centre),0,1e-6);assert.equal(eng(e,'HV-08:VALVE').payload.subtype,'GATE');assertJoints(e);await assertUndo(e,start);
});
test('Smaller and back again: the reducer is added, then removed, and the lengths are the first ones',async()=>{
 const e=await line();await change(e,{parts:[pipe(e)],scope:'LINE',to:{size:'100'}});assert.equal(eng(e,'TEE-1').payload.subtype,'EQUAL');assertJoints(e);assert.equal(routeOf(e,'L-101').engineering.filter(x=>x.type==='REDUCER').length,1);
 const p=await change(e,{parts:[pipe(e)],scope:'LINE',to:{size:'150'}});assert.ok(find(p,'Reducer').change.startsWith('removed'));assert.equal(routeOf(e,'L-101').engineering.filter(x=>x.type==='REDUCER').length,0);near(totalPipe(routeOf(e,'L-101')),EXPECTED.L101.finished);assertJoints(e);
});
test('One picked pipe or elbow gets reducers on both sides; the rest stays',async()=>{
 for(const pick of [e=>pipe(e),e=>({routeId:'L-101',id:routeOf(e,'L-101').engineering.find(x=>x.type==='ELBOW').id})]){
  const e=await line(),p=await change(e,{parts:[pick(e)],to:{size:'200'}});assert.equal(find(p,'Reducer').count,2);assert.equal(find(p,'Reducer').status,'ADD');assertJoints(e);assert.equal(routeOf(e,'L-101').spec.size,'150');}
});
test('A reducer takes the change up when it is next to the pipe, also when its large end changes side',async()=>{
 const e=newEngine();await drawLine(e,{id:'R',points:[at(0,0,0),at(3000,0,0)],spec:{size:'150',schedule:'40',pipelineRef:'L-7'}});
 await change(e,{parts:[pipe(e,'R',0)],to:{size:'150',schedule:'80'}});await change(e,{parts:[pipe(e,'R',0)],to:{schedule:'40'}});
 const {row}=await loadCatalogue();await drawLine(e,{id:'S',points:[at(3000,0,0),at(6000,0,0)],spec:{size:'100',schedule:'40',pipelineRef:'L-7'}});await joinLines(e,{routeId:'R',nodeId:routeOf(e,'R').nodes.at(-1).id},{routeId:'S',nodeId:routeOf(e,'S').nodes[0].id});void row;
 await change(e,{parts:[pipe(e,'R',0)],to:{size:'200'}});const red=routeOf(e,'R').engineering[0];assert.equal(red.payload.size+'x'+red.payload.branchSize,'200x100');
 const p=await change(e,{parts:[pipe(e,'R',0)],to:{size:'80'}}),after=routeOf(e,'R').engineering[0];assert.equal(find(p,'Reducer').status,'OK');assert.equal(after.payload.size+'x'+after.payload.branchSize,'100x80');
 assert.equal(node(e,'R',after.ports.runIn).x,3000,'the large end is at the DN 100 line');assertJoints(e);
});
test('A branch line larger than the header gets a reducer, up to that size the tee follows',async()=>{
 const e=await line(),branch=()=>pipe(e,'L-118',0);await change(e,{parts:[branch()],scope:'LINE',to:{size:'150'}});assert.equal(eng(e,'TEE-1').payload.subtype,'EQUAL');assertJoints(e);
 const p=await change(e,{parts:[branch()],scope:'LINE',to:{size:'200'}});assert.equal(find(p,'Reducer').count,1);assert.equal(eng(e,'TEE-1').payload.branchSize,'150');assertJoints(e);
});
test('No room and no record: Apply waits, and the list says how much is missing',async()=>{
 const e=await line(),p=await plan(e,{parts:[pipe(e)],scope:'LINE',to:{size:'600'}});assert.equal(p.blocked,true);
 const stop=p.rows.find(r=>r.status==='STOP');assert.equal(stop.what,'L-101 pipe 6');assert.match(stop.change,/^needs \d+ mm, 547 available$/);assert.ok(p.rows.some(r=>r.status==='ASK'&&/not in the catalogue/.test(r.change)&&!r.answer));
 const before=model(e);await e.executeNetwork(p.command);assert.equal(model(e).routes,before.routes,'a change that does not fit leaves the model alone');
});
test('A locked part, dimensions typed by hand and a missing type ask first',async()=>{
 const e=await line(),hv=eng(e,'HV-07:VALVE');
 const p=await plan(e,{parts:[{routeId:'L-101',id:hv.id}],to:{subtype:'BUTTERFLY_WAFER'}}),q=p.rows.find(r=>r.status==='ASK');assert.ok(q&&!q.answer&&p.blocked);
 const m=structuredClone(model(e)),r=m.routes.find(r=>r.id==='L-101');r.engineering.find(x=>x.type==='ELBOW').locked=true;
 const l=await planPartChange(m,{parts:[pipe(e)],scope:'LINE',to:{size:'200'}},(await loadCatalogue()).resolver);assert.ok(l.rows.some(x=>x.status==='ASK'&&x.change==='locked'));
});
test('Two elbows without pipe between them: the corners move, or the list says why not',async()=>{
 const e=newEngine();await drawLine(e,{id:'Z',points:[at(0,0,0),at(3000,0,0),at(3000,459,0),at(6000,459,0)],spec:{size:'150',schedule:'40',pipelineRef:'L-9'}});
 const p=await plan(e,{parts:[pipe(e,'Z',0)],scope:'LINE',to:{size:'200'}});assert.equal(p.blocked,true);assert.match(p.rows.find(r=>r.status==='STOP').change,/needs \d+ mm, 1 available/);
});
test('A blind end set and a cap follow',async()=>{
 const {row}=await loadCatalogue(),e=newEngine(),pick={size:'150',rating:'150',facing:'RF'};
 await drawLine(e,{id:'E',points:[at(0,0,0),at(5000,0,0)],spec:{size:'150',schedule:'40',rating:'150',pipelineRef:'L-8'}});
 await run(e,T.INSERT_PIPE_ATTACHMENT,{id:'BL-1',component:'FLANGE',routeId:'E',segmentId:routeOf(e,'E').segments[0].id,stationMm:4900,assembly:{kind:'TERMINAL_BLIND',flange:row('FLANGE',{subtype:'WN',...pick}),blind:row('FLANGE',{subtype:'BLIND',...pick}),gasket:row('GASKET',{subtype:'SPIRAL_WOUND',...pick}),installedGasketMm:3.3,boltClockDeg:0}});
 const set=()=>routeOf(e,'E').engineering;assert.equal(set().length,3,JSON.stringify(e.getState().diagnostics.networkWarnings));
 const face=node(e,'E',set()[1].ports.runIn).x,p=await change(e,{parts:[pipe(e,'E',0)],scope:'LINE',to:{size:'200'}});assert.ok(find(p,'Blind end set'));
 for(const x of set())assert.equal(dn(x.payload.size),'200');near(node(e,'E',set()[1].ports.runIn).x,face,1e-6,'gasket face');assert.equal(set()[2].closure.kind,'ASSEMBLY_BLIND');near(set()[2].closure.thicknessMm,row('FLANGE',{subtype:'BLIND',size:'200',rating:'150',facing:'RF'}).flangeThicknessMm);assertJoints(e);
});
test('Fittings beside the line (converted corners and tees, imports) follow too',async()=>{
 const {row}=await loadCatalogue(),e=newEngine();
 await run(e,T.ROUTE_POLYLINE_CREATE,{routeId:'A',points:[at(0,0,0),at(3000,0,0),at(3000,3000,0)],spec:{size:'150',schedule:'40',rating:'150',pipelineRef:'L-1'}});
 await run(e,T.AUTO_BEND,{routeId:'A',nodeId:routeOf(e,'A').nodes[1].id,resolved:row('FITTING',{component:'ELBOW',size:'150',angle:90,schedule:'40',subtype:'LR'})});
 const c=()=>model(e).components[0];assert.equal(c().geometry.ep1.x,2771);const start=JSON.stringify(model(e));
 await change(e,{parts:[pipe(e,'A',0)],scope:'LINE',to:{size:'200'}});
 near(c().geometry.ep1.x,2695);near(c().geometry.ep2.y,305);assert.equal(c().attributes.SIZE,'200');assert.equal(c().attributes['CATALOGUE-RECORD-ID'],'FITTING|ELBOW_90|NPS8|SCH40|METRIC');
 for(const role of ['ep1','ep2']){const ref=c().metadata.portRefs[role];near(dist(node(e,'A',ref.nodeId),c().geometry[role]),0,1e-6);}await assertUndo(e,start);
});
test('A branch outlet stays where it is; its face follows the pipe, and its record follows its branch',async()=>{
 const {row}=await loadCatalogue(),e=newEngine(),r25=row('OLET',{subtype:'SOCKOLET',size:'25',oletScheduleOrRating:'3000'});
 await drawLine(e,{id:'H',points:[at(0,0,0),at(6000,0,0)],spec:{size:'150',schedule:'40',pipelineRef:'L-5'}});
 await run(e,T.INSERT_PIPE_ATTACHMENT,{id:'OL-1',component:'OLET',routeId:'H',...pipeAt(e,'H',at(2000,0,0)),outlet:{row:r25,bodyOdMm:r25.oletOdMm,boreMm:r25.oletBoreMm,riseMm:r25.oletHeightMm,direction:{x:0,y:0,z:1}}});
 const ol=()=>eng(e,'OL-1','H'),face=()=>node(e,'H',ol().ports.runOut);near(face().z,168.3/2+r25.oletHeightMm,1e-6);
 await change(e,{parts:[pipe(e,'H',0)],scope:'LINE',to:{size:'200'}});near(face().z,219.1/2+r25.oletHeightMm,1e-6);near(face().x,2000,1e-6);assert.equal(ol().payload.catalogueRecordId,r25.id);
});
test('Two reducers in a row where the catalogue has none in one piece',async()=>{
 for(const [from,to] of [['200','50'],['50','200']]){
  const e=newEngine();for(const [id,x] of [['P',0],['Q',4000]])await drawLine(e,{id,points:[at(x,0,0),at(x+4000,0,0)],spec:{size:from,schedule:'40',pipelineRef:id}});
  await joinLines(e,{routeId:'P',nodeId:routeOf(e,'P').nodes.at(-1).id},{routeId:'Q',nodeId:routeOf(e,'Q').nodes[0].id});
  const p=await change(e,{parts:[pipe(e,'Q',0)],scope:'LINE',to:{size:to}}),row=find(p,'Reducer');assert.equal(row.count,1);assert.match(row.change,/^200x\d+ \+ \d+x50, \d+ mm$/);
  assert.equal(routeOf(e,'Q').engineering.length,2);assertJoints(e);assert.deepEqual(partsAgree(model(e)),[]);
 }
});
