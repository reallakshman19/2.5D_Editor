import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {flangedAssemblyLayout} from '../core/engineering/catalogue-assembly-layout.js';
import {flangedValveEnd,matingCatalogueRows,planCatalogueJoint,planFlangedValveAssembly} from '../core/engineering/catalogue-assembly-plan.js';
import {endFittingChoices,endFittingLength,endFittingPayload} from '../core/engineering/end-fitting-catalogue.js';
import {END_FITTING_KINDS} from '../core/engineering/end-fitting.js';
import {inventoryCsv} from '../formats/engineering/export-mto-csv.js';
import {serializeEngineeringPcf} from '../formats/engineering/export-pcf.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const library=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url)))});
const [valves,flanges,gaskets,fittings]=await Promise.all(['VALVE','FLANGE','GASKET','FITTING'].map(f=>library.loadFamily(f)));
const pt=(x,y=0,z=0)=>({x,y,z});
const gasketFor=r=>matingCatalogueRows(r,gaskets,'GASKET').find(g=>g.gasketOdMm>g.gasketBoreMm);
const valve=valves.find(v=>flangedValveEnd(v)&&v.faceToFaceMm>0&&v.size==='100'&&v.rating==='150'&&v.facing==='RF');
const wn=matingCatalogueRows(valve,flanges,'FLANGE').find(f=>f.subtype==='WN'&&f.length>0),gasket=gasketFor(valve);
async function insert(e,assembly,id='A',y=0){
 const rid=e.createPolyline([pt(0,y),pt(10000,y)],{size:'100',odMm:114.3,wallThicknessMm:6.02,pipeline:'L-1'}),r=e.getRoutes().find(r=>r.id===rid);
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{id,component:'VALVE',routeId:rid,segmentId:r.segments[0].id,stationMm:5000,assembly})]);
 const after=e.getRoutes().find(r=>r.id===rid);assert.ok(after.engineering.length,'assembly placed');return after;
}
const boltRows=inv=>[...inv.occurrences()].filter(r=>r.type==='BOLT');

