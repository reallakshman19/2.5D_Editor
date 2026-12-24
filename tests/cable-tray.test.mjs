// Cable tray uses the tools of steel members, but it is not steel in any list, weight or export.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSteelMemberRoute,isTrayMember,readSteelMember,steelPropertyRows} from '../core/engineering/steel-member.js';
import {steelFamilies,steelSection,steelSections} from '../data/catalogue/steel-catalogue.js';
import {TRAY_CATALOGUE_VERSION,TRAY_DENSITY} from '../data/catalogue/tray-catalogue.js';
import {outlineProperties,steelOutline} from '../core/engineering/steel-section-outline.js';
import {steelSolid} from '../geometry/steel-member-mesh.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {TRAY_BASIS} from '../formats/engineering/export-steel-mto.js';
import {inventorySheets} from '../formats/engineering/export-mto-xlsx.js';
import {writeXlsx} from '../formats/engineering/xlsx-writer.js';
import {steelExportMembers} from '../core/engineering/steel-export-members.js';
import {buildSteelAnalysisModel} from '../formats/engineering/export-steel-analysis.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {planSteelFromDrawing} from '../formats/dxf/semantic/steel-from-drawing.js';
import {steelSummaryText} from '../js/ui/steel-schedule-section.js';
const P=(x,y,z)=>({x,y,z}),T='TRAY 300x50x1.5',UC='UC 203x203x46',UB='UB 254x146x31';
const tray=(id,a,b,o={})=>createSteelMemberRoute({id,section:T,start:a,end:b,grade:'Galvanised steel',insertionPoint:'BOTTOM-CENTRE',mark:id,...o}),beam=(id,a,b,section=UB)=>createSteelMemberRoute({id,section,start:a,end:b,grade:'S355',mark:id});
const model=routes=>({routes,components:[],guides:[],connections:[]}),mixed=()=>model([beam('C1',P(0,0,0),P(0,0,4500),UC),beam('B1',P(0,0,4500),P(6000,0,4500)),tray('CT1',P(0,0,4500),P(6000,0,4500)),tray('CT2',P(6000,0,4500),P(6000,2000,4500))]);
const report=m=>{const i=new EngineeringInventory();for(const r of m.routes)i.updateRoute(r);i.updateInline(m.components);return i.result();};

