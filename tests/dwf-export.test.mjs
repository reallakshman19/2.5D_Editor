// DWF: every part of the model comes back with its place, size, name, group and properties; what is picked is what is
// written; the lines of real drawings; and the second way, by the rules of a UXML schema, with its report.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {lineAndFrame} from './designer/files.mjs';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {buildMarks} from '../domains/piping/graphic-presentation.js';
import {reviewParts} from '../core/engineering/review-parts.js';
import {shownParts} from '../core/engineering/shown-corners.js';
import {parseProject} from '../core/engineering/project-format.js';
import {OVERLAYS} from '../core/overlays/index.js';
import {markRows,nameBy,solidRows,uxmlIds} from '../js/ui/dwf-export-dialog.js';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {nativeMeasurementUnits} from '../formats/dxf/native-units.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {exportDwf3dFromUxml,normalizeUxmlForDwf} from '../formats/dwf/export-dwf.js';
import {drawingRows} from '../formats/dwf/drawing-rows.js';
import {namesOnce,solidScene,turnBy} from '../formats/dwf/solid-scene.js';
import {writeDwf} from '../formats/dwf/write-dwf.js';
import {extractDwfArchive,parseDwfObjectProperties,parseW3dToScene} from '../js/popups/iso/iso-dwf-reader.js';
const near=(a,b,tol,what='')=>assert.ok(Math.abs(a-b)<=tol,what+' '+a+' is not '+b),read=async bytes=>{const a=await extractDwfArchive(bytes);return {...a,scene:parseW3dToScene(a.w3dBytes,a.xmlText),objects:parseDwfObjectProperties(a.xmlText).comps};};
const {engine}=await lineAndFrame(),model=engine.getState().model,components=[...engine.getDerivedComponents(),...engine.getInlineComponents()],snapshot=await captureSolidContactSnapshot(components,{name:'piping',buildMesh},null,{engineeringModel:model,asShown:true}),parts=reviewParts(shownParts(components),{});
const rowsOf=async(wanted=()=>true,pattern='')=>{const {rows,without}=solidRows({parts,snapshot,wanted,pattern}),geometries=[...snapshot.geometries],marks=await markRows({overlay:OVERLAYS[0],parts:parts.filter(p=>wanted(p)&&OVERLAYS[0].appliesTo(p.c)),geometries,buildMarks,solid:new Set(rows.map(r=>r.id))});return {rows:[...rows,...marks],geometries,without};};
/** The box of a solid straight from the 3D view, in mm with Z up. */
const boxOnScreen=({bodies},geometries)=>{const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(const {geometry,matrix:m} of bodies){const p=geometries[geometry].positions;for(let i=0;i<p.length;i+=3){const q=[0,1,2].map(k=>(m[k]*p[i]+m[k+4]*p[i+1]+m[k+8]*p[i+2]+m[k+12])*1000);[q[0],-q[2],q[1]].forEach((v,k)=>{lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);});}}return [lo,hi];};

test('every part of a line and a frame is in the file, where the 3D view has it',async()=>{
 const {rows,geometries}=await rowsOf(),r=writeDwf({title:'Unit 1',rows,geometries}),{scene,objects,entryNames}=await read(r.bytes);
 assert.equal(components.length,104);assert.deepEqual([r.parts,r.left.length,r.open,scene.instances.length],[104,0,0,104]);assert.equal(new TextDecoder().decode(r.bytes.slice(0,12)),'(DWF V06.01)');assert.ok(entryNames.some(n=>n.endsWith('.w3d')));
 const by=new Map(scene.instances.map(x=>[x.meta.SOURCE_UID,x]));for(const c of components)assert.ok(by.has(c.id),c.type+' '+c.id);
 for(const row of rows){const x=by.get(row.id),[lo,hi]=boxOnScreen(row,geometries);for(let k=0;k<3;k++){near(x.bmin[k],lo[k],.02,row.name);near(x.bmax[k],hi[k],.02,row.name);}}
 assert.deepEqual(scene.lines,['L-100','L-101','L-118','STEEL']);assert.equal(scene.upAxisAuto,'Z');assert.equal(new Set(objects.map(o=>o.Name)).size,104);
 // Pipe to cut, from the properties: also right for the pipe that runs at 45 degrees.
 near(scene.instances.filter(x=>x.comp==='PIPE'&&x.line==='L-101').reduce((s,x)=>s+x.pipe.lengthMm,0),26771,1,'pipe of L-101');
 const elbow=objects.find(o=>o.Type==='ELBOW'&&Math.abs(o.ANGLE-45)<1);assert.equal(elbow.ANGLE,'45','no rest of a calculation');
});

