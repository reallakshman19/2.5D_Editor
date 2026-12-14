import test from 'node:test';
import assert from 'node:assert/strict';
import {COMMON_PALETTE,dispatchPaletteIntent,engineeringModifyIntent} from '../js/ui/shared-palette-intents.js';
test('41 common palette IDs dispatch through explicit adapter without aliases',()=>{
 assert.equal(COMMON_PALETTE.length,41);assert.equal(new Set(COMMON_PALETTE.map(x=>x.id)).size,41);assert.equal(new Set(COMMON_PALETTE.map(x=>x.elementId)).size,41);assert.ok(COMMON_PALETTE.every(x=>x.elementId));
 // Contract dispatch only; no simulated production geometry or browser pass claim.
 for(const d of COMMON_PALETTE){let result;dispatchPaletteIntent(d.id,{[d.callback]:(...args)=>{result=args;}});assert.deepEqual(result,d.arg===null?[]:[d.arg]);}
 assert.throws(()=>dispatchPaletteIntent('unknown',{}));assert.throws(()=>dispatchPaletteIntent('line',{}));
});

import {readStagedSjson} from '../formats/sjson/staged-sjson-import.js';
// Actual source routing is checked in the existing Windows ASIM benchmark, not fabricated geometry.
