// The jobs of part A, done at the screen: a client who wants another size, another class, another valve, and an
// engineer who changes the frame. Every number that is checked comes from the hand-check sheets in expected.mjs.
import assert from 'node:assert/strict';
import {lineOnly,lineDn200,threeLines,frameOnly} from './files.mjs';
import {EXPECTED,totalPipe} from './expected.mjs';
import {dist} from './models.mjs';
import {steelJoints} from '../../core/engineering/steel-joints.js';
import {steelMass} from '../../core/engineering/steel-change-plan.js';
import {steelEndCuts} from '../../core/engineering/steel-end-cuts.js';
import {steelBody} from '../../core/engineering/steel-member.js';
import {recordOf} from '../../core/engineering/steel-member-edit.js';
const near=(a,b,t,what)=>assert.ok(Math.abs(a-b)<=t,what+': expected '+b+', got '+a);
const line=(m,id='L-101')=>m.routes.find(r=>r.id===id),part=(m,id,route)=>line(m,route).engineering.find(e=>e.id===id),node=(r,id)=>r.nodes.find(n=>n.id===id);
const span=(m,id,route)=>{const r=line(m,route),e=part(m,id,route);return dist(node(r,e.ports.runIn),node(r,e.ports.runOut));};
const corners=m=>line(m).engineering.filter(e=>e.type==='ELBOW').map(e=>node(line(m),e.ports.center));
const button=async(me,name)=>{const b=me.page.getByRole('button',{name:name+' selection',exact:true}).locator('visible=true');await me.until(()=>b.count(),n=>n===1,'the button '+name);await me.press(b,name);};
const panel=me=>me.page.locator('.change-panel');
/** The panel shows the list for the value that was typed. */
const listed=(me,text)=>me.until(()=>panel(me).innerText(),t=>{assert.match(t,text);assert.ok(!/Working out/.test(t));},'the list of the change');
const done=(me,text)=>me.until(()=>me.status(),t=>assert.match(t,text),'the message after the change');
/** A rectangle around these points of the screen, as the eye would draw it. */
const around=(p,m=9)=>[{x:Math.min(...p.map(q=>q.x))-m,y:Math.min(...p.map(q=>q.y))-m},{x:Math.max(...p.map(q=>q.x))+m,y:Math.max(...p.map(q=>q.y))+m}];
const field=(me,name)=>panel(me).getByLabel(name,{exact:true});
const steel=m=>{const j=steelJoints(m.routes),cuts=steelEndCuts(j),sum={},off=[];
 j.members.forEach((x,i)=>{const r=recordOf(x.route),k=(r.mark||'?')[0],s=sum[k]??={n:0,kg:0,mm:0};s.n++;s.kg+=steelMass(x);s.mm+=steelBody(x.a,x.b,r).lengthMm;for(const [key,e] of [['cutStartMm',2*i],['cutEndMm',2*i+1]]){const c=cuts.cutAt(e);if(c&&Math.abs(c.mm-r[key])>.1)off.push(r.mark);}});return {sum,off};};

