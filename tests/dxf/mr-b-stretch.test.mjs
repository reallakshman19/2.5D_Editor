import test from 'node:test';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {CadTransformController} from '../../js/renderer/cad-transform-controller.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../../core/commands/cad/index.js';

function actual(){const s=new CadDocumentSession();s.createBlankDocument('stretch.dxf');const e=new DxfEntity({type:'LINE',layerId:'0',geometry:{start:{x:0,y:0,z:25},end:{x:100,y:0,z:50}}});s.executeCommand(new AddEntityCommand(e));s.selectionManager.set([e.id]);return {s,e,c:new CadTransformController({cadSession:s})};}
test('MR-B1 missing crossing window cannot silently translate the native source',()=>{const {s,e,c}=actual(),before=structuredClone(e.geometry),n=s.commandHistory.undoCount;c.activateTool('STRETCH');assert.equal(c.step,0);assert.equal(c._executeStretch([e.id],20,10,5),null);assert.deepEqual(e.geometry,before);assert.equal(s.commandHistory.undoCount,n);});
test('MR-B2 crossing endpoint changes only that vertex in XYZ with exact undo and redo',()=>{const {s,e,c}=actual(),id=e.id,before=structuredClone(e.geometry);c.activateTool('STRETCH',{crossingBox:{minX:80,maxX:120,minY:-20,maxY:20}});c._executeStretch([id],20,10,5);assert.deepEqual(s.getEntity(id).geometry.start,before.start);assert.deepEqual(s.getEntity(id).geometry.end,{x:120,y:10,z:55});s.undo();assert.deepEqual(s.getEntity(id).geometry,before);s.redo();assert.deepEqual(s.getEntity(id).geometry.end,{x:120,y:10,z:55});});
test('MR-B3 degenerate or invalid box does not mutate source',()=>{const {s,e,c}=actual(),before=structuredClone(e.geometry);c.activateTool('STRETCH',{crossingBox:{minX:100,maxX:100,minY:0,maxY:0}});assert.equal(c._executeStretch([e.id],20,10,5),null);assert.deepEqual(s.getEntity(e.id).geometry,before);});
