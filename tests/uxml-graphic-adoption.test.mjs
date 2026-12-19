import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {cegToUxmlXml, uxmlBlobToCeg, uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {fromUxmlXml, toUxmlXml} from '../vendor/pipe-component-data/src/index.js';
import {axesBlock, problems} from '../vendor/uxml-axes/uxml-axes.mjs';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {buildGraphicPresentation} from '../domains/piping/graphic-presentation.js';
import {compileEditorFitting, compileEditorSupport} from '../domains/piping/graphic-mapping.js';
import {resolveRestraint} from '../core/engineering/support-restraints.js';
import {compileGraphicIrToRvmPrimitives} from '../vendor/graphic-mapping/rvm-adapter.js';
import {renderGraphicIrToSvg} from '../vendor/graphic-mapping/svg-adapter.js';
import {Box3, Vector3} from 'three';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json', import.meta.url)));
const options = {skipCatalogueEnrichment: true};
const doc = () => fromUxmlXml(cegToUxmlXml(fixture));
const guide = {kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false, gap: 3};
const rest = {kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true, gap: 0};
const stop = {kind: 'LINESTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false, gap: 2};
const reopen = imported => fromUxmlXml(serializeEngineeringUxml({model: hydrateEditableUxml(imported).project.model}).text);

test('headers qualify legacy inputs and preserve source provenance without rotating stored points', async () => {
  const canonical = doc();
  const {axes, ...legacyHeader} = canonical.header;
  assert.deepEqual(axes, axesBlock('GLB-PCF-2.5-Editor', '+Z'));
  const legacy = {...canonical, header: legacyHeader};
  const imported = await uxmlBlobToCeg(new Blob([toUxmlXml(legacy)]), options);
  assert.ok(imported.ceg.uxmlDocument.issues.some(w => w.startsWith('AXES_NOT_STATED')));
  assert.deepEqual(reopen(imported).header.axes, axesBlock('UXML without axes', '+Z'));

  legacy.header.axes = axesBlock('CII 11.0', '+Y', '-Z');
  legacy.header.ownerExtension = {revision: 42};
  legacy.anchors.find(a => a.id === 'P1:EP2').point = {x: 1000, y: 3000, z: 2000};
  const out = reopen(uxmlToCeg(toUxmlXml(legacy), options));
  assert.deepEqual(out.header.axes, legacy.header.axes);
  assert.deepEqual(out.header.ownerExtension, legacy.header.ownerExtension);
  assert.deepEqual(out.anchors.find(a => a.id === 'P1:EP2').point, {x: 1000, y: 3000, z: 2000});
});

test('refuses a reflected map, noncanonical stored axes or unit, and unqualified InputXML provenance', async () => {
  const canonical = doc();
  const {axes, ...legacyHeader} = canonical.header;
  const withAxes = block => ({...canonical, header: {...legacyHeader, axes: block}});
  for (const [data, code] of [
    [withAxes({...axes, source: {...axes.source, map: 'X,Z,Y'}}), 'AXES_MAP_WRONG'],
    [withAxes({...axes, stored: {...axes.stored, up: '+Y'}}), 'AXES_STORED_NOT_Z_UP'],
    [withAxes({...axes, source: {...axes.source, plantNorth: 'Y'}}), 'AXES_HEADER_INVALID'],
    [{...canonical, units: {...canonical.units, coordinates: 'IN'}}, 'AXES_COORDINATE_UNIT_WRONG'],
    [{...canonical, header: {...legacyHeader, createdBy: 'InputXML Mapper'}}, 'AXES_MISSING_INPUTXML'],
  ]) {
    const xml = toUxmlXml(data);
    assert.throws(() => uxmlToCeg(xml, options), {code});
    await assert.rejects(uxmlBlobToCeg(new Blob([xml]), options), {code});
  }
});

test('native rows win over stale copies and keep current support ownership and submillimetre station', () => {
  const source = doc(), support = source.supports[0];
  const pipe = source.components.find(c => c.id === 'P1');
  const end = source.anchors.find(a => a.id === 'P1:EP2');
  end.point = {x: 800, y: 0, z: 600};
  source.anchors.find(a => a.id === support.supportAnchorId).point = {x: 600.64, y: 0, z: 450.48};
  support.hostCandidates = [{componentId: pipe.id, stationMm: 750.8, confidence: 'EXACT_SOURCE'}];
  const limit = {kind: 'LIMITSTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: true, sourceDetail: 'unchanged'};
  support.restraint = {...rest, additionalRestraints: [{...guide, vendorDirectionNumbers: [1, 0, 0]}, stop, limit]};
  const component = source.components.find(c => c.id === support.componentId);
  component.derived.engineeringAttributes['ENGINEERING-RESTRAINTS'] = JSON.stringify([{...guide, gap: 99}]);
  const importFile = () => uxmlToCeg(toUxmlXml(source), options);
  const input = importFile();
  assert.ok(input.ceg.uxmlDocument.issues.some(w => w.includes('supersede')));
  const engine = createRouteEngine();
  try {
    engine.replaceProject(hydrateEditableUxml(input).project);
    const live = engine.getDerivedComponents().find(c => c.id === support.componentId);
    assert.deepEqual(live.metadata.restraints.map(r => r.kind), ['REST', 'GUIDE', 'LINESTOP', 'LIMITSTOP']);
    const [restIr, guideIr, stopIr] = compileEditorSupport(live);
    assert.deepEqual(restIr.primitives[0].dir, [0, 0, 1]);
    assert.ok(guideIr.primitives.every(p => Math.abs(p.dir[1]) === 1));
    assert.ok(stopIr.primitives.every(p => Math.abs(p.dir[0]) === 0.8 && Math.abs(p.dir[2]) === 0.6));
    assert.equal(stopIr.visualResolver.odTwoThirdsAppliedCount, 2);
    const published = reopen(input);
    assert.deepEqual(published.supports[0].restraint, support.restraint);
    assert.equal(published.supports[0].hostCandidates[0].stationMm, 750.8);
    assert.deepEqual(problems(published), []);
    support.restraint = {};
    assert.deepEqual(reopen(importFile()).supports[0].restraint, {});
  } finally {
    engine.dispose();
  }
});

test('vertical guide holds both level axes, and unresolved or unsigned rows stay visible', () => {
  const support = {id: 'S', type: 'SUPPORT',
    geometry: {origin: {x: 100, y: 200, z: 300}, pipeAxis: {x: 0, y: 0, z: 1}, odMm: 100},
    attributes: {'ENGINEERING-SUPPORT-HOST-STATUS': 'HOSTED'},
    metadata: {restraints: [guide]}};
  assert.equal(compileEditorSupport(support)[0].primitives.length, 4);
  assert.equal(compileEditorSupport({...support, geometry: {...support.geometry, pipeAxis: {x: 0.1, y: 0, z: 1}}})[0].primitives.length, 2);
  assert.deepEqual(resolveRestraint(guide, support.geometry.pipeAxis).resolvedAxes, [{x: 1, y: 0, z: 0}, {x: 0, y: 1, z: 0}]);
  const draft = buildMesh(support, 'NavisDark', {visualProfile: 'draft2d'});
  const symbol = buildGraphicPresentation(support);
  assert.equal(draft.userData.graphicMapping.items[0].primitives.length, 4);
  assert.equal(symbol.userData.graphicMapping.items[0].primitives.length, 4);
  assert.ok(new Vector3(0.1, 0.2, 0.3).applyQuaternion(symbol.quaternion).distanceTo(new Vector3(0.1, 0.3, -0.2)) < 1e-12);
  support.attributes['ENGINEERING-SUPPORT-HOST-STATUS'] = 'UNRESOLVED';
  assert.equal(compileEditorSupport(support)[0].resolutionState, 'HOST_UNRESOLVED');
  const legacy = {...support, metadata: {}, attributes: {'SUPPORT-KIND': 'SINGLE AXIS', AXIS: 'X'}};
  assert.equal(compileEditorSupport(legacy)[0].resolutionState, 'UNRESOLVED_SIGN');
});

test('fitting presentation and both external adapters consume the same conserved inline span', () => {
  const flange = {id: 'F', type: 'FLANGE', geometry: {
    ep1: {x: 100, y: 200, z: 300}, ep2: {x: 260, y: 200, z: 300},
    odMm: 114.3, flangeThicknessMm: 26, flangeOdMm: 220, flangeMatingFace: 'EP2',
  }};
  const ir = compileEditorFitting(flange, 'engineering_3d');
  assert.equal(ir.spanContinuity.ok, true);
  assert.equal(ir.spanContinuity.coveredLengthMm, 160);
  assert.equal(ir.dimensionsAudit.flangeThicknessMm.source, 'EXPLICIT');
  assert.ok(compileGraphicIrToRvmPrimitives(ir).length);
  assert.match(renderGraphicIrToSvg(ir), /<svg/);
  assert.ok(buildMesh(flange, 'NavisDark', {visualProfile: 'draft2d'}).userData.graphicMapping);
  assert.ok(buildMesh(flange, 'NavisDark', {visualProfile: '3d', presentation: true}).userData.graphicMapping);
  assert.equal(buildMesh(flange, 'NavisDark', {visualProfile: '3d'}).userData.graphicMapping, undefined);
});

test('line diagram keeps support contact and reducer sections compact without moving model endpoints', () => {
  const support = {id: 'S', type: 'SUPPORT',
    geometry: {origin: {x: 100, y: 200, z: 300}, pipeAxis: {x: 1, y: 0, z: 0}, odMm: 400},
    attributes: {'ENGINEERING-SUPPORT-HOST-STATUS': 'HOSTED'}, metadata: {restraints: [guide]}};
  const compiled = profile => buildMesh(support, 'NavisDark', {visualProfile: profile}).userData.graphicMapping.items[0];
  const stick = compiled('stick');
  assert.equal(stick.odMm, 20);
  assert.deepEqual(stick.primitives.map(p => Math.abs(p.tipMm[1] - 200)), [13, 13]);
  assert.equal(compiled('draft2d').odMm, 400);
  assert.equal(buildGraphicPresentation(support).userData.graphicMapping.items[0].odMm, 400);
  assert.equal(support.geometry.odMm, 400);

  const reducer = {id: 'R', type: 'REDUCER', geometry: {
    ep1: {x: 0, y: 0, z: 0}, ep2: {x: 1000, y: 0, z: 0}, odMm: 400, reducerSmallOdMm: 200,
  }};
  const mesh = buildMesh(reducer, 'NavisDark', {visualProfile: 'stick'});
  const bounds = new Box3().setFromObject(mesh);
  assert.equal(bounds.min.x, 0);
  assert.equal(bounds.max.x, 1);
  assert.ok(Math.abs(bounds.getSize(new Vector3()).y - 0.02) < 1e-8);
  const positions = mesh.children[1].geometry.attributes.position;
  assert.ok(Math.abs(positions.getZ(1)) < Math.abs(positions.getZ(0)), 'the outlet remains smaller than the inlet');
});