export const JOBS=[
 {id:'J3',title:'Client wants DN 200 instead of DN 150',limit:6,file:lineOnly,open:['SUPPORT'],undo:1,
  async run(me,at){
   await me.click(await at([3900,0,2500]));await button(me,'Change');await me.until(()=>field(me,'Size DN').isVisible(),v=>v,'the panel');
   await me.type(200);await listed(me,/Shortest pipe left: 446 mm/);await me.key('Enter');await done(me,/L-101: DN 150 → DN 200 · 24 parts, 1 new reducer · 5 supports made for DN 150 kept/);
  },
  check(m,start){
   const r=line(m);near(totalPipe(r),EXPECTED.L101.dn200,.2,'pipe to cut');assert.deepEqual(corners(m),corners(start),'corners stay');for(const s of r.segments)assert.equal(s.properties.size,'200');
   for(const e of r.engineering)if(e.type==='SUPPORT')assert.equal(e.payload.madeForSize,'150');else if(e.type!=='REDUCER')assert.equal(String(e.payload.size),'200',e.id);
   assert.equal(r.engineering.filter(e=>e.type==='REDUCER').length,1);assert.equal(r.engineering.filter(e=>e.type==='SUPPORT').length,5);
  }},
 {id:'J4',title:'Three lines from CS150 to CS300 with one rectangle',limit:6,file:threeLines,open:['SUPPORT'],undo:1,
  // The existing pipe L-100 stays schedule 40, and that is said.
  finds:['L-100 pipe 1 is schedule 40, L-101 reducer 1 is schedule 80'],
  async run(me,at){
   // From right to left over the three runs, beside every fitting: only the pipes are touched.
   await me.drag(await at([10500,3700,4500]),await at([9900,300,4500]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,3),'three pipes');
   await button(me,'Change');await me.until(()=>field(me,'Piping class').isVisible(),v=>v,'the panel');await me.press(panel(me).getByLabel(/^whole line/),'whole line');
   await field(me,'Piping class').focus();await me.type('CS300');await listed(me,/Gate valve set\s+4\s+498.6 → 645.6 mm long/);await me.key('Enter');await done(me,/L-101, L-102, L-103: CS150 → CS300.*1 joint to check: L-100 pipe 1 is schedule 40/);
  },
  check(m,start){
   for(const [id,route] of [['HV-07','L-101'],['HV-08','L-101'],['HV-10','L-102'],['HV-11','L-103']]){
    near(span(start,id+':VALVE',route),292,.05,id+' before');near(span(m,id+':VALVE',route),EXPECTED.L101.cl300Valve,.05,id);near(span(m,id+':INLET_FLANGE',route),EXPECTED.L101.cl300Flange,.05,id+' flange');near(dist(part(m,id+':VALVE',route).lastPoint,part(start,id+':VALVE',route).lastPoint),0,1e-6,id+' centre');}
   for(const id of ['L-101','L-102','L-103'])assert.equal(line(m,id).specTemplateId,'CS300');assert.equal(line(m,'L-118').spec.rating,'150');
  }},
 {id:'J5',title:'Ball valve instead of the gate valve, then 350 mm along',limit:7,file:lineDn200,open:['SUPPORT'],undo:2,
  async run(me,at){
   await me.click(await at([3000,0,2500]));await button(me,'Swap');await me.until(()=>field(me,'Valve').isVisible(),v=>v,'the panel');
   await me.type('Ball');await listed(me,/valve 292 → 457 mm/);await me.key('Enter');await done(me,/→ ball valve|ball valve/i);
   await button(me,'Move');await me.type(350);await done(me,/moved/);
  },
  check(m,start){
   near(span(m,'HV-07:VALVE'),457,.05,'ball valve');near(totalPipe(line(m)),EXPECTED.L101.dn200-EXPECTED.L101.ballLess,.2,'pipe to cut');
   const a=part(start,'HV-07:VALVE').lastPoint,b=part(m,'HV-07:VALVE').lastPoint;near(b.x-a.x,350,1e-6,'along the pipe');near(Math.hypot(b.y-a.y,b.z-a.z),0,1e-6,'off the pipe');assert.equal(part(m,'HV-08:VALVE').payload.subtype,'GATE');
  }},
 {id:'J9',title:'New columns and beams, one bay wider, one level higher',limit:20,file:frameOnly,open:[],undo:4,record:2,
  async run(me,at,{three}){
   // In the plan a column is a small shape between beams. In 3D the designer looks from the front first.
   const front=async()=>{await me.press(me.page.getByRole('button',{name:'Front',exact:true}).locator('visible=true'),'front view');await me.page.waitForTimeout(700);};if(three)await front();
   await me.double(await at(three?[12000,0,2000]:[12000,0,8000]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,10),'ten columns');await button(me,'Change');await me.until(()=>field(me,'Section').isVisible(),v=>v,'the panel');
   await me.type('UC 254x254x73');await listed(me,/3688 → 5848 kg/);await me.key('Enter');await done(me,/Columns: UC 203x203x46 → UC 254x254x73 · 10 parts/);
   await me.double(await at(three?[15000,0,8000]:[18000,7300,8000]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,26),'26 beams');await button(me,'Change');await me.until(()=>field(me,'Section').isVisible(),v=>v,'the panel');
   await me.type('UB 305x165x40');await listed(me,/31.1 → 40.3 kg\/m/);await me.key('Enter');await done(me,/Beams: UB 254x146x31 → UB 305x165x40 · 26 parts/);
   // Everything from the third row of columns on goes 1200 to the right: 6 columns, 6 + 8 beams, 8 secondary beams and 8 braces. The second bay takes it up.
   await me.drag(await at(three?[11200,0,9200]:[11200,-900,0]),await at(three?[25500,0,-900]:[25500,9200,0]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,36),'the right half');await button(me,'Move');await me.type(1200);await done(me,/moved/);
   // The level: seen from the front, where it is one line.
   if(!three){await me.mode('3D Edit');await me.page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await me.page.waitForTimeout(700);await front();}
   // The near side is drawn bigger than the far side: the rectangle goes around both.
   const [a,b]=around(await Promise.all([0,25200].flatMap(x=>[0,8000].flatMap(y=>[4300,4700].map(z=>me.at([x,y,z],true))))));await me.drag(a,b);await me.until(()=>me.picked(),ids=>assert.equal(ids.length,21),'the level');await button(me,'Move');await me.until(()=>me.page.getByLabel('ΔZ').locator('visible=true').isVisible(),v=>v,'the numbers');
   await me.page.keyboard.press('Tab');await me.page.keyboard.press('Tab');me.count('Tab, Tab');await me.type(300);await done(me,/moved/);
  },
  async screen(me){if(await me.page.locator('.three-edit-row').count())assert.ok(!/UB 254x146x31/.test(await me.page.locator('.three-edit-row').allTextContents().then(t=>t.join())),'the tree shows the new sections');},
  check(m){
   const {sum,off}=steel(m),want=EXPECTED.frame;assert.deepEqual(off,[],'every end fits within 0.1 mm');near(sum.C.kg,want.columnsAfterKg,.5,'columns');near(sum.B.mm/1000,want.beamsAfterM,.001,'main beams');near(sum.B.kg,want.beamsAfterKg,.5,'main beams');assert.equal(m.routes.length,want.members);
  }},
];
export {steel};
