// WT-01 E-19: Fit leaves the bottom dock (CMD bar + status) clear.
import test from 'node:test';
import assert from 'node:assert/strict';
import {overlapInsets,insetFit} from '../js/renderer/fit-insets.js';

const canvas={top:115,bottom:975,left:76,right:1239};
test('the bottom dock across the canvas is a bottom inset; narrow pills are ignored',()=>{
 assert.deepEqual(overlapInsets(canvas,[{top:908,bottom:967,left:88,right:1227},{top:127,bottom:152,left:88,right:180}]),{top:0,bottom:67});
 assert.deepEqual(overlapInsets(canvas,[]),{top:0,bottom:0});
 assert.deepEqual(overlapInsets(canvas,[{top:980,bottom:1000,left:0,right:2000}]),{top:0,bottom:0},'outside the canvas');
});
test('fit scale and shift keep the model in the visible band',()=>{
 const f=insetFit(860,{top:0,bottom:67});
 assert.ok(Math.abs(f.scale-860/793)<1e-9);assert.equal(f.shiftPx,33.5);
 // A model filling the visible band: its lowest point stays above the dock.
 const half=1,frustumHalf=half*f.scale,pxPerUnit=860/(2*frustumHalf),centreY=430-f.shiftPx;
 assert.ok(centreY+half*pxPerUnit<=793+1e-9);
 assert.deepEqual(insetFit(860,{top:0,bottom:0}),{scale:1,shiftPx:0});
});
