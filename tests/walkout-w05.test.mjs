import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DxfDocumentParser as P} from '../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../formats/dxf/writer/dxf-document-writer.js';
import {EditInsertAttributesCommand,CreateAttributeDefinitionCommand,CommandHistory} from '../core/commands/cad/index.js';
import {createCadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {CadOcrConvertController} from '../js/renderer/cad-ocr-convert-controller.js';
import {prepareModelUXML} from '../formats/uxml/ceg-uxml-bridge.js';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {DxfEntity} from '../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../core/commands/cad/index.js';
import {placedAttributeSpec} from '../core/commands/cad/edit-commands/instantiate-owned-attribute.js';
import {affinePoint,ocsAffine} from '../geometry/cad/affine3d.js';
const rack='test/benchmark-piping-rack.dxf';
const dxf=({duplicate=false,constant=false,existing=false,noDefinition=false}={})=>{
 const def=(h,flags)=>[0,'ATTDEF',5,h,8,'0',10,12,20,23,30,0,40,2,1,'DEFAULT',3,'Tag prompt',2,'TAG',70,flags];
 const insert=(h,x,y)=>[0,'INSERT',5,h,8,'0',2,'B',10,x,20,y,30,0,41,2,42,3,43,1,50,90];
 return [0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'10',8,'0',2,'B',70,noDefinition?0:2,10,10,20,20,30,0,...(noDefinition?[0,'LINE',5,'11',8,'0',10,10,20,20,30,0,11,20,21,20,31,0]:def('11',constant?2:0)),...(duplicate?def('13',0):[]),0,'ENDBLK',5,'12',8,'0',0,'ENDSEC',0,'SECTION',2,'ENTITIES',...insert('A1',100,200),...(existing?[66,1,0,'ATTRIB',5,'A2',330,'A1',8,'0',10,91,20,204,30,0,40,6,1,'OLD',2,'TAG',70,0,0,'SEQEND',5,'A3',330,'A1',8,'0']:[]),...insert('B1',400,500),0,'ENDSEC',0,'EOF',''].join('\n');
};
const near=(p,q)=>assert.ok(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<1e-9,JSON.stringify({p,q}));
test('F14 actual rack OCR no-op exits, preserves bytes/revision/selection/history',async()=>{
 const s=createCadDocumentSession();s.loadDxf(new Uint8Array(readFileSync(rack)),rack);const c=new CadOcrConvertController({cadSession:s,workerFactory:null});
 try{const doc=s.document,bytes=W.writeBytes(doc),revision=doc.revision,undo=s.commandHistory.canUndo,ids=s.selectionManager.getIds();c.activate({scope:'all'});const res=await c.applyConversion();assert.equal(res.ok,true);assert.equal(res.noChange,true);assert.equal(c.activeTool,null);assert.deepEqual(W.writeBytes(doc),bytes);assert.equal(doc.revision,revision);assert.equal(s.commandHistory.canUndo,undo);assert.deepEqual(s.selectionManager.getIds(),ids);}
 finally{c.destroy();s.clear();}
});
test('F14 actual parsed nonuniform rotated INSERT inherits ATTDEF basis, stable owner sequence, undo and redo',()=>{
 const doc=P.parse(dxf()),h=new CommandHistory(),root=doc.entities[0],other=doc.entities[1],def=doc.getBlock('B').entities[0];
 h.execute(new EditInsertAttributesCommand(root.id,{TAG:'AUTHORED'}),doc);
 const attr=root.attributes.attribs[0],handle=attr.handle,seq=root.source.seqendHandle,bytes=W.writeBytes(doc),q=P.parse(bytes);
 assert.equal(attr.ownerHandle,root.handle);assert.equal(attr.attributes.text,'AUTHORED');near(affinePoint(attr.geometry.insertionPoint,ocsAffine(attr.geometry.extrusion)),{x:91,y:204,z:0});
 assert.ok(Math.abs(attr.attributes.height-6)<1e-9);assert.ok(Math.abs(attr.attributes.widthFactor-2/3)<1e-9);assert.ok(Math.abs(attr.attributes.rotation-90)<1e-9);
 assert.equal(other.attributes.attribs.length,0);assert.equal(def.attributes.text,'DEFAULT');
 assert.equal(q.entities[0].attributes.attribs[0].handle,handle);assert.equal(q.entities[0].attributes.attribs[0].attributes.text,'AUTHORED');assert.equal(q.entities[1].attributes.attribs.length,0);
 h.undo(doc);assert.equal(root.attributes.attribs.length,0);assert.equal(root.source.seqendHandle,undefined);assert.ok(!doc.getEntity(attr.id));
 h.redo(doc);assert.equal(root.attributes.attribs[0].handle,handle);assert.equal(root.source.seqendHandle,seq);assert.deepEqual(W.writeBytes(doc),bytes);
});
test('F14 existing owned value remains the same record; unrelated instances and definition unchanged',()=>{
 const doc=P.parse(dxf({existing:true})),h=new CommandHistory(),root=doc.entities[0];h.execute(new EditInsertAttributesCommand(root.id,{TAG:'UPDATED'}),doc);assert.equal(root.attributes.attribs.length,1);assert.equal(root.attributes.attribs[0].handle,'A2');assert.equal(root.attributes.attribs[0].attributes.text,'UPDATED');assert.equal(doc.entities[1].attributes.attribs.length,0);h.undo(doc);assert.equal(root.attributes.attribs[0].attributes.text,'OLD');
});
test('F14 missing definition, ambiguous tag and constant definition preserve original bytes and history',()=>{
 for(const [options,tag,pattern] of [[{},'UNDEFINED',/No ATTDEF/],[{duplicate:true},'TAG',/Ambiguous ATTDEF/],[{constant:true},'TAG',/Constant ATTDEF/]]){
  const doc=P.parse(dxf(options)),h=new CommandHistory(),before=W.writeBytes(doc),revision=doc.revision;assert.throws(()=>h.execute(new EditInsertAttributesCommand(doc.entities[0].id,{[tag]:'VALUE'}),doc),pattern);assert.deepEqual(W.writeBytes(doc),before);assert.equal(doc.revision,revision);assert.equal(h.canUndo,false);
 }
});
test('F14 reflected INSERT keeps placed text orientation in independent WCS basis',()=>{
 const doc=P.parse(dxf()),root=doc.entities[0],block=doc.getBlock('B'),def=block.entities[0];root.geometry.scale.x=-2;
 const spec=placedAttributeSpec(root,def,block,'A'),basis=ocsAffine(spec.geometry.extrusion);near(affinePoint(spec.geometry.insertionPoint,basis),{x:91,y:196,z:0});near(spec.geometry.extrusion,{x:0,y:0,z:-1});assert.equal(spec.attributes.height,6);
});
test('F15 actual rack recognized piping export and geometry-only native drawing preserve separate semantics',()=>{
 const doc=P.parse(new Uint8Array(readFileSync(rack))),before=W.writeBytes(doc);const rackResult=prepareModelUXML({cadDoc:doc,sourceName:rack});assert.equal(rackResult.ok,true);assert.ok(rackResult.projectedCount>0);assert.ok(cegToUxmlXml(rackResult.graph).length>100);assert.deepEqual(W.writeBytes(doc),before);
 const session=createCadDocumentSession();try{session.createBlankDocument('geometry-only.dxf');session.executeCommand(new AddEntityCommand(new DxfEntity({type:'LINE',layerId:'0',geometry:{start:{x:0,y:0,z:0},end:{x:1000,y:250,z:100}}})));const d=session.document,source=W.writeBytes(d),r=prepareModelUXML({cadDoc:d,cegGraph:rackResult.graph,sourceName:'geometry-only'});assert.equal(r.ok,false);assert.equal(r.kind,'warning');assert.deepEqual(r.alternatives,['DXF','GLB']);assert.deepEqual(W.writeBytes(d),source);}finally{session.clear();}
});

const authored={blockName:'B',tag:'NEW_TAG',position:{x:12,y:23,z:0},height:2,rotation:0,text:'DEFAULT',prompt:'Explicit source tag',styleName:'STANDARD',layerId:'0'};
test('F14 explicit shared ATTDEF authoring, actual native roundtrip, instance custody, history and worker codec',async()=>{
 const doc=P.parse(dxf({noDefinition:true})),h=new CommandHistory(),root=doc.entities[0],other=doc.entities[1],before=W.writeBytes(doc),prior=doc.getBlock('B');const {encodeCommand,decodeCommand}=await import('../runtime/cad/session-command-codec.js');
 h.execute(decodeCommand(encodeCommand(new CreateAttributeDefinitionCommand(root.id,authored))),doc);const block=doc.getBlock('B'),def=block.entities.at(-1),first=W.writeBytes(doc);assert.notEqual(block,prior);assert.equal(block.flags&2,2);assert.equal(def.type,'ATTDEF');assert.equal(def.attributes.tag,'NEW_TAG');assert.equal(def.attributes.height,2);assert.equal(root.attributes.attribs.length,0);assert.equal(other.attributes.attribs.length,0);assert.equal(P.parse(first).getBlock('B').entities.at(-1).handle,def.handle);assert.equal(P.parse(first).getBlock('B').flags&2,2);
 h.undo(doc);assert.equal(doc.getBlock('B'),prior);assert.ok(!doc.getEntity(def.id));assert.deepEqual(W.writeBytes(doc),before);h.redo(doc);assert.equal(doc.getBlock('B').entities.at(-1).handle,def.handle);assert.deepEqual(W.writeBytes(doc),first);
 h.execute(new EditInsertAttributesCommand(root.id,{NEW_TAG:'INSTANCE'}),doc);const attr=root.attributes.attribs[0];near(affinePoint(attr.geometry.insertionPoint,ocsAffine(attr.geometry.extrusion)),{x:91,y:204,z:0});assert.equal(attr.attributes.height,6);assert.equal(other.attributes.attribs.length,0);assert.equal(doc.getBlock('B').entities.at(-1).attributes.text,'DEFAULT');const final=W.writeBytes(doc),q=P.parse(final);assert.equal(q.entities[0].attributes.attribs[0].attributes.text,'INSTANCE');assert.equal(q.entities[1].attributes.attribs.length,0);h.undo(doc);assert.deepEqual(W.writeBytes(doc),first);h.undo(doc);assert.deepEqual(W.writeBytes(doc),before);h.redo(doc);h.redo(doc);assert.deepEqual(W.writeBytes(doc),final);
});
test('F14 five explicit definition falsifiers preserve native bytes and history',()=>{for(const patch of [{tag:'TAG'},{height:0},{position:{x:12,y:23}},{styleName:'UNKNOWN_STYLE'},{blockName:'OTHER'}]){const doc=P.parse(dxf()),h=new CommandHistory(),before=W.writeBytes(doc);assert.throws(()=>h.execute(new CreateAttributeDefinitionCommand(doc.entities[0].id,{...authored,...patch}),doc));assert.deepEqual(W.writeBytes(doc),before);assert.equal(doc.revision,0);assert.equal(h.canUndo,false);}});

test('F14 unrelated block flag/base-point mutations are not authorized by explicit definition creation',()=>{for(const change of [b=>{b.flags|=4;},b=>{b.basePoint={...b.basePoint,x:999};}]){const doc=P.parse(dxf({noDefinition:true})),h=new CommandHistory();h.execute(new CreateAttributeDefinitionCommand(doc.entities[0].id,authored),doc);change(doc.getBlock('B'));assert.throws(()=>W.writeBytes(doc),/Unsupported resource topology/);}});
