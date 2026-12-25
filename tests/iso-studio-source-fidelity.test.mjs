import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {executeMacro} from '../macro/macro-engine.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {captureEditorSelectionToIsoScene,finalizeIsoScene,makeIsoInstance,parseDxfTextToScene} from '../js/popups/iso/iso-scene-ingest.js';
import {DEFAULT_PAGE_STYLE,northDirection} from '../js/popups/iso/iso-hlr-math.js';
import {buildMtoRows,mtoWeightTotal} from '../js/popups/iso/iso-annotations.js';
import {buildActiveSheetMtoCsv,buildActiveSheetSvg} from '../js/popups/iso/iso-layout-export.js';
import {createInitialIsoState} from '../js/popups/iso/iso-studio-app.js';

const dxf=(entities,insunits)=>['0','SECTION','2','HEADER',...(insunits==null?[]:['9','$INSUNITS','70',String(insunits)]),'0','ENDSEC','0','SECTION','2','ENTITIES',...entities.flat().map(String),'0','ENDSEC','0','EOF'].join('\n');
const line=(layer,a,b,flat=false)=>['0','LINE','8',layer,'10',a[0],'20',a[1],...(flat?[]:['30',a[2]]),'11',b[0],'21',b[1],...(flat?[]:['31',b[2]])];
const rows=scene=>buildMtoRows(scene,null,DEFAULT_PAGE_STYLE,Object.fromEntries(scene.lines.map(l=>[l,true])));
const box=(id,comp,min,max)=>makeIsoInstance(id,'L_'+comp,'L',comp,[0,0,0],new Float64Array(),new Float32Array(),new Uint32Array(),new Uint32Array(),min,max,null,null);