test('only what is picked, down to one fitting',async()=>{
 for(const type of ['VALVE','ELBOW','PIPE','STEEL-MEMBER','SUPPORT']){const id=components.find(c=>c.type===type).id,{rows,geometries}=await rowsOf(p=>p.c.id===id),{scene}=await read(writeDwf({title:'x',rows,geometries}).bytes);assert.deepEqual(scene.instances.map(x=>[x.meta.Type,x.meta.SOURCE_UID]),[[type,id]]);}
 assert.throws(()=>writeDwf({title:'x',rows:[],geometries:[]}),/none of these parts has a solid shape/);
});

test('names, the way up, and parts that are alike',async()=>{
 const pipes=await rowsOf(p=>p.review.discipline==='Piping','{NominalBore}-{Pipeline}');const {scene}=solidScene({title:'t',...pipes}),names=scene.root.children[0].children.flatMap(g=>g.children.map(c=>c.name));
 for(const n of ['150-L-101','150-L-101 #2','100-L-118'])assert.ok(names.includes(n),n);
 assert.equal(nameBy('{NominalBore}-{Pipeline}','C1',{NominalBore:'',Pipeline:'STEEL'}),'C1','a beam has no bore');assert.equal(nameBy('{Name} ({Type})','S-1',{Type:'SUPPORT'}),'S-1 (SUPPORT)');assert.equal(nameBy('','S-1',{}),'S-1');
 // For a viewer 'A/b' and 'a_B' are one name.
 assert.deepEqual(namesOnce({children:[{name:'A/b'},{name:'a_B'},{name:'  '},{name:'A/b'}]}).children.map(c=>c.name),['A/b','a_B #2','Part','A/b #3']);
 const p=(m,v)=>[0,3,6].map(r=>m[r]*v[0]+m[r+1]*v[1]+m[r+2]*v[2]+0);assert.deepEqual(p(turnBy([-90,0,0]),[1,2,3]),[1,3,-2]);assert.deepEqual(p(turnBy([0,0,90]),[1,0,0]),[0,1,0]);
 const steel=await rowsOf(p=>p.review.discipline==='Steel'),z=solidScene({title:'t',...steel}),y=await read(writeDwf({title:'t',...steel,up:'Y'}).bytes);assert.equal(y.scene.upAxisAuto,'Y');near(Math.max(...y.scene.instances.map(x=>x.bmax[1])),8125.7,.1);
 assert.ok(z.scene.prototypes.size<=40,z.scene.prototypes.size+' shapes for 68 members');
});

test('a mirrored body, an open tube, broken numbers and names with special characters',async()=>{
 const box={positions:Float64Array.from([0,0,0,1,0,0,1,1,0,0,1,0,0,0,1,1,0,1,1,1,1,0,1,1]),indices:Uint32Array.from([2,1,0,3,2,0,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7])},n=12,tube={positions:Float64Array.from({length:6*n},(_,i)=>{const k=Math.floor(i/3),a=2*Math.PI*(k%n)/n;return [Math.cos(a),k<n?0:5,Math.sin(a)][i%3];}),indices:Uint32Array.from(Array.from({length:n},(_,i)=>{const j=(i+1)%n;return [i,n+i,j,j,n+i,n+j];}).flat())};
 const at=(x,s=1)=>[s,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1],row=(name,geometry,matrix)=>({id:name,groups:['A & B','<1>'],name,color:'#336699',part:{Type:'SHAPE'},properties:{NOTE:'5 < 6 & "7"'},bodies:[{geometry,matrix}]}),r=solidScene({title:'t',geometries:[box,tube],rows:[row('box',0,at(0)),row('mirrored',0,at(9,-1)),row('tube',1,at(20)),row('nowhere',0,at(NaN))]});
 assert.deepEqual([r.left,r.open,r.parts],[['nowhere'],0,3]);
 for(const {mesh:{positions:p,indices:x},audit} of r.scene.prototypes.values()){let v=0;for(let i=0;i<x.length;i+=3){const [a,b,c]=[0,1,2].map(k=>p.slice(3*x[i+k],3*x[i+k]+3));v+=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);}assert.ok(v>0&&audit.isWatertight,'outside is outside');}
 const file=await read(writeDwf({title:'t',geometries:[box,tube],rows:[row('A "B" <C>',0,at(0))]}).bytes);assert.match(file.xmlText,/value="A &quot;B&quot; &lt;C&gt;"/);
});