test('the generic sizes: weight follows from the shape, and steel lists do not show them',()=>{
 const rows=steelSections({trays:true});assert.equal(rows.length,12);assert.equal(new Set(rows.map(r=>r.id)).size,12);assert.deepEqual(steelFamilies({trays:true}),['TRAY']);
 for(const r of rows){const {area,bounds}=outlineProperties(steelOutline(r));assert.ok(Math.abs(r.massKgM-area*TRAY_DENSITY/1e6)<.0051,r.id);assert.deepEqual(bounds,[-r.B/2,0,r.B/2,r.D]);}
 assert.ok(!steelFamilies().includes('TRAY'));assert.ok(steelSections().every(r=>r.family!=='TRAY'));assert.equal(steelSection('tray 300X50x1.5').id,T);
});
test('a tray is a closed solid that opens upwards and rests on its line',()=>{
 const route=tray('CT1',P(0,0,4500),P(6000,0,4500)),[c]=routeModelToComponents([route],[]),{geometry,origin}=steelSolid(c);assert.equal(geometry.userData.physicalSolid,true);
 geometry.computeBoundingBox();const {min,max}=geometry.boundingBox;assert.ok(Math.abs((max.y-min.y)*1000-50)<1e-3);assert.ok(Math.abs((max.z-min.z)*1000-300)<1e-3);assert.ok(Math.abs(origin.z+min.y*1000-4500)<1e-3);
 // The base is at the bottom: nothing but the two sides reaches the top.
 const p=geometry.getAttribute('position');for(let i=0;i<p.count;i++)if(p.getY(i)>min.y+.01)assert.ok(Math.abs(p.getZ(i))*1000>148);
 const m=readSteelMember(c.attributes);assert.deepEqual([m.problems,m.warnings,m.catalogue],[[],[],TRAY_CATALOGUE_VERSION]);assert.equal(route.spec.pipeline,'CABLE TRAY');assert.ok(isTrayMember(c.attributes));assert.deepEqual(steelPropertyRows(c.attributes)[1],['Tray section',T]);
});
test('material list: trays have their own table and are not in the steel weight',async()=>{
 const r=report(mixed()),steelOnly=report(model(mixed().routes.slice(0,2)));assert.deepEqual(r.steel,steelOnly.steel);assert.equal(steelOnly.trays,undefined);
 assert.equal(r.trays.totals.count,2);assert.ok(Math.abs(r.trays.totals.massKg-8*steelSection(T).massKgM)<1e-6);assert.match(steelSummaryText(r.trays,'tray'),/^2 cable trays · 8\.0 m tray · 37\.4 kg tray$/);
 assert.equal(report(model(mixed().routes.slice(2))).steel,undefined);
 const book=Buffer.from(await new Blob([writeXlsx(inventorySheets(r))]).arrayBuffer()).toString('latin1');assert.ok(book.includes('Cable tray pieces'));assert.ok(TRAY_BASIS.includes('7850'));
});
test('the IFC file and the analysis model leave trays out',()=>{
 const m=mixed();assert.deepEqual(steelExportMembers(m).members.map(x=>x.id),['C1','B1']);assert.equal(steelExportMembers(model(m.routes.slice(2))).members.length,0);
 const r=buildSteelAnalysisModel(m,{bases:'FIXED',grade:'S355'});assert.equal(r.summary.members,2);assert.throws(()=>buildSteelAnalysisModel(model(m.routes.slice(2)),{bases:'FIXED',grade:'S355'}),/no steel members/);
});
test('cut-back ends: steel and tray are not cut to each other',()=>{
 const e=createRouteEngine({});e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'add',add:mixed().routes}));e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'fit',routeIds:['B1','CT1']}));
 const cuts=id=>{const r=readSteelMember(e.getState().model.routes.find(r=>r.id===id).spec.custom);return [r.cutStartMm,r.cutEndMm];};assert.ok(cuts('B1')[0]>0);assert.equal(cuts('B1')[1],0);assert.deepEqual(cuts('CT1'),[0,0]);
 // Another size can be given, and the stored table follows the kind of section.
 e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds:['CT1'],values:{section:'TRAY 450x100x2'}}));assert.equal(e.getState().model.routes.find(r=>r.id==='CT1').spec.custom['STEEL-CATALOGUE'],TRAY_CATALOGUE_VERSION);
});
test('UXML brings trays back as trays',()=>{
 const text=serializeEngineeringUxml({model:mixed(),policy:{}}).text,back=hydrateEditableUxml(uxmlToCeg(text,{name:'t'}),'t');
 const e=createRouteEngine({});e.replaceProject(back.project);const facts=m=>m.routes.map(r=>[r.spec.custom['STEEL-MARK'],r.spec.custom['STEEL-SECTION'],r.spec.material,r.nodes.map(n=>[n.x,n.y,n.z])]).sort();
 assert.deepEqual(facts(e.getState().model),facts(mixed()));assert.equal(report(e.getState().model).trays.totals.count,2);
});
test('a drawing line that is steel already can still become a tray, but only once',()=>{
 const line={id:'e1',type:'LINE',geometry:{start:P(0,0,0),end:P(6000,0,0)}},plan=existing=>planSteelFromDrawing([line],{use:'LINES',sheet:'PLAN',mmPerUnit:1,offsetMm:4500,documentId:'d',revision:1,existing,what:'cable tray'}),{routes}=mixed();
 assert.equal(plan([]).members.length,1);const again=plan(routes.slice(2));assert.equal(again.members.length,0);assert.deepEqual([...again.skipped],[['already a cable tray',1]]);
});
