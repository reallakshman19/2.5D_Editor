// Safe changes for steel: ends are cut again when the member they sit on changes, cuts typed by hand stay and are listed.
// The masses and lengths are those of the hand-check sheet of the frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newEngine,sketchFrame,FRAME} from './designer/models.mjs';
import {EXPECTED} from './designer/expected.mjs';
import {planSteelChange,steelChangeRows,steelMass} from '../core/engineering/steel-change-plan.js';
import {steelJoints} from '../core/engineering/steel-joints.js';
import {steelBody} from '../core/engineering/steel-member.js';
import {recordOf} from '../core/engineering/steel-member-edit.js';
import {partsAgree} from '../core/engineering/parts-agree.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const near=(a,b,t=.1,m='')=>assert.ok(Math.abs(a-b)<=t,m+' expected '+b+', got '+a);
const frame=async()=>{const e=newEngine();await sketchFrame(e);return e;},edit=(e,p)=>e.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,p,{source:'test'}));
const ids=(e,kind)=>e.getRoutes().filter(r=>r.id.startsWith('steel:'+kind)).map(r=>r.id),rec=(e,mark)=>recordOf(e.getRoutes().find(r=>r.id==='steel:'+mark));
const sum=(e,kind)=>steelJoints(e.getRoutes()).members.filter(m=>recordOf(m.route).mark[0]===kind).reduce((s,m)=>({kg:s.kg+steelMass(m),mm:s.mm+steelBody(m.a,m.b,recordOf(m.route)).lengthMm}),{kg:0,mm:0});
const cuts=e=>partsAgree(e.getState().model).filter(f=>f.kind==='CUT');

test('J8 and J9: the frame, new columns and beams, one bay wider, one level higher',async()=>{
 const e=await frame();assert.equal(e.getRoutes().length,EXPECTED.frame.members);near(sum(e,'C').kg,EXPECTED.frame.columnsKg);assert.deepEqual(cuts(e),[]);
 const start=JSON.stringify(e.getRoutes());
 const plan=planSteelChange(e.getRoutes(),{routeIds:ids(e,'C'),values:{section:'UC 254x254x73'}}),rows=steelChangeRows(plan).map(r=>[r.status,r.what,r.count,r.change]);
 assert.deepEqual(rows.filter(r=>/Column|Beam/.test(r[1])),[['OK','Columns',10,'46.1 → 73.1 kg/m'],['OK','Beam end on flange',20,'cut 101.6 → 127.1 mm'],['OK','Beam end on web',32,'cut 3.6 → 4.3 mm']]);
 await edit(e,{operation:'assign',routeIds:ids(e,'C'),values:{section:'UC 254x254x73'}});near(sum(e,'C').kg,EXPECTED.frame.columnsAfterKg);assert.deepEqual(cuts(e),[]);
 await edit(e,{operation:'assign',routeIds:ids(e,'B'),values:{section:'UB 305x165x40'}});assert.deepEqual(cuts(e),[]);
 await edit(e,{operation:'move',routeIds:e.getRoutes().filter(r=>r.nodes.every(n=>n.x>=12000)).map(r=>r.id),delta:{x:1200,y:0,z:0}});assert.deepEqual(cuts(e),[]);
 await edit(e,{operation:'move',routeIds:e.getRoutes().filter(r=>r.nodes.every(n=>n.z===FRAME.levels[0])).map(r=>r.id),delta:{x:0,y:0,z:300}});assert.deepEqual(cuts(e),[]);
 const beams=sum(e,'B');near(beams.mm/1000,EXPECTED.frame.beamsAfterM,.001);near(beams.kg,EXPECTED.frame.beamsAfterKg,.5);
 for(let i=0;i<4;i++)await e.undoAsync();assert.equal(JSON.stringify(e.getRoutes()),start);
});
test('A cut typed by hand stays and is listed; a clearance that was used everywhere is kept',async()=>{
 const e=await frame();await edit(e,{operation:'assign',routeIds:['steel:B1'],values:{cutStartMm:120}});assert.equal(cuts(e).length,1);
 const p={routeIds:ids(e,'C'),values:{section:'UC 254x254x73'}},ask=steelChangeRows(planSteelChange(e.getRoutes(),p)).filter(r=>r.status==='ASK');
 assert.equal(ask.length,1);assert.equal(ask[0].what,'Beam end, cut by hand');assert.equal(ask[0].count,1);assert.equal(ask[0].answer,'KEEP');
 const again=planSteelChange(e.getRoutes(),{...p,answers:{[ask[0].ends[0]]:'CUT'}});near(recordOf(again.after.get('steel:B1')).cutStartMm,127.05);
 await edit(e,{operation:'assign',...p});assert.equal(rec(e,'B1').cutStartMm,120);near(rec(e,'B2').cutStartMm,127.05);assert.match(e.getState().diagnostics.networkWarnings.join(),/1 cut-back typed by hand kept: B1/);
 const f=await frame();await edit(f,{operation:'fit',routeIds:ids(f,'B'),clearanceMm:2});const old=rec(f,'B2').cutStartMm;near(old,103.6);
 await edit(f,{operation:'assign',routeIds:ids(f,'C'),values:{section:'UC 254x254x73'}});near(rec(f,'B2').cutStartMm,129.05);
});
test('Ends that were never cut are listed with one offer to cut them',async()=>{
 const e=await frame();await edit(e,{operation:'assign',routeIds:ids(e,'B'),values:{cutStartMm:0,cutEndMm:0}});
 const p={routeIds:ids(e,'C'),values:{section:'UC 254x254x73'}},rows=steelChangeRows(planSteelChange(e.getRoutes(),p)),ask=rows.filter(r=>r.status==='ASK');
 assert.deepEqual([...new Set(ask.map(r=>r.what))],['Beam end, never cut']);assert.equal(ask.reduce((n,r)=>n+r.count,0),52);
 await edit(e,{operation:'assign',...p,uncut:'CUT'});assert.deepEqual(cuts(e),[]);
});
test('Values that no member can have are refused, and a change of grade touches no cut',async()=>{
 const e=await frame(),before=e.getRoutes();await assert.rejects(edit(e,{operation:'assign',routeIds:ids(e,'C'),values:{section:'UC 1x1x1'}}));assert.equal(e.getRoutes(),before);
 await edit(e,{operation:'assign',routeIds:ids(e,'C'),values:{grade:'S275'}});assert.equal(rec(e,'C1').grade,'S275');assert.deepEqual(cuts(e),[]);
});
