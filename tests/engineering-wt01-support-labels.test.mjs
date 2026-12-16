// WT-01 SP-13 (E-31): support labels sit on their support, just above the pipe, and every
// support gets one (its id when it has no name attribute).
import test from 'node:test';
import assert from 'node:assert/strict';
import {supportLabelPoint,supportLabelText,supportPipeOdMm,SUPPORT_LABEL_CLEARANCE_MM} from '../geometry/support-label-placement.js';

const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('SP-13: label point lies within OD/2 + 60 mm of the support point, above it', () => {
  const origin={x:5000,y:1832,z:4000};
  for(const od of [168.3,219.1,60.3,0]){
    const p=supportLabelPoint(origin,od);
    assert.ok(dist(p,origin)<=od/2+60,`OD ${od}: ${dist(p,origin)} mm`);
    assert.ok(p.z>origin.z+od/2,'clear of the pipe surface');
    assert.equal(p.x,origin.x);assert.equal(p.y,origin.y);
  }
  assert.equal(SUPPORT_LABEL_CLEARANCE_MM,50);
  assert.equal(supportLabelPoint({x:NaN,y:0,z:0},100),null);
});

test('SP-13: pipe OD comes from the explicit OD, else the nominal size', () => {
  assert.equal(supportPipeOdMm({geometry:{odMm:219.1},attributes:{SIZE:'NPS6'}}),219.1);
  assert.equal(supportPipeOdMm({attributes:{SIZE:'NPS6'}}),168.3);
  assert.equal(supportPipeOdMm({attributes:{SIZE:'200'}}),219.1);
  assert.equal(supportPipeOdMm({attributes:{SIZE:'1.5'}}),48.3,'bare 1.5 is NPS');
  assert.equal(supportPipeOdMm({}),0);
});

test('SP-13: every support gets a label text', () => {
  assert.equal(supportLabelText({id:'S-05',attributes:{'SUPPORT-NAME':'S-05'}}),'S-05');
  assert.equal(supportLabelText({id:'x',attributes:{'<SUPPORT_NAME>':'SP-001'}}),'SP-001');
  assert.equal(supportLabelText({id:'x',attributes:{NAME:'N1'}}),'N1');
  assert.equal(supportLabelText({id:'S-07:SUPPORT',attributes:{}}),'S-07','falls back to the id');
  assert.equal(supportLabelText({attributes:{}}),null);
});

test('SP-13: the support label uses the same scene mapping as its mesh (no extra Z-up turn)', async () => {
  const {readFile}=await import('node:fs/promises');
  const src=await readFile(new URL('../geometry/labels.js',import.meta.url),'utf8');
  const i=src.indexOf('export function createSupportLabel'),body=src.slice(i,src.indexOf('export function',i+10));
  assert.ok(i>0);assert.ok(!/makeRotationX|axisConvention/.test(body),'support label must not turn for Z-up');
  assert.ok(!/position\.y\s*\+=/.test(body),'no fixed scene-unit lift');
});

test('WT-01 B: no label kind turns for Z-up or lifts by whole metres', async () => {
  const {readFile}=await import('node:fs/promises');
  const src=await readFile(new URL('../geometry/labels.js',import.meta.url),'utf8');
  assert.ok(!/makeRotationX/.test(src),'labels use the meshes\' scene mapping');
  for(const m of src.matchAll(/position\.y\s*\+=\s*([\d.]+)/g))assert.ok(Number(m[1])<1,'lift '+m[1]+' scene units is '+m[1]+' m');
});
