// Runs the test cases of contract uxml-axes/1: node --test uxml-axes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from './uxml-axes.mjs';

const C = JSON.parse(readFileSync(new URL('./uxml-axes.cases.json', import.meta.url), 'utf8'));
const vec = (a) => (a ? { x: a[0], y: a[1], z: a[2] } : null), near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-5;
const text = (r) => `${r.kind} ${r.frame} ${r.direction || '-'} ${r.unilateral ? 'one-way' : 'two-way'}`;
const row = (t) => { const [kind, frame, direction, way] = t.split(' '); return { kind, frame, direction: direction === '-' ? null : direction, unilateral: way === 'one-way' }; };
const read = { cii: (c) => A.rowFromCii(c.type, vec(c.numbers), c.up), inputXml: (c) => A.rowFromInputXml(c.type, vec(c.numbers), c.up), psi116: (c) => A.rowFromPsi116(c.type, vec(c.numbers)), toCii: (c) => A.ciiFromRow(row(c.row), '+Y'), held: (c) => A.directionsHeld(row(c.row), vec(c.pipe)) };
const codeOf = (f) => { try { f(); return 'not refused'; } catch (e) { return e.code ?? String(e); } };

test('coordinates turn once, and back', () => {
  for (const c of C.points) { assert.deepEqual(A.toStored(vec(c.source), c.up), vec(c.stored)); assert.deepEqual(A.fromStored(vec(c.stored), c.up), vec(c.source)); }
});
test('CII types, Y up and Z up, and back to the same type', () => {
  for (const c of C.cii) { const r = read.cii(c); assert.equal(text(r), c.row, JSON.stringify(c)); assert.equal(A.ciiFromRow(r, c.up), c.type, JSON.stringify(c)); }
  for (const c of C.skewed) { const r = read.cii(c); assert.equal(text(r), c.row); assert.ok(near(r.vector, vec(c.vector))); assert.equal(A.rowProblem(r), null); }
});
test('InputXML types have their own numbers', () => { for (const c of C.inputXml) assert.equal(text(read.inputXml(c)), c.row, JSON.stringify(c)); });
test('PSI116 letters are turned one by one, and back', () => {
  for (const c of C.psi116) { const r = read.psi116(c); assert.equal(text(r), c.row, JSON.stringify(c)); assert.equal(A.ciiFromRow(r, '+Y'), c.cii, JSON.stringify(c)); assert.equal(A.psi116FromRow(r), c.back, JSON.stringify(c)); }
});
test('guides and line stops follow the pipe, rests stay vertical', () => {
  for (const c of C.held) { const d = read.held(c), want = c.directions.map(vec); assert.equal(d.length, want.length); d.forEach((v, i) => assert.ok(near(v, want[i]) || (c.row.endsWith('two-way') && near({ x: -v.x, y: -v.y, z: -v.z }, want[i])), JSON.stringify(c))); }
});
test('what is not known is refused by name', () => { for (const c of C.refused) assert.equal(codeOf(() => read[c.read](c)), c.code, JSON.stringify(c)); });
test('the vertical axis of an InputXML', () => { for (const c of C.inputXmlUp) assert.equal(A.inputXmlUp(vec(c.north), c.types), c.up, JSON.stringify(c)); });
test('header block', () => {
  for (const c of C.headers) {
    const doc = c.doc ?? { header: { axes: { ...A.axesBlock('CII 11.0', '+Y', '-Z'), ...c.change } } };
    const got = (() => { try { const r = A.readAxes(doc); return r.stated ? 'stated' : r.warning.split(':')[0]; } catch (e) { return e.code; } })(); assert.equal(got, c.result, c.name);
  }
});
test('rows and hosts', () => {
  for (const c of C.rows) assert.equal(A.rowProblem(row(c.row)) === null, c.ok, c.row);
  assert.ok(A.rowProblem({ kind: 'REST', frame: 'GLOBAL', direction: 'Z' }), 'one-way or two-way must be stated');
  assert.ok(A.rowProblem({ ...row('GUIDE PIPE LATERAL two-way'), reference: { x: 0, y: 0, z: 1 } }), 'a guide with a direction of its own');
  const sure = (id) => ({ componentId: id, confidence: 'EXPLICIT_ENGINEERING' }), doc = (hosts) => ({ header: { axes: A.axesBlock('APP', '+Z') }, supports: [{ id: 'S1', hostCandidates: hosts, restraint: { ...row('REST GLOBAL Z one-way'), additionalRestraints: [row('GUIDE PIPE LATERAL two-way')] } }] });
  assert.deepEqual(A.problems(doc([sure('P1'), { componentId: 'P2', confidence: 'TOPOLOGY_INFERRED' }])), []);
  assert.equal(A.problems(doc([sure('P1'), sure('P2')])).length, 1); assert.equal(A.problems(doc([])).length, 1);
});