test('far from the origin parts keep their size',async()=>{
 const {rows,geometries}=await rowsOf(p=>p.review.name.startsWith('C1 '));rows[0].bodies=rows[0].bodies.map(b=>({...b,matrix:b.matrix.map((v,i)=>i===12?v+500000:v)}));
 const [c]=(await read(writeDwf({title:'t',rows,geometries}).bytes)).scene.instances;near(c.bmax[0]-c.bmin[0],203.6,.05);near(c.bmin[0],5e8-101.8,40);
});

test('the lines of real drawings, in millimetres',async()=>{
 const open=f=>{const s=new CadDocumentSession(),{document,renderModel}=s.loadDxf(readFileSync(new URL('./fixtures/dxf/'+f,import.meta.url),'utf8'),f);return {document,primitives:renderModel.primitives,mmPerUnit:nativeMeasurementUnits(document).mmPerUnit};};
 for(const [f,count,left,width] of [['fid07-visual-fixture.dxf',5,[['text',1]],330],['ocr-inbound-reference-fixture.dxf',12,[],95000],['ocr-valve-isometric-fixture.dxf',101,[],360]]){
  const d=open(f),r=drawingRows(d.primitives,d);assert.deepEqual([r.rows.length,[...r.left]],[count,left],f);const {scene}=await read(writeDwf({title:f,rows:r.rows}).bytes);assert.equal(scene.instances.length,count);
  near(Math.max(...scene.instances.map(x=>x.bmax[0]))-Math.min(...scene.instances.map(x=>x.bmin[0])),width,width/500,f);
 }
 const d=open('fid07-visual-fixture.dxf'),line=d.document.entities.find(e=>e.type==='LINE');assert.deepEqual(drawingRows(d.primitives,{selection:new Set([line.id])}).rows.map(r=>r.id),[line.id]);
});

test('by the rules of a schema: what it does not know is reported, names are unique, a pick is a pick',async()=>{
 const uxml=serializeEngineeringExport('uxml',{model}).text,all=exportDwf3dFromUxml(uxml,{title:'t',treeHoverLabels:{piping:'mark_or_name',steel:'mark_or_name'}}),s=all.reconciliation.summary;
 assert.deepEqual([s.sourceComponentCount,s.exportedSourceCount,s.unexportedCount],[104,72,32]);assert.ok(all.reconciliation.unexportedItems.every(u=>u.reasonCode==='UNKNOWN_SECTION'));
 (function unique(node){const names=(node.children||[]).map(c=>c.name.toLowerCase());assert.equal(new Set(names).size,names.length);node.children?.forEach(unique);})(all.scene.root);assert.equal((await read(all.bytes)).scene.upAxisAuto,'Z');
 const valve=components.find(c=>c.type==='VALVE').id;assert.equal(exportDwf3dFromUxml(uxml,{only:[valve]}).reconciliation.summary.exportedSourceCount,1);assert.throws(()=>exportDwf3dFromUxml(uxml,{only:['nothing']}),/None of the picked parts/);
});

test('by schema: the portal frame with sheet and picture',async()=>{
 const {project}=parseProject(readFileSync(new URL('./fixtures/steel/portal-frame.solidplan',import.meta.url),'utf8')),r=exportDwf3dFromUxml(serializeEngineeringExport('uxml',{model:project.model}).text,{title:'portal-frame',includeThumbnail:true,include2dSheet:true});
 assert.equal(r.reconciliation.summary.unexportedCount,0);const a=await read(r.bytes);assert.ok(a.w3dBytes.byteLength>200);assert.ok(a.entryNames.some(n=>n.endsWith('.w2d')));assert.ok(a.entryNames.some(n=>n.endsWith('_thumbnail.png')));assert.equal(a.scene.warnings.length,0);assert.equal(a.scene.instances.length,r.reconciliation.summary.exportedNodeCount);
});

