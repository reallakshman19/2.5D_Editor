import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {STEEL_COLUMNS,STEEL_MEMBER_COLUMNS,steelCsv,steelSheets,steelTotalRow} from '../formats/engineering/export-steel-mto.js';
import {inventorySheets} from '../formats/engineering/export-mto-xlsx.js';
import {writeXlsx} from '../formats/engineering/xlsx-writer.js';
import {inventoryCsv,OCCURRENCE_COLUMNS} from '../formats/engineering/export-mto-csv.js';

const P=(x,y,z)=>({x,y,z}),UB='UB 254x146x31',UC='UC 203x203x46';
const member=(id,section,start,end,more={})=>createSteelMemberRoute({id,section,start,end,grade:'S355',mark:id,...more});
const frame=()=>[member('C1',UC,P(0,0,0),P(0,0,4500)),member('C2',UC,P(6000,0,0),P(6000,0,4500)),member('B1',UB,P(0,0,4500),P(6000,0,4500)),member('B2',UB,P(0,0,0),P(3000,4000,0),{grade:'S275'})];
const pipe={id:'R',spec:{size:'NPS 6',odMm:168.3,wallThicknessMm:7.11},nodes:[{id:'A',x:0,y:0,z:0},{id:'B',x:2000,y:0,z:0}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}]};
const inventory=(routes,components=[])=>{const i=new EngineeringInventory();for(const r of routes)i.updateRoute(r);i.updateInline(components);return i;};
const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' is not '+b);

