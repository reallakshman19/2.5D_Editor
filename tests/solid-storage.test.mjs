// Shapes and placed files in projects and in the exchange formats.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createProject,serializeProject,parseProject,projectChangeSet} from '../core/engineering/project-format.js';
import {binaryGlbReference} from '../core/engineering/glb-reference.js';
import {objectFileId,usedObjectFiles,validObjectFile} from '../core/engineering/object-files.js';
import {placedRecord} from '../core/engineering/placed-object.js';
import {shapeRecord,wallGeometry,shapeSolid} from '../core/engineering/shape-solid.js';
import {buildEngineeringExportGraph,serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
import {inventoryIncludes} from '../core/engineering/inventory-occurrences.js';
const P=(x,y,z=0)=>({x,y,z});
/** The smallest header a GLB can have, with a different number each time. */
const glb=n=>{const b=new ArrayBuffer(24),v=new DataView(b);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,24,true);v.setUint32(20,n,true);return b;};
const file=async(n,title)=>{const bytes=glb(n);return {...binaryGlbReference(title+'.glb',bytes),id:await objectFileId(bytes),title,sizeMm:[500,450,900],footMm:[0,0,0]};};
const rowsOf=c=>Array.isArray(c)?c:c.changes;
const wall=()=>shapeRecord('shape:w',wallGeometry(P(100,200,300),P(6100,200,300),{heightMm:2700,thicknessMm:150,openings:[{id:'o',kind:'WINDOW',alongMm:1000,widthMm:1500,sillMm:900,heightMm:1250},{id:'p',kind:'WINDOW',alongMm:3500,widthMm:1500,sillMm:900,heightMm:1250}]}),{name:'West wall',material:'Plaster'});

test('a file is kept once, survives saving, and is dropped when nothing shows it any more',async()=>{
 const e=createRouteEngine(),chair=await file(1,'Chair'),lamp=await file(2,'Lamp');assert.ok(validObjectFile(chair));
 e.addObjectFiles([chair,lamp]);e.addObjectFiles([chair]);assert.equal(e.getState().model.objectFiles.length,2);
 e.execute(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'add',components:[1,2,3].map(i=>placedRecord('object:'+i,chair,P(i*1000,0))).concat(wall())}));
 const text=serializeProject(createProject(e.getState())),{project,warnings}=parseProject(text);assert.deepEqual(warnings,[]);
 assert.deepEqual(project.model.objectFiles.map(f=>f.id),[chair.id]);assert.equal(text.split(Buffer.from(chair.bytes).toString('base64')).length,2,'the bytes are in the file once');
 const again=createRouteEngine();again.replaceProject(project);const f=again.getState().model.objectFiles[0];assert.ok(f.bytes instanceof ArrayBuffer);assert.deepEqual(new Uint8Array(f.bytes),new Uint8Array(chair.bytes));assert.equal(await objectFileId(f.bytes),chair.id);
 assert.deepEqual(again.getInlineComponents(),e.getInlineComponents());
 // Undo can still bring back a deleted chair, so its file stays for as long.
 e.execute(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'delete',ids:['object:1','object:2','object:3']}));assert.equal(usedObjectFiles(e.getState().model,e.getState().history).length,1);assert.equal(usedObjectFiles(e.getState().model,null).length,0);
 e.undo();assert.equal(e.getInlineComponents().length,4);
});
test('the automatic copy in the browser stores every file as its own record',async()=>{
 const e=createRouteEngine(),before=e.getState(),chair=await file(1,'Chair');e.addObjectFiles([chair]);e.execute(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'add',components:[placedRecord('object:1',chair,P(0,0))]}));
 const changes=projectChangeSet(before.model,e.getState().model),rows=rowsOf(changes).filter(c=>c?.kind==='objectFile');assert.equal(rows.length,1);assert.equal(rows[0].value,e.getState().model.objectFiles[0]);
 const next=e.getState();e.execute(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'translate',ids:['object:1'],delta:P(1,0)}));const later=rowsOf(projectChangeSet(next.model,e.getState().model));assert.equal(later.filter(c=>c?.kind==='objectFile').length,0,'moving an object does not store the file again');
 assert.ok(later.every(c=>!JSON.stringify(c.value??null).includes('"bytes"')));
});
test('a project whose file is damaged or missing still opens, and says so',async()=>{
 const chair=await file(1,'Chair'),e=createRouteEngine();e.addObjectFiles([chair]);e.execute(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'add',components:[placedRecord('object:1',chair,P(0,0))]}));
 const raw=JSON.parse(serializeProject(createProject(e.getState())));raw.model.objectFiles[0].sizeMm='x';const {project,warnings}=parseProject(JSON.stringify(raw));assert.equal(project.model.components.length,1);assert.equal(warnings.length,2);assert.match(warnings.join(' '),/left out.*shown as a box/);
});
test('walls go to UXML and PCF with every value, and to DXF as closed solids',()=>{
 const c=wall(),snapshot={model:{routes:[],components:[c],guides:[]}},graph=buildEngineeringExportGraph(snapshot),back=uxmlToCeg(cegToUxmlXml(graph),{idNamespace:'in'}).components[0];
 assert.equal(back.type,'SHAPE');assert.deepEqual(back.geometry.openings,c.geometry.openings);assert.equal(back.attributes.NAME,'West wall');assert.equal(shapeSolid(back).volumeMm3,shapeSolid(c).volumeMm3);
 const mesh=DxfDocumentParser.parse(serializeEngineeringExport('dxf',snapshot).text).entities.find(x=>x.type==='MESH');assert.equal(mesh.geometry.vertices.length,shapeSolid(c).positions.length/3);assert.deepEqual([Math.min(...mesh.geometry.vertices.map(v=>v.x)),Math.max(...mesh.geometry.vertices.map(v=>v.z))],[100,3000]);
 const pcf=serializeEngineeringExport('pcf',snapshot);assert.match(pcf.text,/ENGINEERING-COMPONENT-TYPE SHAPE/);assert.match(pcf.warnings.join(' '),/will not show it/);
 assert.equal(inventoryIncludes(c),false);
});