test('DEF-005 plans carry one bolt set per joint from the flange source record',()=>{
 // Class 150 NPS 4: eight 5/8 in bolts (ASME B16.5).
 const p=planFlangedValveAssembly(valve,wn,gasket,3.2);
 assert.equal(p.compatibleSelection,true,p.warnings.join('; '));assert.equal(p.boltSets.length,2);
 assert.deepEqual(p.boltSets.map(b=>[b.gasketRole,b.quantity,b.diameterMm,b.sizeUnc,b.lengthMm]),[['INLET_GASKET',8,16,'5/8',null],['OUTLET_GASKET',8,16,'5/8',null]]);
 const pair=planCatalogueJoint({kind:'FLANGE_PAIR',flange:wn,gasket,installedGasketMm:3.2});assert.equal(pair.boltSets.length,1);
 const layout=flangedAssemblyLayout({valve,flange:wn,gasket,installedGasketMm:3.2,assemblyId:'A',stationMm:5000,a:pt(0),b:pt(10000)});
 assert.equal(layout.boltSets.length,2);assert.equal(layout.parts.length,5);assert.match(layout.warnings.join('; '),/Bolt length is not in the catalogue source/);
 assert.equal(planCatalogueJoint({kind:'FLANGE_PAIR',flange:{...wn,rating:'300'},gasket,installedGasketMm:3.2}).boltSets.length,0);
});
test('DEF-005 MTO and PCF list the same bolt sets, and they follow the assembly through undo and reopening',async()=>{
 const e=createRouteEngine();
 try{
  const inv=new EngineeringInventory();
  await insert(e,{valve,flange:wn,gasket,installedGasketMm:3.2});await insert(e,{kind:'FLANGE_PAIR',flange:wn,gasket,installedGasketMm:3.2},'P',2000);
  for(const r of e.getRoutes())inv.updateRoute(r);
  const rows=boltRows(inv);assert.equal(rows.length,3);assert.equal(new Set(rows.map(r=>r.occurrenceId)).size,3);
  assert.equal([...inv.occurrences()].filter(r=>r.type==='GASKET').length,3);
  const group=inv.result().physicalRows.filter(r=>r.type==='BOLT');
  assert.equal(group.length,1);assert.deepEqual([group[0].count,group[0].boltsPerSet,group[0].boltDiaMm,group[0].boltSizeUnc,group[0].boltLengthMm,group[0].size],[3,8,16,'5/8',null,'100']);
  assert.match(inventoryCsv(inv.result()),/"Bolts per set","Bolt diameter \(mm\)","Bolt size \(UNC\)","Bolt length \(mm\)"/);
  const pcf=serializeEngineeringPcf({model:e.getState().model});
  const blocks=pcf.text.split(/\n(?=\S)/).filter(b=>/^BOLT\s*(\n|$)/.test(b));
  assert.equal(blocks.length,3);
  for(const b of blocks){assert.match(b,/BOLT-DIA\s+16\b/);assert.match(b,/BOLT-QUANTITY\s+8\b/);assert.match(b,/CO-ORDS/);assert.doesNotMatch(b,/BOLT-LENGTH/);}
  assert.match(pcf.text,/UNITS-BOLT-DIA\s+MM/);
  const reopened=parseProject(serializeProject(createProject(e.getState()))).project,again=new EngineeringInventory();
  for(const r of reopened.model.routes)again.updateRoute(r);assert.deepEqual(boltRows(again),rows);
  await e.undoAsync();const undone=new EngineeringInventory();for(const r of e.getRoutes())undone.updateRoute(r);assert.equal(boltRows(undone).length,2);
 }finally{e.dispose();}
});
test('DEF-005 incremental MTO equals a fresh count after an assembly is moved, edited and removed',async()=>{
 const e=createRouteEngine();
 try{
  const inv=new EngineeringInventory(),fresh=()=>{const i=new EngineeringInventory();for(const r of e.getRoutes())i.updateRoute(r);const {work,...out}=i.result();return out;};
  const check=label=>{for(const r of e.getRoutes())inv.updateRoute(r);const {work,...out}=inv.result();assert.deepEqual(out.physicalRows.map(r=>[r.type,r.count,r.boltsPerSet]),fresh().physicalRows.map(r=>[r.type,r.count,r.boltsPerSet]),label);};
  const r=await insert(e,{valve,flange:wn,gasket,installedGasketMm:3.2});check('insert');
  e.moveNode(r.id,r.nodes[0].id,{dx:0,dy:50,dz:0});check('move');
  await e.executeAsync(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:r.id,id:'A:INLET_FLANGE',key:'dryMassKg',value:7}));check('edit');
  await e.undoAsync();check('undo');assert.ok(inv.result().work.deltaRoutes>0,'the incremental path was used');
 }finally{e.dispose();}
});

test('DEF-007 slip-on and socket-weld flanges are accepted; a missing length must be typed',async()=>{
 const so=flanges.find(f=>f.subtype==='SO'&&f.size==='100'&&f.rating==='600'&&f.facing==='RF'),g=gasketFor(so),joint={kind:'FLANGE_PAIR',flange:so,gasket:g,installedGasketMm:3};
 assert.ok(so&&g);assert.equal(so.flangeBoreMm,116.8);
 const open=planCatalogueJoint(joint);assert.equal(open.compatibleSelection,false);assert.match(open.warnings.join('; '),/slip-on flange installed length/);
 const args={...joint,assemblyId:'S',stationMm:5000,a:pt(0),b:pt(10000)};
 const layout=flangedAssemblyLayout({...args,flangeDimensions:{length:54}});assert.equal(layout.parts.length,3);assert.equal(layout.totalLengthMm,111);assert.equal(layout.parts[0].payload.catalogueOverrides.length,54);
 const sw={...so,id:'X',subtype:'SW',length:60};assert.equal(planCatalogueJoint({...joint,flange:sw}).compatibleSelection,true);
 assert.equal(planFlangedValveAssembly({...valve,rating:so.rating},{...so,length:54},g,3).compatibleSelection,true);
 // Not a pipe-attached mating flange, and a weld-neck length stays under catalogue authority.
 for(const subtype of ['BLIND','LJ',''])assert.equal(planCatalogueJoint({...joint,flange:{...so,subtype,length:54}}).compatibleSelection,false,subtype);
 assert.equal(flangedAssemblyLayout({valve,flange:{...wn,length:null},gasket,installedGasketMm:3,assemblyId:'W',stationMm:5000,a:pt(0),b:pt(10000),flangeDimensions:{length:50}}).parts.length,0);
 const e=createRouteEngine();
 try{const r=await insert(e,{...joint,flangeDimensions:{length:54}},'S');assert.equal(r.engineering.length,3);const inv=new EngineeringInventory();inv.updateRoute(r);assert.equal(boltRows(inv).length,1);}finally{e.dispose();}
});

