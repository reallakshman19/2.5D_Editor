// The built-in samples as a full model: the same members, joints and lengths that the sample quantities count.
import { DEFAULT_TEMPLATES, INTENT_ONLY } from './plan-standard-details.js';
import { indexPlanDocument } from './plan-standard-joints.js';
import { localFrameVectors } from '../../../formats/uxml/steel-frame-roll.js';

const STUBS = { NONE_SKIP: 0, STUB_1_3000: 1, STUB_2_2000: 2, STUB_3_1500: 3 };
const TRAY = { sectionId: 'TRAY 300x50x1.5', profileShape: 'U_TRAY', D_mm: 50, B_mm: 300, tw_mm: 1.5, tf_mm: 1.5, massKgPerM: 4.67 };
const round = v => +v.toFixed(1);

export function buildPresetDocument(state, meta) {
  const { p, s } = meta, pick = id => state.decisions[id].value, webX = pick('H5') === 'WEB_PARALLEL_TO_X_GRID_AB', moment = pick('H6') === 'MOMENT_FRAME_X_AND_Y', intent = pick('H6') === 'INTENT_ONLY_FABRICATOR';
  const Components = [], Anchors = {}, Connections = [], Supports = [], sample4 = state.sample === 'sample4', rollDeg = webX ? -90 : 0;
  const detail = (id, ref, momentId, momentRef) => (intent ? { templateId: INTENT_ONLY, detailRef: 'INTENT', status: 'BY_FABRICATOR' } : moment && momentId ? { templateId: momentId, detailRef: momentRef } : { templateId: id, detailRef: ref });
  const forces = meta.forces ? { ...meta.forces, basis: 'USER_GENERAL_VALUE', showOnGaPlan: false } : { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: false };
  const member = (id, type, sectionRef, a, b, { startSetbackMm = 0, endSetbackMm = 0, roll = 0, material = p.grade, insertionPoint = 'CENTROID', cope = null } = {}) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    Anchors[`${id}:1`] = { id: `${id}:1`, componentId: id, role: 'EP1', point: a }; Anchors[`${id}:2`] = { id: `${id}:2`, componentId: id, role: 'EP2', point: b };
    Components.push({
      id, type, sectionRef, material, orientation: a.x === b.x && a.y === b.y ? 'VERTICAL' : 'HORIZONTAL', anchorIds: [`${id}:1`, `${id}:2`],
      localFrame: { ...localFrameVectors(a, b, roll), rollDeg: roll, insertionPoint },
      physicalEnds: { startSetbackMm, endSetbackMm, workPointLengthMm: round(length), cutLengthMm: round(length - startSetbackMm - endSetbackMm), startCope: cope, endCope: cope },
      draftingRole: { discipline: type === 'CABLE-TRAY' ? 'ELECTRICAL_REFERENCE' : 'STRUCTURAL_PRIMARY', memberMark: id },
    });
  };
  const toColumns = (id, a, b, hosts, alongX) => {
    const flange = alongX === webX, gap = (flange ? p.colD : p.colB) / 2 + 10;
    member(id, 'STEEL-MEMBER', p.beamSec, a, b, { startSetbackMm: gap, endSetbackMm: gap, insertionPoint: pick('H1') === 'SHIFT_BEAMS_TO_4500_TOS' ? 'TOP-CENTRE' : 'CENTROID' });
    hosts.forEach((host, i) => Connections.push({
      id: `J-${id}-${i + 1}`, ...(flange ? detail('TPL-FIN-MAJOR-3M20', 'D2A', 'TPL-MOMENT-ENDPLATE-6M20', 'D2M') : detail('TPL-EXTFIN-MINOR-3M20', 'D2B', 'TPL-MOMENT-ENDPLATE-6M20', 'D2M')),
      supportingComponentId: host, supportedComponentId: id, supportedEnd: `EP${i + 1}`, entryFace: flange ? 'COLUMN_FLANGE_MAJOR' : 'COLUMN_WEB_MINOR', resolvedGeometry: { setbackMm: gap, cope: null }, designForces: forces,
    }));
  };
  const cope = { topFlange: true, bottomFlange: true, depthMm: 25, lengthMm: 85, radiusMm: 15 }, copeGap = p.bmTw / 2 + 10;
  const toBeams = (id, a, b, hosts) => {
    member(id, 'STEEL-MEMBER', p.beamSec, a, b, { startSetbackMm: copeGap, endSetbackMm: copeGap, cope });
    hosts.forEach((host, i) => Connections.push({ id: `J-${id}-${i + 1}`, ...detail('TPL-COPED-FIN-3M20', 'D3'), supportingComponentId: host, supportedComponentId: id, supportedEnd: `EP${i + 1}`, entryFace: 'BEAM_WEB_COPED', resolvedGeometry: { setbackMm: copeGap, cope }, designForces: forces }));
  };

  const X = i => i * s.bayLen, W = s.width, column = (i, side) => `C${i * 2 + side + 1}`, extend = pick('H1') === 'EXTEND_COLUMNS_TO_4626' ? p.bmD / 2 : 0;
  for (let i = 0; i <= s.bays; i++) for (const side of [0, 1]) {
    const id = column(i, side), at = z => ({ x: X(i), y: side * W, z });
    member(id, 'STEEL-MEMBER', p.colSec, at(0), at(s.colH), { roll: rollDeg, endSetbackMm: -extend });
    Supports.push({ id: `S-${id}`, componentId: id, ...detail('TPL-BP-4M20-PINNED', 'D1', 'TPL-BP-STIFF-8M24', 'D1M'), pointMm: at(0) });
  }
  const tiers = [...s.levels].sort((a, b) => a.z - b.z), top = tiers.at(-1);
  tiers.forEach((level, t) => {
    const partial = sample4 && level !== top;
    for (let i = 0; i < s.bays; i++) for (const side of partial ? [0] : [0, 1]) toColumns(`BX${t + 1}-${i + 1}${'AB'[side]}`, { x: X(i), y: side * W, z: level.z }, { x: X(i + 1), y: side * W, z: level.z }, [column(i, side), column(i + 1, side)], true);
    for (let i = partial ? 1 : 0; i <= s.bays; i++) toColumns(`BY${t + 1}-${i + 1}`, { x: X(i), y: 0, z: level.z }, { x: X(i), y: W, z: level.z }, [column(i, 0), column(i, 1)], false);
  });
  const T = tiers.length, stubs = STUBS[pick('H3')] || 0;
  for (let i = 0; i < s.bays; i++) {
    const sec = `BS${T}-${i + 1}`;
    toBeams(sec, { x: X(i), y: W / 2, z: top.z }, { x: X(i + 1), y: W / 2, z: top.z }, [`BY${T}-${i + 1}`, `BY${T}-${i + 2}`]);
    for (let k = 1; k <= stubs; k++) { const x = X(i) + (s.bayLen * k) / (stubs + 1); toBeams(`ST${i + 1}-${k}`, { x, y: 0, z: top.z }, { x, y: W / 2, z: top.z }, [`BX${T}-${i + 1}A`, sec]); }
  }
  // The tray the sample drawings show, on the beams it crosses.
  const run = { y: W / 4, z: +(top.z + p.bmD / 2 + 14.3).toFixed(1) };
  member('CT1', 'CABLE-TRAY', TRAY.sectionId, { x: 0, ...run }, { x: X(s.bays), ...run }, { material: 'Galvanised steel', insertionPoint: 'BOTTOM-CENTRE' });
  for (let i = 0; i <= s.bays; i++) Connections.push({ id: `J-CT1-${i + 1}`, templateId: 'TPL-TRAY-CLIP-M10', detailRef: 'D4', supportingComponentId: `BY${T}-${i + 1}`, supportedComponentId: 'CT1', entryFace: 'TOP_FLANGE_SEATING', resolvedGeometry: { setbackMm: 14.3, cope: null }, designForces: forces });
  const sections = { [TRAY.sectionId]: TRAY, [p.colSec]: { sectionId: p.colSec, profileShape: 'I_SECTION', D_mm: p.colD, B_mm: p.colB, tw_mm: p.colTw, tf_mm: p.colTf, massKgPerM: p.colKgM }, [p.beamSec]: { sectionId: p.beamSec, profileShape: 'I_SECTION', D_mm: p.bmD, B_mm: p.bmB, tw_mm: p.bmTw, tf_mm: p.bmTf, massKgPerM: p.bmKgM } };
  const details = [...new Set([...Supports, ...Connections].map(x => x.templateId))].filter(id => DEFAULT_TEMPLATES[id]).map(id => [id, DEFAULT_TEMPLATES[id]]);
  return indexPlanDocument({
    Units: { coordinates: 'MM', length: 'MM', weight: 'KG', force: 'kN', moment: 'kN-m' }, SectionCatalog: sections, Pipelines: [], Components, Anchors, Ports: [], Segments: [], Nodes: [],
    GridSystem: {
      xGrids: Array.from({ length: s.bays + 1 }, (_, i) => ({ label: meta.xLabels[i], coordMm: X(i) })), yGrids: [0, 1].map(i => ({ label: meta.yLabels[i], coordMm: i * W })),
      levels: s.levels.map(l => ({ id: l.id, name: l.label, nominalZMm: l.z, referenceKind: 'STEEL_TIER' })),
    },
    ConnectionTemplates: Object.fromEntries(details), Connections, Supports, DrawingContract: {}, HoldLedger: [],
  });
}
