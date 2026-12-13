import assert from 'node:assert/strict';
import {captureGeometrySource} from '../editor/catalogue-source-custody.js';
import {createEditTransfer} from '../editor/shared-edit-transfer.js';
const engine={},model={},ids=['A','B'],initial={active:true,engine,model,selectionIds:ids},intent={operation:'profile',dimensions:{od:'50'}};
let current=initial;const read=()=>current,basis=captureGeometrySource(read);
assert.equal(basis.isCurrent(),true);
const d=basis.draft(intent);assert.equal(d.engine,engine);assert.equal(d.model,model);assert.equal(d.componentId,'B');assert.deepEqual(d.selectionIds,['A','B']);
for(const next of [{...initial,selectionIds:['C','B']},{...initial,selectionIds:['B','A']},{...initial,selectionIds:['B']},{...initial,model:{}},{...initial,engine:{}},{...initial,active:false},{...initial,selectionIds:undefined},null]){current=next;assert.equal(basis.isCurrent(),false);assert.equal(basis.draft(intent),null);}
current=initial;ids[0]='C';assert.equal(basis.draft(intent),null);current={...initial,selectionIds:['A','B']};assert.equal(basis.isCurrent(),true);
d.selectionIds[0]='unrelated';assert.deepEqual(basis.draft(intent).selectionIds,['A','B']);assert.equal(basis.draft(null),null);
const transfer=createEditTransfer();transfer.capture('3D',basis.draft(intent),{engine,model,componentId:'B',selectionIds:['A','B']});assert.equal(transfer.take('Viewer',engine,model,'B',undefined,['C','B']).kind,'stale');
transfer.capture('3D',basis.draft(intent),{engine,model,componentId:'B',selectionIds:['A','B']});assert.equal(transfer.take('Viewer',engine,model,'B',undefined,['A','B']).kind,'resume');
current={active:false,engine,model,selectionIds:[]};assert.equal(captureGeometrySource(read),null);
console.log('Geometry source custody: stale same-primary selection, engine/model, transfer and immutable owner checks passed');
