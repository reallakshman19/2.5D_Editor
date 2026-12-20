import test from 'node:test';
import assert from 'node:assert/strict';
import {hasUnsavedEngineeringRecovery as dirty} from '../js/ui/engineering-recovery-dirty.js';
const initial={model:{},history:{},selection:{}};
test('opened model, cursor/selection changes and uncommitted previews are not dirty',()=>{
 assert.equal(dirty(initial,null,initial),false);
 assert.equal(dirty({...initial,selection:{}},null,initial),false);
});
test('unacknowledged model or history is dirty and exact acknowledgement clears the guard',()=>{
 const next={...initial,model:{},history:{}};
 assert.equal(dirty(next,initial,initial),true);
 assert.equal(dirty({...initial,history:{}},initial,initial),true);
 assert.equal(dirty(next,next,initial),false);
 assert.equal(dirty({...next,model:{}},next,initial),true);
});