test('groups by section and grade with catalogue weight times true length',()=>{
 const {steel}=inventory(frame()).result();
 assert.deepEqual(steel.rows.map(r=>[r.section,r.grade,r.count,r.lengthMm,r.kgPerM]),[[UB,'S275',1,5000,31.1],[UB,'S355',1,6000,31.1],[UC,'S355',2,9000,46.1]]);
 near(steel.rows[2].massKg,9*46.1);near(steel.totals.massKg,11*31.1+9*46.1);
 assert.deepEqual([steel.totals.count,steel.totals.lengthMm,steel.totals.massKnown,steel.totals.warnings],[4,20000,4,0]);
 assert.deepEqual(steel.members.map(m=>m.mark),['B2','B1','C1','C2']);
});
test('piping quantities, counts and files do not change when steel is added',()=>{
 const strip=r=>{const {steel,work,...rest}=r;return rest;};
 const alone=inventory([pipe]).result({includeOccurrences:true}),both=inventory([pipe,...frame()]).result({includeOccurrences:true});
 assert.equal(alone.steel,undefined);assert.ok(both.steel);assert.deepEqual(strip(both),strip(alone));
 assert.equal(both.pipeLengthMm,2000);assert.equal(both.componentCount,1);
 assert.equal(inventoryCsv(both),inventoryCsv(alone));assert.equal(inventoryCsv(both,OCCURRENCE_COLUMNS),inventoryCsv(alone,OCCURRENCE_COLUMNS));
});
test('a section that is not in the catalogue has unknown weight, not zero',()=>{
 const odd=member('X1',UB,P(0,0,0),P(1000,0,0));odd.spec={...odd.spec,custom:{...odd.spec.custom,'STEEL-SECTION':'HEB 200'}};
 const {steel}=inventory([odd,member('B1',UB,P(0,0,0),P(2000,0,0))]).result(),row=steel.rows.find(r=>r.section==='HEB 200');
 assert.deepEqual([row.count,row.lengthMm,row.massKg,row.massKnown,row.warnings],[1,1000,null,0,1]);
 near(steel.totals.massKg,62.2);assert.deepEqual([steel.totals.count,steel.totals.massKnown],[2,1]);
 assert.match(steel.members.find(m=>m.mark==='X1').warningText,/HEB 200 is not in the catalogue/);
 assert.match(steelCsv(STEEL_COLUMNS,[row]),/"HEB 200","","S355","1","1","1","1","","","0","1"/);
});
test('weight follows the cut length, and a member cut away to nothing has none',()=>{
 const cut=(r,a,b)=>({...r,spec:{...r.spec,custom:{...r.spec.custom,'STEEL-CUT-START-MM':a,'STEEL-CUT-END-MM':b}}});
 const {steel}=inventory([cut(member('B1',UB,P(0,0,0),P(6000,0,0)),100,3.6),cut(member('B2',UB,P(0,900,0),P(200,900,0)),150,50)]).result(),[b1,b2]=steel.members;
 assert.equal(b1.lengthMm,6000);near(b1.cutLengthMm,5896.4);near(b1.massKg,31.1*5.8964);
 assert.deepEqual([b2.lengthMm,b2.cutLengthMm,b2.massKg],[200,null,null]);assert.match(b2.warningText,/cut-backs leave no steel/);
 assert.deepEqual([steel.totals.lengthMm,steel.totals.cutLengthKnown,steel.totals.massKnown],[6200,1,1]);near(steel.totals.cutLengthMm,5896.4);
});
test('follows edits, deletes and undo of the model',()=>{
 const e=createRouteEngine({}),i=new EngineeringInventory(),seen=new Set();
 const report=()=>{const routes=e.getState().model.routes,ids=new Set(routes.map(r=>r.id));for(const id of seen)if(!ids.has(id)){i.removeRoute(id);seen.delete(id);}for(const r of routes){i.updateRoute(r);seen.add(r.id);}return i.result().steel;};
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'add',add:frame()}});const first=report();
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'assign',routeIds:['B1'],values:{section:UC}}});
 assert.equal(report().rows.find(r=>r.section===UC).lengthMm,15000);
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'length',routeIds:['B2'],lengthMm:2500,fixedEnd:'start'}});near(report().rows.find(r=>r.grade==='S275').lengthMm,2500);
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'delete',routeIds:['C1','C2']}});assert.equal(report().totals.count,2);
 for(let n=0;n<3;n++)e.undo();assert.deepEqual(report(),first);
});
test('steel kept outside a route is counted too; members without ends have unknown length',()=>{
 const attributes={'STEEL-SECTION':UB,MATERIAL:'S355','STEEL-MARK':'I1'};
 const {steel}=inventory([],[{id:'i1',type:'STEEL-MEMBER',attributes,geometry:{ep1:P(0,0,0),ep2:P(0,0,1500)}},{id:'i2',type:'STEEL-MEMBER',attributes,geometry:{}}]).result();
 assert.deepEqual([steel.rows[0].count,steel.rows[0].lengthMm,steel.rows[0].lengthKnown],[2,1500,1]);near(steel.rows[0].massKg,1.5*31.1);assert.match(steel.members.find(m=>m.id==='i2').warningText,/ends are not known/);
});
test('CSV and Excel carry the same rows, a total and the weight basis',()=>{
 const result=inventory(frame()).result(),[byI,members]=steelSheets(result.steel),csv=steelCsv(STEEL_COLUMNS,[...result.steel.rows,steelTotalRow(result.steel)]);
 assert.equal(byI.rows.length,4);assert.equal(byI.rows.at(-1)[0],'Total');assert.equal(members.rows.length,4);assert.equal(csv.trim().split('\n').length,5);
 assert.ok(members.columns.length===members.rows[0].length);assert.deepEqual(members.rows[0].slice(11,17),[0,0,0,3000,4000,0]);
 assert.equal(steelCsv(STEEL_MEMBER_COLUMNS,result.steel.members).split('\n')[1].startsWith('"B2","UB 254x146x31","S275","5","0","0","5","31.1"'),true);
 const text=new TextDecoder().decode(writeXlsx(inventorySheets(result)));assert.match(text,/Steel members/);assert.match(text,/less the end cut-backs\. Plates, bolts/);
 assert.doesNotMatch(new TextDecoder().decode(writeXlsx(inventorySheets(inventory([pipe]).result()))),/[Ss]teel/);
});