test('the editor\'s own DXF opens upright and its centrelines are not billed as pipe',()=>{
 const engine=createRouteEngine();
 try{
  executeMacro('POLYLINE 0,0,0 3000,0,0 3000,2000,0 3000,2000,1500 OD=168.3 WT=7.11 PIPELINE=P-100',{getRouteEngine:()=>engine});
  for(const asShown of [false,true]){
   const {text}=serializeEngineeringExport('dxf',{asShown,sourceComponents:engine.getDerivedComponents(),model:engine.getState().model});
   const scene=parseDxfTextToScene(text,'P-100.dxf');
   assert.equal(scene.upAxisAuto,'Z');assert.deepEqual(scene.lines,['P-100']);
   assert.equal(rows(scene).filter(r=>/PIPE/.test(r.desc)).length,0,'6.5 m of pipe was listed as 13-14 m');
   assert.ok(scene.warnings.some(w=>/not counted/i.test(w)),scene.warnings.join());
   const drawn=scene.instances.map(i=>[...i.skel.p0,...i.skel.p1].join());assert.equal(new Set(drawn).size,drawn.length,'the same line is drawn once');
  }
 }finally{engine.dispose();}
});
test('DXF drawing units are converted, and an unstated or unknown unit is said to be read as mm',()=>{
 const pipe=unit=>parseDxfTextToScene(dxf([line('P1_PIPE',[0,0,0],[2,0,0])],unit),'u.dxf');
 assert.ok(Math.abs(pipe(6).instances[0].pipe.lengthMm-2000)<1e-9);assert.ok(Math.abs(pipe(1).instances[0].pipe.lengthMm-50.8)<1e-9);assert.ok(Math.abs(pipe(2).instances[0].pipe.lengthMm-609.6)<1e-9);
 assert.equal(pipe(4).instances[0].pipe.lengthMm,2);assert.equal(pipe(4).warnings.length,0);
 assert.ok(pipe(null).warnings.some(w=>/mm/.test(w)));assert.ok(pipe(99).warnings.some(w=>/99/.test(w)));
});
test('flat DXF lines without Z and the last entity in the section are both kept',()=>{
 const scene=parseDxfTextToScene(dxf([line('P1_PIPE',[0,0],[1500,0],true),line('P1_PIPE',[1500,0],[1500,900],true)],4),'flat.dxf');
 assert.deepEqual(scene.instances.map(i=>i.pipe.lengthMm),[1500,900]);
});
test('entities ISO Studio cannot draw are named, not dropped in silence',()=>{
 const scene=parseDxfTextToScene(dxf([line('P1_PIPE',[0,0,0],[900,0,0]),['0','CIRCLE','8','P1','10','0','20','0','40','5'],['0','CIRCLE','8','P1','10','9','20','0','40','5'],['0','TEXT','8','P1','1','x']],4),'mix.dxf');
 assert.ok(scene.warnings.some(w=>/2 CIRCLE/.test(w)&&!/TEXT/.test(w)),scene.warnings.join());
});
test('up axis: a valve lying in a north-south run is no evidence, a tall rest is',()=>{
 assert.equal(finalizeIsoScene('v',[box(0,'VALVE',[0,0,0],[100,600,100])]).upAxisAuto,'Z');
 assert.equal(finalizeIsoScene('r',[box(0,'REST',[0,0,0],[100,600,100])]).upAxisAuto,'Y');
 assert.equal(finalizeIsoScene('z',[box(0,'REST',[0,0,0],[100,100,600])]).upAxisAuto,'Z');
});
test('the north arrow stays level for either up axis',()=>{
 assert.deepEqual(northDirection('Y'),[0,0,-1]);assert.deepEqual(northDirection('Z'),[0,1,0]);
});
test('editor supports keep the kind the user gave them',()=>{
 const geometry={positions:new Float32Array([0,0,0,.1,0,0,.1,.1,0,0,0,.1]),indices:new Uint16Array([0,1,2,0,1,3,1,2,3,0,2,3])},matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const kinds={GUIDE:['GUIDE','GUIDE'],ANCHOR:['ANCHOR','ANCHOR'],LINESTOP:['LINE_STOP','LINESTOP'],'LINE STOP':['LINE_STOP','LINESTOP'],SPRING:['SPRING_CAN','SPRING'],REST:['REST','REST'],'SPECIAL-7':['SUPPORT','SPECIAL-7']};
 for(const [kind,[comp,label]] of Object.entries(kinds)){
  const scene=captureEditorSelectionToIsoScene({components:[{id:'S1',type:'SUPPORT',attributes:{'SUPPORT-KIND':kind,'PIPELINE-REFERENCE':'P-100'},geometry:{}}],snapshot:{geometries:[geometry],entities:[{id:'S1',ownerId:'S1',type:'SUPPORT',parts:[{geometry:0,matrix}]}]}});
  assert.equal(scene.instances[0].comp,comp,kind);assert.equal(scene.instances[0].meta.SupportKind,label,kind);assert.equal(scene.instances[0].meta.Type,'SUPPORT');
 }
 const unknown=captureEditorSelectionToIsoScene({components:[{id:'S1',type:'SUPPORT',attributes:{},geometry:{}}],snapshot:{geometries:[geometry],entities:[{id:'S1',ownerId:'S1',type:'SUPPORT',parts:[{geometry:0,matrix}]}]}});
 assert.equal(unknown.instances[0].comp,'SUPPORT','an unstated kind is not called a rest');
});
const mesh=layer=>{
 const v=[[0,0,0],[1200,0,0],[1200,80,0],[0,80,0],[0,0,80],[1200,0,80],[1200,80,80],[0,80,80]],f=[[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]].flatMap(x=>[4,...x]);
 return ['0','MESH','8',layer,'100','AcDbSubDMesh','92',8,...v.flatMap(p=>['10',p[0],'20',p[1],'30',p[2]]),'93',f.length,...f.flatMap(n=>['90',n])];
};
test('a solid on a layer that names no component is listed as unclassified, never as pipe metres',()=>{
 for(const layer of ['0','P-100']){
  const scene=parseDxfTextToScene(dxf([mesh(layer)],4),'m.dxf');
  assert.deepEqual(rows(scene).map(r=>[r.desc,r.qty]),[['UNCLASSIFIED','1']],layer);assert.ok(scene.warnings.some(w=>/unclassified/i.test(w)));
 }
 assert.equal(parseDxfTextToScene(dxf([mesh('P-100_PIPE')],4),'m.dxf').instances[0].comp,'PIPE');
});
test('solid-line sheets draw every part, also one without a line symbol',()=>{
 const scene=parseDxfTextToScene(dxf([mesh('P-100_VALVE')],4),'v.dxf'),state=createInitialIsoState();
 Object.assign(state,{sheets:[{id:'s',title:'S',subtitle:'',focusLine:'ALL',includeIds:null,overrides:{pipeRepMode:'solid_line',showLineLabels:false,mtoPos:'off'},panX:0,panY:0,zoomMul:1,labelOffsets:{},continuations:[]}],lineVisible:{'P-100':true},compVisible:{VALVE:true},compColors:{VALVE:'#d13030'}});
 assert.match(buildActiveSheetSvg(scene,new Map(),state),/<path d="M/);
});
test('an unknown weight is stated as unknown, never added up as zero, and no design code is made up',()=>{
 const item=(wtVal,wtOpen)=>({kind:'item',wtVal,wtOpen});
 assert.equal(mtoWeightTotal([item(0,true),item(0,true)]).text,'NOT STATED');
 assert.equal(mtoWeightTotal([item(12.34,false),item(0,true)]).text,'12.3 kg + 1 NOT STATED');
 assert.equal(mtoWeightTotal([item(12.34,false)]).text,'12.3 kg');
 const scene=parseDxfTextToScene(dxf([mesh('P-100_VALVE')],4),'v.dxf'),state=createInitialIsoState();
 Object.assign(state,{sheets:[{id:'s',title:'S',subtitle:'',focusLine:'ALL',includeIds:null,overrides:{},panX:0,panY:0,zoomMul:1,labelOffsets:{},continuations:[]}],lineVisible:{'P-100':true},compVisible:{VALVE:true},compColors:{VALVE:'#d13030'}});
 const svg=buildActiveSheetSvg(scene,new Map(),state);
 assert.match(svg,/TOTAL WEIGHT/);assert.doesNotMatch(svg,/0\.0 kg/);assert.match(svg,/SPEC: NOT STATED/);
 assert.match(buildActiveSheetMtoCsv(scene,state),/"TOTAL WEIGHT \(kg\)","NOT STATED"/);
});
