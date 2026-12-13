import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readAsim1835Fixture} from './three-edit-asim-source.mjs';
import {readStagedSjson} from '../formats/sjson/staged-sjson-import.js';
import {createRouteEngine} from '../editor/route-engine.js';
test('B01 actual ASIM-1835 pinned bytes, inventory, editable authority and non-mutating projection',()=>{
 const {bytes,parsed,receipt}=readAsim1835Fixture(),raw=JSON.stringify(parsed),e=createRouteEngine();
 try{
 const out=readStagedSjson(parsed,'ASIM-1835');assert.ok(out.project?.model);
 e.replaceProject(out.project,{takeUxmlSourceOwnership:true});
 const m=e.getState().model,inventory=m.uxmlSource.graph.document.sjsonInventory;
 assert.equal(inventory.rows.length,4884);assert.equal(inventory.branches.length,276);
 assert.equal(new Set(inventory.rows.map(r=>r.id)).size,4884);
 const visible=e.getDerivedComponents();assert.ok(visible.length>0);
 assert.equal(e.getState().model,m);assert.equal(JSON.stringify(parsed),raw);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.sha256);
 console.log('B01_AUTHORITY '+JSON.stringify({routes:m.routes.length,components:visible.length,diagnostics:inventory.diagnostics}));
 }finally{e.dispose();}
});
