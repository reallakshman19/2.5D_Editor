// What the change panel reads and writes: its fields and scopes, "keep bottom of pipe" and "keep top of steel",
// moving a valve or support along its pipe, and the change record. The numbers come from the sketch of L-101 and the frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {newEngine,sketchL101,finishL101,sketchFrame,routeOf,dist} from './designer/models.mjs';
import {loadCatalogue} from './designer/catalogue.mjs';
import {EXPECTED,totalPipe} from './designer/expected.mjs';
import {planPartChange} from '../core/engineering/part-change-plan.js';
import {pipingBasis,steelBasis,nextSize,nextSection} from '../core/engineering/part-change-basis.js';
import '../core/engineering/delete-parts.js';
import {slideOf} from '../core/engineering/slide-part.js';
import {partsAgree,newFindings} from '../core/engineering/parts-agree.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {compareProjects,csv} from '../core/engineering/project-compare.js';
import {createCommand,CommandTypes as T} from '../editor/command-types.js';
const near=(a,b,t=.11,msg='')=>assert.ok(Math.abs(a-b)<=t,msg+' expected '+b+', got '+a),model=e=>e.getState().model;
const both=async()=>{const e=newEngine();await sketchL101(e);await finishL101(e);await sketchFrame(e);return e;},line=async()=>{const e=newEngine();await sketchL101(e);await finishL101(e);return e;};
const {resolver}=await loadCatalogue(),part=(e,id)=>routeOf(e,'L-101').engineering.find(x=>x.id===id),pipe=e=>({routeId:'L-101',id:routeOf(e,'L-101').segments[2].id});
const node=(e,route,id)=>routeOf(e,route).nodes.find(n=>n.id===id);

