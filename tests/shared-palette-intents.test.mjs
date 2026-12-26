import test from 'node:test';
import assert from 'node:assert/strict';
import {COMMON_PALETTE,dispatchPaletteIntent} from '../js/ui/shared-palette-intents.js';
test('44 common palette IDs dispatch through explicit adapters without aliases',()=>{
 assert.equal(COMMON_PALETTE.length,44);assert.equal(new Set(COMMON_PALETTE.map(x=>x.id)).size,44);assert.equal(new Set(COMMON_PALETTE.map(x=>x.elementId)).size,44);assert.ok(COMMON_PALETTE.every(x=>x.elementId));
 assert.deepEqual(['reducer','olet'].map(id=>dispatchPaletteIntent(id,{onShowHudInsertMode:component=>component})),['REDUCER','OLET']);
 // Contract dispatch only; no simulated production geometry or browser pass claim.
 for(const d of COMMON_PALETTE){let result;dispatchPaletteIntent(d.id,{[d.callback]:(...args)=>{result=args;}});assert.deepEqual(result,d.arg===null?[]:[d.arg]);}
 assert.throws(()=>dispatchPaletteIntent('unknown',{}));assert.throws(()=>dispatchPaletteIntent('line',{}));
});

// Actual source routing is checked in the existing Windows ASIM benchmark.