test('by schema: R22 with simple valves, Y up and names by a pattern',async()=>{
 const xml=gunzipSync(readFileSync(new URL('./fixtures/pr41-benchmark/R22-final.uxml.gz',import.meta.url))).toString('utf8'),r=exportDwf3dFromUxml(xml,{title:'R22',supportRenderMode:'symbolic',orientation:{preset:'zUpToYUp',rotationDeg:[0,0,0],pivot:'origin'},treeHoverLabels:{piping:'custom',pipingTemplate:'{NominalBore}-{Pipeline}',support:'name_and_type'}});
 assert.equal(r.orientationApplied.preset,'zUpToYUp');assert.equal(r.orientationApplied.isIdentity,false);assert.equal(r.reconciliation.summary.exportedSourceCount,20);assert.equal(r.reconciliation.summary.unexportedCount,0);assert.ok(r.warnings.some(w=>/all valves have the simple shape/.test(w)));
 const a=await read(r.bytes);assert.match(a.xmlText,/eCommon:Property/);assert.ok(a.scene.instances.length>=20);assert.equal(a.scene.upAxisAuto,'Y');
});

test('by schema: parts that came from UXML are found under the number of their source',async()=>{
 // Written once, read again as an imported model, and written by schema: now the route numbers differ from the file.
 const text=serializeEngineeringExport('uxml',{model}).text,read1=uxmlToCeg(text),{project}=hydrateEditableUxml({ceg:read1.ceg??read1,components:read1.components??[]},'again');
 const m=project.model,own=(m.routes||[]).flatMap(r=>r.segments.map(s=>'route:'+r.id+':seg:'+s.id)),idOf=uxmlIds(m),written=new Set(normalizeUxmlForDwf(serializeEngineeringExport('uxml',{model:m}).text).components.map(c=>c.id));
 assert.ok(own.length>60&&own.some(id=>!written.has(id)),'the numbers differ');assert.deepEqual(own.filter(id=>!written.has(idOf(id))),[]);assert.equal(uxmlIds(model)('route:a:seg:b'),'route:a:seg:b');
});

test('by schema: a graph from another source, and pipe, support and steel written by hand',async()=>{
 const ceg=JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));assert.equal(exportDwf3dFromUxml(cegToUxmlXml(ceg),{title:'phase08'}).reconciliation.summary.exportedSourceCount,3);
 const item=v=>'<Item data="'+JSON.stringify(v).replaceAll('"','&quot;')+'"/>',at=(id,componentId,role,x,y,z)=>item({id,componentId,role,point:{x,y,z}}),xml='<UXML schemaVersion="uxml-topology-v1"><Units data="'+JSON.stringify({coordinates:'MM',bore:'MM',length:'MM'}).replaceAll('"','&quot;')+'"/><Anchors>'+at('p1_a1','P1','EP1',0,0,500)+at('p1_a2','P1','EP2',2000,0,500)+at('s1_a1','S1','SUPPORT_POINT',1000,0,500)+at('b1_a1','B1','EP1',1000,-800,400)+at('b1_a2','B1','EP2',1000,800,400)+'</Anchors><Components>'
  +item({id:'P1',type:'PIPE',bore:150,pipelineRef:'150-WT-01',anchorIds:['p1_a1','p1_a2']})+item({id:'S1',type:'SUPPORT',name:'SUP-01',pipelineRef:'150-WT-01',rawAttributes:{KIND:'REST'},anchorIds:['s1_a1']})+item({id:'B1',type:'STEEL-MEMBER',name:'B-101',rawAttributes:{'STEEL-SECTION':'UB 150'},anchorIds:['b1_a1','b1_a2']})+'</Components></UXML>';
 assert.equal(normalizeUxmlForDwf(xml).components.length,3);const r=exportDwf3dFromUxml(xml,{title:'three',supportRenderMode:'hybrid',orientation:{preset:'custom',rotationDeg:[0,0,90],pivot:'bounds_center'}});
 assert.deepEqual([r.reconciliation.summary.exportedSourceCount,r.reconciliation.summary.unexportedCount],[3,0]);assert.ok((await read(r.bytes)).scene.instances.length>=3);
});

test('the neighbours of a part do not depend on where the parts are, and a part without a place has none',async()=>{
 const {finalizeIsoScene}=await import('../js/popups/iso/iso-scene-ingest.js'),part=(x,y=0)=>({line:'L',comp:'PIPE',ext:[10,10,10],bmin:[x,y,0],bmax:[x+10,y+10,10]}),adj=finalizeIsoScene('t',[part(100),part(0),part(30),part(60),part(NaN),part(80)]).adj.map(s=>[...s]);
 assert.deepEqual(adj,[[5],[2],[1,3],[2,5],[],[0,3]]);
});