test('The panel knows what a pipe is, what it can become, and how many parts each scope reaches',async()=>{
 const e=await line(),b=await pipingBasis(model(e),[pipe(e)],resolver);
 assert.equal(b.name,'L-101');assert.deepEqual(b.now,{size:['150'],schedule:['40'],rating:['150'],spec:[],type:[]});assert.equal(b.scopes.PARTS,1);
 // 10 pipes, 6 elbows, 2 valve sets, 1 tee and 5 shoes, as in the sketch.
 assert.equal(b.scopes.LINE,24);assert.equal(nextSize(b,1),'200');assert.equal(nextSize(b,-1),'125');assert.ok(b.schedules.includes('80')&&b.ratings.includes('300'));
 const v=await pipingBasis(model(e),[{routeId:'L-101',id:'HV-07:VALVE'}],resolver);assert.equal(v.component,'VALVE');assert.deepEqual(v.now.type,['GATE']);assert.ok(v.types.some(([id])=>id==='BALL'));assert.equal(v.scopes.PARTS,1);
 const el=routeOf(e,'L-101').engineering.find(x=>x.type==='ELBOW');assert.deepEqual((await pipingBasis(model(e),[{routeId:'L-101',id:el.id}],resolver)).types.map(t=>t[0]),['LR','SR']);
});
test('The same for steel: alike, on this level, next heavier of the same family',async()=>{
 const e=await both(),rows=e.getRoutes(),mark=r=>r.spec.custom?.['STEEL-MARK']||'',col=rows.find(r=>/^C/.test(mark(r))),beam=rows.find(r=>/^B/.test(mark(r))),c=steelBasis(model(e),[col.id]),b=steelBasis(model(e),[beam.id]);
 assert.equal(c.name,'Column');assert.equal(c.scopes.ALIKE.length,10);assert.equal(c.scopes.PICKED.length,1);assert.equal(nextSection(c,1),'UC 203x203x52');assert.equal(b.name,'Beam');assert.equal(b.scopes.ALIKE.length,26);assert.equal(b.scopes.LEVEL.length,13);assert.equal(nextSection(b,1),'UB 254x146x37');
 const whole=await pipingBasis(model(e),[...routeOf(e,'L-101').segments,...routeOf(e,'L-101').engineering].map(x=>({routeId:'L-101',id:x.id})),resolver);assert.deepEqual(whole.now.size,['150']);assert.ok(!('PARTS' in whole.scopes)&&whole.scopes.LINE===24);
 assert.ok(!('ALIKE' in steelBasis(model(e),c.scopes.ALIKE).scopes),'all picked: no second choice with the same members');
});
test('Bottom of pipe stays: everything goes up by half the difference of the diameters',async()=>{
 const e=await line(),before=routeOf(e,'L-101'),centres=before.engineering.filter(x=>x.type==='ELBOW').map(x=>node(e,'L-101',x.ports.center)),p=await planPartChange(model(e),{parts:[pipe(e)],scope:'LINE',to:{size:'200'},keep:'BOTTOM'},resolver);
 assert.equal(p.blocked,false);assert.equal(p.rows.find(r=>/^Elbow/.test(r.what)).effect,'25.4 mm up');await e.executeNetwork(p.command);
 // 219.1 against 168.3 mm: 25.4 mm. The first riser takes it up in its length, the upper runs all move.
 const after=routeOf(e,'L-101');after.engineering.filter(x=>x.type==='ELBOW').forEach((x,i)=>{const n=node(e,'L-101',x.ports.center);near(n.z-centres[i].z,25.4,.01,'corner '+i);near(Math.hypot(n.x-centres[i].x,n.y-centres[i].y),0,1e-6);});
 near(totalPipe(after),EXPECTED.L101.dn200+25.4);assert.deepEqual(partsAgree(model(e)).filter(f=>f.kind!=='SUPPORT').map(f=>f.text),[]);
});
test('Top of steel stays: deeper beams go down by half the difference, columns stay',async()=>{
 const e=await both(),beams=e.getRoutes().filter(r=>/^B/.test(r.spec.custom?.['STEEL-MARK']||'')),ids=beams.map(r=>r.id),z=new Map(beams.map(r=>[r.id,r.nodes[0].z])),start=model(e);
 await e.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds:ids,values:{section:'UB 305x165x40'},keep:'TOP'}));
 // UB 254x146x31 is 251.4 deep, UB 305x165x40 is 303.4: 26 mm.
 for(const id of ids)near(routeOf(e,id).nodes[0].z-z.get(id),-26,.01);assert.deepEqual(newFindings(start,model(e)).filter(f=>f.kind==='CUT').map(f=>f.text),[]);
 // The braces stay joined: their cut is about the one they had, not the bare column.
 for(const r of e.getRoutes().filter(r=>/^X/.test(r.spec.custom?.['STEEL-MARK']||''))){const was=start.routes.find(x=>x.id===r.id).spec.custom,now=r.spec.custom;for(const k of ['STEEL-CUT-START-MM','STEEL-CUT-END-MM'])assert.ok(Math.abs((now[k]||0)-(was[k]||0))<80,r.id+' '+k+' '+was[k]+' → '+now[k]);}
 for(const r of e.getRoutes().filter(r=>/^[CS]/.test(r.spec.custom?.['STEEL-MARK']||'')))assert.deepEqual(r.nodes,start.routes.find(x=>x.id===r.id).nodes);
 await e.undoAsync();assert.ok(isDeepStrictEqual(model(e),start));
});
test('A valve set and a support go along their pipe; the rest stays, and too far is refused',async()=>{
 const e=await line(),s=slideOf(model(e),{routeId:'L-101',id:'HV-07:VALVE'}),start=model(e),total=totalPipe(routeOf(e,'L-101'));assert.equal(s.ids.length,5);
 const was=part(e,'HV-07:VALVE').lastPoint,flange=part(e,'HV-07:INLET_FLANGE').lastPoint;await e.executeNetwork(s.command(350));
 const now=part(e,'HV-07:VALVE').lastPoint;near(dist(now,was),350,1e-6);near(dist(part(e,'HV-07:INLET_FLANGE').lastPoint,flange),350,1e-6);near((now.x-was.x)*s.axis.x+(now.y-was.y)*s.axis.y+(now.z-was.z)*s.axis.z,350,1e-6);near(totalPipe(routeOf(e,'L-101')),total,1e-6);
 assert.deepEqual(partsAgree(model(e)).filter(f=>f.kind!=='SUPPORT').map(f=>f.text),[]);
 const t=slideOf(model(e),{routeId:'L-101',id:'HV-07:VALVE'});near(t.before,s.before+350,1e-6);near(t.after,s.after-350,1e-6);const model1=model(e);await assert.rejects(async()=>{const r=await e.executeNetwork(t.command(t.after+10));if(model(e)===model1)throw Error('refused '+JSON.stringify(r));});assert.equal(model(e),model1);
 await e.undoAsync();assert.ok(isDeepStrictEqual(model(e),start));
 const shoe=routeOf(e,'L-101').engineering.find(x=>x.type==='SUPPORT'),k=slideOf(model(e),{routeId:'L-101',id:shoe.id});await e.executeAsync(createCommand(T.EDIT_INLINE_COMPONENT,k.command(200)));near(dist(part(e,shoe.id).lastPoint,shoe.lastPoint),200,1e-6);
 assert.equal(slideOf(model(e),{routeId:'L-101',id:'TEE-1'}),null,'a tee would take its branch out of line');
});
test('The change record is saved with the project and goes away with undo',async()=>{
 const e=await both(),start=model(e),record={at:'2026-12-25T10:00:00.000Z',what:'L-101',change:'DN 150 → DN 200',count:24,notes:[]},p=await planPartChange(model(e),{parts:[pipe(e)],scope:'LINE',to:{size:'200'}},resolver);
 await e.executeNetwork({...p.command,record});assert.deepEqual(model(e).changeRecord,[record]);const col=e.getRoutes().find(r=>/^C/.test(r.spec.custom?.['STEEL-MARK']||''));
 const steel={...record,what:'Column',change:'UC 203x203x46 → UC 254x254x73',count:1};await e.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds:[col.id],values:{section:'UC 254x254x73'},record:steel}));assert.deepEqual(model(e).changeRecord,[record,steel]);
 const saved=parseProject(serializeProject(createProject(e.getState(),'t')));assert.deepEqual(saved.project.model.changeRecord,[record,steel]);
 await e.undoAsync();assert.deepEqual(model(e).changeRecord,[record]);await e.undoAsync();assert.ok(isDeepStrictEqual(model(e),start));await e.redoAsync();assert.deepEqual(model(e).changeRecord,[record]);
 // A change that changes nothing leaves no line.
 const q=await planPartChange(model(e),{parts:[pipe(e)],scope:'LINE',to:{size:'200'}},resolver),m=model(e);await e.executeNetwork({...q.command,record});assert.equal((model(e).changeRecord||[]).length,m.changeRecord.length);
});
test('Comparing two projects names what is new, gone, changed and moved, in few rows',async()=>{
 const e=await both(),start=model(e);assert.deepEqual(compareProjects(start,start),[]);
 await e.executeNetwork((await planPartChange(model(e),{parts:[pipe(e)],scope:'LINE',to:{size:'200'}},resolver)).command);
 const rows=compareProjects(start,model(e)),row=(what,change)=>rows.find(r=>r.what===what&&change.test(r.change));
 assert.equal(row('Pipe',/^DN 150 S40 → DN 200 S40$/).count,10);assert.equal(row('Gate valve',/^DN 150 CL150 → DN 200 CL150$/).count,2);assert.equal(row('Elbow',/DN 150 S40 → DN 200 S40/).count,6);assert.equal(row('Reducer',/^new, DN 200x150/).count,1);assert.ok(rows.every(r=>r.line==='L-101'||r.line==='L-118'&&/shorter/.test(r.change)),JSON.stringify(rows));
 const cols=e.getRoutes().filter(r=>/^C/.test(r.spec.custom?.['STEEL-MARK']||'')).map(r=>r.id),two=model(e);await e.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds:cols,values:{section:'UC 254x254x73'}}));
 const steel=compareProjects(two,model(e));assert.deepEqual(steel.find(r=>r.what==='Column'),{line:'Steel',what:'Column',count:10,change:'UC 203x203x46 S355 → UC 254x254x73 S355',names:['C1','C2','C3','C4','C5','C6','C7','C8','C9','C10']});assert.equal(steel.find(r=>r.what==='Beam').change,'ends cut again');
 const three=model(e);await e.executeNetwork({type:'deleteParts',routeId:'L-101',parts:[{routeId:'L-101',id:'HV-07:VALVE'}]});assert.ok(compareProjects(three,model(e)).some(r=>r.what==='Gate valve'&&r.count===1&&/^deleted, DN 200/.test(r.change)));
 const text=csv([['What','Change'],['=1+1','a "b", c'],['-3.5','x']]);assert.equal(text,'\ufeff"What","Change"\r\n"\'=1+1","a ""b"", c"\r\n"-3.5","x"\r\n');
});