test('DEF-008 end fittings resolve from the pinned catalogue for every class, not a class 150 table',()=>{
 assert.ok(END_FITTING_KINDS.includes('PLUG'));
 const source=id=>flanges.find(f=>f.id===id);
 for(const rating of ['150','300','600'])for(const [kind,subtype] of [['BLIND',''],['FLANGE','WN']]){
  const c=endFittingChoices(kind,subtype,flanges,{size:'DN100',rating,facing:'RF'});
  assert.ok(c.selected,kind+rating);assert.equal(c.selected.rating,rating);assert.equal(c.lengthMm,source(c.selected.id).length);
 }
 const cap=endFittingChoices('CAP','',fittings,{size:'NPS8',schedule:'SCH 40'});assert.equal(cap.selected.endType,'BW');assert.equal(cap.selected.schedule,'40');assert.equal(cap.lengthMm,cap.selected.length);
 assert.equal(endFittingChoices('BLIND','',flanges,{size:'DN100'}).lengthMm,null,'no class: nothing assumed');
 const so=endFittingChoices('FLANGE','SO',flanges,{size:'DN100',rating:'600',facing:'RF'});assert.equal(so.candidates.length,1);assert.equal(so.lengthMm,null);
 const plugs=endFittingChoices('PLUG','',fittings,{size:'DN25'});assert.equal(plugs.candidates.length,6);assert.ok(plugs.candidates.every(r=>endFittingLength(r)>0));
 const round=plugs.candidates.find(r=>r.subtype==='ROUND_HEAD_PLUG');assert.equal(round.endFittingLengthBasis,'HEAD');
});
test('DEF-008 a catalogue plug and blind close the end with source trace; a typed length is an override',async()=>{
 const e=createRouteEngine();
 try{
  const place=async(size,kind,row,length,y)=>{
   const id=e.createPolyline([pt(0,y),pt(3000,y)],{size}),r=e.getRoutes().find(r=>r.id===id);
   await e.executeAsync({type:'INSERT_PIPE_ATTACHMENT',payload:{...endFittingPayload(kind,'',row,length),routeId:id,segmentId:r.segments[0].id,nodeId:r.nodes.at(-1).id},meta:{source:'end-fitting'}});
   return e.getRoutes().find(r=>r.id===id).engineering[0];
  };
  const plug=endFittingChoices('PLUG','',fittings,{size:'DN25'}).candidates.find(r=>r.subtype==='HEX_HEAD_PLUG'),p=await place('DN25','PLUG',plug,endFittingLength(plug),0);
  assert.equal(p.type,'CAP');assert.equal(p.payload.subtype,'HEX_HEAD_PLUG');assert.equal(p.payload.catalogueRecordId,plug.id);assert.equal(p.closure.kind,'END_CAP');
  const blind=endFittingChoices('BLIND','',flanges,{size:'DN100',rating:'300',facing:'RF'}).selected,b=await place('DN100','BLIND',blind,40,1000);
  assert.equal(b.payload.catalogueRecordId,blind.id);assert.equal(b.payload.catalogueOverrides.length,40);assert.equal(b.payload.catalogueFieldSources.length,undefined);
 }finally{e.dispose();}
});
