// Reconciled 16-row source-derived MTO engine reading active ConnectionTemplates and holds H1-H6
// for both uploaded UXML (v1 & v2.1) documents and built-in Plant Sample 4 / PR-101 structural presets.
import { DEFAULT_TEMPLATES } from './uxml-universal-parser.js';

export const RHO_STEEL = 7850.0;

export const PRESETS = {
  BS_EN: {
    code: 'BS 5950 / EN 1993-1-1', grade: 'S355',
    colSec: 'UC 203x203x46', colD: 203.2, colB: 203.6, colTw: 7.2, colTf: 11.0, colKgM: 46.1,
    beamSec: 'UB 254x146x31', bmD: 251.4, bmB: 146.1, bmTw: 6.0, bmTf: 8.6, bmKgM: 31.1,
    abSpec: 'M20 ISO 898-1 8.8 / hole 26', wbSpec: 'M20 ISO 898-1 8.8 / hole 22',
  },
  AISC: {
    code: 'AISC 360-22', grade: 'A992',
    colSec: 'W8x31', colD: 203.2, colB: 203.1, colTw: 7.2, colTf: 11.0, colKgM: 46.1,
    beamSec: 'W10x22', bmD: 258.3, bmB: 146.1, bmTw: 6.1, bmTf: 9.1, bmKgM: 32.7,
    abSpec: '3/4" F1554 Gr.36 / hole 26', wbSpec: '3/4" ASTM A325 / hole 22',
  },
};

export const SAMPLES = {
  sample4: {
    defaultProject: 'PLANT-SAMPLE-4', defaultModel: 'RACK-BAY-01',
    bays: 1, bayLen: 6000, width: 4000, colH: 4500,
    zones: [{ id: 'Z1', label: 'Zone 1 (Grids 1–2)', g1: 1, g2: 2 }],
    levels: [{ id: 'LVL-2', label: 'Upper Tier EL +4500', z: 4500, hasTrays: true }, { id: 'LVL-1', label: 'Mid Tier EL +2500 (Partial)', z: 2500, hasTrays: false }],
    archetypes: [{ id: 'BENT-A', label: 'Typical Bent (Grids 1, 2)', grids: '1, 2', tiers: [2500, 4500] }],
    bayRoles: { '1-2': 'TYPICAL' },
  },
  pr101: {
    defaultProject: 'OMAN-FEED-PR101', defaultModel: 'PR-101-MAIN',
    bays: 12, bayLen: 6000, width: 6000, colH: 8500,
    zones: [{ id: 'Z1', label: 'Zone 1 (Grids 1–5)', g1: 1, g2: 5 }, { id: 'Z2', label: 'Zone 2 (Grids 5–9 · Braced)', g1: 5, g2: 9 }, { id: 'Z3', label: 'Zone 3 (Grids 9–13)', g1: 9, g2: 13 }],
    levels: [{ id: 'LVL-3', label: 'Tier 3 EL +8500 (Trays)', z: 8500, hasTrays: true }, { id: 'LVL-2', label: 'Tier 2 EL +6500', z: 6500, hasTrays: false }, { id: 'LVL-1', label: 'Tier 1 EL +4500', z: 4500, hasTrays: false }],
    archetypes: [{ id: 'BENT-TYP', label: 'Typical Portal Bent (9)', grids: '1–4, 7–8, 10–13', tiers: [4500, 6500, 8500] }, { id: 'BENT-ANC', label: 'Braced / Anchor Bent (2)', grids: '5, 6', tiers: [4500, 6500, 8500] }, { id: 'BENT-RD', label: 'Road Crossing Bent (1)', grids: '9', tiers: [6500, 8500] }],
    bayRoles: { '5-6': 'BRACED_ANCHOR', '8-9': 'ROAD_CROSSING' },
  },
};

export function makeInitialPlanState() {
  return {
    sample: 'sample4', preset: 'BS_EN', mode: 'bent',
    activeArchetype: 'BENT-A', activeLevel: 'LVL-2', activeZone: 'Z1',
    focusedHold: 'H5', plantNorthDeg: 0,
    bayRoles: { '1-2': 'TYPICAL' },
    decisions: {
      H1: { cat: 'GEOMETRY_CLASH', label: 'Col Top vs Beam TOS', value: 'KEEP_CENTROID_4500_WITH_HOLD', fallback: 'KEEP_CENTROID_4500_WITH_HOLD', confirmed: false, options: [{ v: 'KEEP_CENTROID_4500_WITH_HOLD', txt: 'Keep Beam Workpoint Centerline (Overhang Hold)' }, { v: 'EXTEND_COLUMNS_TO_4626', txt: 'Extend Columns to Flush TOS (+bmD/2 per column)' }, { v: 'SHIFT_BEAMS_TO_4500_TOS', txt: 'Drop Beams to Top-Of-Steel Reference' }] },
      H2: { cat: 'CABLE_TRAY_INTERFACE', label: 'Tray Interface', value: 'DIRECT_CLIP_14MM_GAP', fallback: 'DIRECT_CLIP_14MM_GAP', confirmed: false, options: [{ v: 'DIRECT_CLIP_14MM_GAP', txt: 'Direct Hold-Down Clip + Isolation Pad (D4)' }, { v: 'UNISTRUT_41MM_RAISE_TRAY', txt: 'Add 41x41 Unistrut Sub-Channel (+2.4 kg/m)' }, { v: 'HOLD_PENDING_ELECTRICAL', txt: 'Hold Pending Electrical Interface' }] },
      H3: { cat: 'CABLE_TRAY_INTERFACE', label: 'Tray Span Support', value: 'NONE_SKIP', fallback: 'NONE_SKIP', confirmed: false, options: [{ v: 'NONE_SKIP', txt: '0 Intermediate Stubs (Full Bay Span — Hold H3)' }, { v: 'STUB_1_3000', txt: '1 Intermediate Stub/Bay (Mid-Span +2 D3)' }, { v: 'STUB_2_2000', txt: '2 Intermediate Stubs/Bay (Third-Points +4 D3)' }, { v: 'STUB_3_1500', txt: '3 Intermediate Stubs/Bay (Quarter-Points +6 D3)' }] },
      H4: { cat: 'PLANT_DATUM', label: 'Base Datum & North', value: 'UNDERSIDE_BASE_PLATE', fallback: 'UNDERSIDE_BASE_PLATE', confirmed: false, options: [{ v: 'UNDERSIDE_BASE_PLATE', txt: 'Z=0 Underside Base Plate (TOBP)' }, { v: 'TOP_OF_GROUT', txt: 'Z=0 Top of Grout (TOG)' }, { v: 'TOP_OF_CONCRETE', txt: 'Z=0 Top of Concrete (TOC)' }] },
      H5: { cat: 'AXIS_ORIENTATION', label: 'Col Major/Minor Axis', value: 'WEB_PARALLEL_TO_X_GRID_AB', fallback: 'WEB_PARALLEL_TO_X_GRID_AB', confirmed: false, options: [{ v: 'WEB_PARALLEL_TO_X_GRID_AB', txt: 'Web || X Grids -> X-Beams D2A Flange, Y-Beams D2B Web' }, { v: 'WEB_PARALLEL_TO_Y_GRID_12', txt: 'Web || Y Grids -> Y-Beams D2A Flange, X-Beams D2B Web' }] },
      H6: { cat: 'CONNECTION_INTENT', label: 'Joint & Stability Intent', value: 'PINNED_PROVISIONAL_HOLD', fallback: 'PINNED_PROVISIONAL_HOLD', confirmed: false, options: [{ v: 'PINNED_PROVISIONAL_HOLD', txt: 'Provisional Pinned Fin Plates (D2A/D2B/D3)' }, { v: 'MOMENT_FRAME_X_AND_Y', txt: 'Rigid Moment End Plates + 8-Bolt Bases (D1M/D2M)' }, { v: 'INTENT_ONLY_FABRICATOR', txt: 'Design Intent Only (Connections by Fabricator)' }] },
    },
    kb: { projectId: '', modelId: '', calcRef: '', originE: '', originN: '', originEL: '', gridX: '', gridY: '', shearKn: '', momentKnm: '' },
  };
}

export function buildDynamicSampleFromUxmlDoc(doc) {
  const gs = doc.GridSystem || { xGrids: [], yGrids: [], levels: [] };
  const xGrids = gs.xGrids || [], yGrids = gs.yGrids || [];
  const steelLvls = (gs.levels || []).filter(l => l.referenceKind !== 'BASE' && l.referenceKind !== 'CABLE_TRAY_BOT');
  const maxZ = Math.max(4500, ...steelLvls.map(l => Number(l.nominalZMm) || 0));
  const xMin = xGrids.length ? Math.min(...xGrids.map(g => g.coordMm)) : 0;
  const xMax = xGrids.length ? Math.max(...xGrids.map(g => g.coordMm)) : 6000;
  const yMin = yGrids.length ? Math.min(...yGrids.map(g => g.coordMm)) : 0;
  const yMax = yGrids.length ? Math.max(...yGrids.map(g => g.coordMm)) : 4000;
  const bays = Math.max(1, xGrids.length - 1);
  const levels = (steelLvls.length ? [...steelLvls].reverse() : [{ id: 'LVL-1', name: 'Tier 1', nominalZMm: maxZ }]).map((l, idx) => ({
    id: l.id || `LVL-${idx + 1}`, label: `${l.name || l.id} EL +${Math.round(l.nominalZMm)}`, z: Number(l.nominalZMm), hasTrays: idx === 0 && (doc.trays?.length || 0) > 0,
  }));
  return {
    defaultProject: doc.Header?.projectId || doc.sourceFilename.replace(/\.[^.]+$/, '') || 'UXML-MODEL',
    defaultModel: doc.Header?.modelId || doc.detectedMajor?.toUpperCase() || 'STRUCT-FRAME',
    bays, bayLen: Math.round((xMax - xMin) / bays) || 6000, width: Math.round(yMax - yMin) || 4000, colH: maxZ,
    xCoords: xGrids.map(g => g.coordMm), yCoords: yGrids.map(g => g.coordMm),
    zones: [{ id: 'Z1', label: `All (${xGrids[0]?.label || 1}–${xGrids[xGrids.length - 1]?.label || bays + 1})`, g1: 1, g2: bays + 1 }],
    levels,
    archetypes: [{ id: 'BENT-UXML', label: `Uploaded Frame (${doc.columns?.length || 0} cols, ${doc.beams?.length || 0} beams)`, grids: xGrids.map(g => g.label).join(', '), tiers: levels.map(l => l.z).sort((a, b) => a - b) }],
    bayRoles: {},
  };
}

export function getPlanMeta(state, loadedDoc = null) {
  const s = state.sample === 'uploaded' && loadedDoc ? buildDynamicSampleFromUxmlDoc(loadedDoc) : (SAMPLES[state.sample] || SAMPLES.sample4);
  const baseP = PRESETS[state.preset] || PRESETS.BS_EN, p = { ...baseP };
  if (state.sample === 'uploaded' && loadedDoc) {
    const col0 = loadedDoc.columns?.[0], bm0 = loadedDoc.beams?.[0];
    const colS = col0 && loadedDoc.SectionCatalog[col0.sectionRef], bmS = bm0 && loadedDoc.SectionCatalog[bm0.sectionRef];
    if (colS) { p.colSec = colS.sectionId; p.colD = colS.D_mm; p.colB = colS.B_mm; p.colTw = colS.tw_mm; p.colTf = colS.tf_mm; p.colKgM = colS.massKgPerM; p.grade = col0.material || p.grade; }
    if (bmS) { p.beamSec = bmS.sectionId; p.bmD = bmS.D_mm; p.bmB = bmS.B_mm; p.bmTw = bmS.tw_mm; p.bmTf = bmS.tf_mm; p.bmKgM = bmS.massKgPerM; }
  }
  const gx0 = parseInt(state.kb.gridX, 10) || 1, gy0 = (state.kb.gridY || 'A').toUpperCase().charCodeAt(0);
  const xLabels = [], yLabels = [];
  if (state.sample === 'uploaded' && loadedDoc?.GridSystem?.xGrids?.length && !state.kb.gridX) {
    for (const xg of loadedDoc.GridSystem.xGrids) xLabels.push(xg.label);
  } else for (let i = 0; i <= s.bays; i++) xLabels.push(String(gx0 + i));
  if (state.sample === 'uploaded' && loadedDoc?.GridSystem?.yGrids?.length && !state.kb.gridY) {
    for (const yg of loadedDoc.GridSystem.yGrids) yLabels.push(yg.label);
  } else {
    const yc = Math.max(2, loadedDoc?.GridSystem?.yGrids?.length || 2);
    for (let i = 0; i < yc; i++) yLabels.push(String.fromCharCode(gy0 + i));
  }
  return {
    projectId: state.kb.projectId.trim() || s.defaultProject,
    modelId: state.kb.modelId.trim() || s.defaultModel,
    calcRef: state.kb.calcRef.trim() || 'PENDING CALCULATION REF',
    originE: state.kb.originE !== '' ? Number(state.kb.originE) : 0,
    originN: state.kb.originN !== '' ? Number(state.kb.originN) : 0,
    originEL: state.kb.originEL !== '' ? Number(state.kb.originEL) : 0,
    xLabels, yLabels, p, s,
  };
}

function tplPlateStats(tpls, id, fallbackL, fallbackW, fallbackH, fallbackBolts, fallbackWeldM) {
  const tpl = tpls[id] || DEFAULT_TEMPLATES[id];
  const steelPart = tpl?.parts?.find(pt => pt.shape !== 'GROUT_PAD' && pt.shape !== 'CLIP_BRACKET');
  const T = steelPart ? Number(steelPart.thicknessMm || fallbackH) : fallbackH;
  const dims = steelPart ? [Number(steelPart.lengthXjMm), Number(steelPart.widthYjMm), Number(steelPart.heightZjMm)].filter(v => Number.isFinite(v) && v > 0) : [];
  const tIdx = dims.findIndex(v => Math.abs(v - T) < 1e-3);
  if (tIdx >= 0) dims.splice(tIdx, 1);
  const L = dims[0] || fallbackL, W = dims[1] || fallbackW;
  const volEach = (L / 1000) * (W / 1000) * (T / 1000);
  const bg = tpl?.boltGroups?.[0];
  const bolts = bg ? Number(bg.rows || 1) * Number(bg.cols || 1) : fallbackBolts;
  const wd = tpl?.welds?.[0];
  let weldM = fallbackWeldM;
  if (wd?.seamStartLocalMm && wd?.seamEndLocalMm) {
    const d = Math.hypot(
      (wd.seamEndLocalMm.xj - wd.seamStartLocalMm.xj) / 1000,
      (wd.seamEndLocalMm.yj - wd.seamStartLocalMm.yj) / 1000,
      (wd.seamEndLocalMm.zj - wd.seamStartLocalMm.zj) / 1000,
    );
    weldM = d * (wd.sides === 'BOTH_SIDES' ? 2 : 1);
  }
  return { volEach, bolts, weldM, dimLabel: `${Math.round(L)}x${Math.round(W)}x${Math.round(T)}` };
}

export function computeDynamicPlanMTO(state, loadedDoc = null) {
  const { p, s } = getPlanMeta(state, loadedDoc);
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const extendCol = state.decisions.H1.value === 'EXTEND_COLUMNS_TO_4626';
  const fixity = state.decisions.H6.value;
  const isMoment = fixity === 'MOMENT_FRAME_X_AND_Y', isIntentOnly = fixity === 'INTENT_ONLY_FABRICATOR';
  const trayUnistrut = state.decisions.H2.value === 'UNISTRUT_41MM_RAISE_TRAY';
  const trayHold = state.decisions.H2.value === 'HOLD_PENDING_ELECTRICAL';
  const stubMap = { NONE_SKIP: 0, STUB_1_3000: 1, STUB_2_2000: 2, STUB_3_1500: 3 };
  const stubsPerBay = stubMap[state.decisions.H3.value] || 0;
  const tpls = loadedDoc?.ConnectionTemplates || DEFAULT_TEMPLATES;

  let colCount, colCutM, colWpM, colMass, totalBeams, bmCutM, bmWpM, bmMass;
  let d1Qty, d2aQty, d2bQty, d3Qty, d4Qty;

  if (state.sample === 'uploaded' && loadedDoc) {
    const cols = loadedDoc.columns || [], beams = loadedDoc.beams || [], secs = loadedDoc.SectionCatalog || {};
    colCount = cols.length;
    const extEach = extendCol ? p.bmD / 2 : 0;
    colCutM = cols.reduce((sum, m) => sum + ((m.physicalEnds?.cutLengthMm || m._wpLenMm || 0) + extEach) / 1000, 0);
    colWpM = cols.reduce((sum, m) => sum + (m.physicalEnds?.workPointLengthMm || m._wpLenMm || 0) / 1000, 0);
    colMass = cols.reduce((sum, m) => sum + ((((m.physicalEnds?.cutLengthMm || m._wpLenMm || 0) + extEach) / 1000) * (secs[m.sectionRef]?.massKgPerM || p.colKgM)), 0);

    const stubLenM = Math.max(0.5, (s.width * 0.5) / 1000), stubAddCount = stubsPerBay * s.bays;
    totalBeams = beams.length + stubAddCount;
    bmCutM = beams.reduce((sum, m) => sum + (m.physicalEnds?.cutLengthMm || m._wpLenMm || 0) / 1000, 0) + stubAddCount * (stubLenM - (2 * (p.bmTw / 2 + 10)) / 1000);
    bmWpM = beams.reduce((sum, m) => sum + (m.physicalEnds?.workPointLengthMm || m._wpLenMm || 0) / 1000, 0) + stubAddCount * stubLenM;
    bmMass = beams.reduce((sum, m) => sum + ((m.physicalEnds?.cutLengthMm || m._wpLenMm || 0) / 1000) * (secs[m.sectionRef]?.massKgPerM || p.bmKgM), 0) + stubAddCount * (stubLenM - (2 * (p.bmTw / 2 + 10)) / 1000) * p.bmKgM;

    const conns = loadedDoc.Connections || [];
    d1Qty = Math.max(loadedDoc.Supports?.length || 0, colCount);
    const rawD2a = conns.filter(c => c.detailRef === 'D2A').length, rawD2b = conns.filter(c => c.detailRef === 'D2B').length;
    d2aQty = webX ? rawD2a : rawD2b;
    d2bQty = webX ? rawD2b : rawD2a;
    d3Qty = conns.filter(c => c.detailRef === 'D3').length + stubAddCount * 2;
    d4Qty = Math.max(conns.filter(c => c.detailRef === 'D4').length, loadedDoc.trays?.length || 0) + stubAddCount;
  } else {
    colCount = (s.bays + 1) * 2;
    const colLenEachMm = s.colH + (extendCol ? p.bmD / 2 : 0);
    colCutM = (colCount * colLenEachMm) / 1000;
    colWpM = (colCount * s.colH) / 1000;
    colMass = colCutM * p.colKgM;
    const sbFl = p.colD / 2 + 10, sbWb = p.colB / 2 + 10, sbCp = p.bmTw / 2 + 10;
    const xC = state.sample === 'sample4' ? 3 : s.bays * 2 * 3;
    const yC = state.sample === 'sample4' ? 3 : (s.bays + 1) * 3;
    const sC = state.sample === 'sample4' ? 1 : s.bays;
    const stubC = stubsPerBay * s.bays;
    const sbX = webX ? sbFl : sbWb, sbY = webX ? sbWb : sbFl;
    const stubSpanMm = s.width * 0.5;
    const bmWpMm = xC * s.bayLen + yC * s.width + sC * s.bayLen + stubC * stubSpanMm;
    const bmCutMm = xC * (s.bayLen - 2 * sbX) + yC * (s.width - 2 * sbY) + sC * (s.bayLen - 2 * sbCp) + stubC * (stubSpanMm - 2 * sbCp);
    d4Qty = (state.sample === 'sample4' ? 3 : s.bays * 2) + stubC;
    totalBeams = xC + yC + sC + stubC;
    bmCutM = bmCutMm / 1000; bmWpM = bmWpMm / 1000; bmMass = bmCutM * p.bmKgM;
    d1Qty = colCount; d2aQty = webX ? xC * 2 : yC * 2; d2bQty = webX ? yC * 2 : xC * 2; d3Qty = sC * 2 + stubC * 2;
  }

  const sD1 = tplPlateStats(tpls, isMoment ? 'TPL-BP-STIFF-8M24' : 'TPL-BP-4M20-PINNED', 350, 350, 20, 4, 0);
  const sD2a = tplPlateStats(tpls, isMoment ? 'TPL-MOMENT-ENDPLATE-6M20' : 'TPL-FIN-MAJOR-3M20', 100, 180, 10, 3, 0.36);
  const sD2b = tplPlateStats(tpls, isMoment ? 'TPL-MOMENT-ENDPLATE-6M20' : 'TPL-EXTFIN-MINOR-3M20', 195, 180, 10, 3, 0.36);
  const sD3 = tplPlateStats(tpls, 'TPL-COPED-FIN-3M20', 100, 170, 10, 3, 0.34);

  const eD1 = isIntentOnly ? 0 : d1Qty, eD2a = isIntentOnly ? 0 : d2aQty, eD2b = isIntentOnly ? 0 : d2bQty, eD3 = isIntentOnly ? 0 : d3Qty;
  const vD1 = sD1.volEach * eD1, mD1 = vD1 * RHO_STEEL;
  const vD2A = sD2a.volEach * eD2a, mD2A = vD2A * RHO_STEEL;
  const vD2B = sD2b.volEach * eD2b, mD2B = vD2B * RHO_STEEL;
  const vD3 = sD3.volEach * eD3, mD3 = vD3 * RHO_STEEL;
  const traySpanM = loadedDoc?.trays?.length ? loadedDoc.trays.reduce((a, t) => a + (t._wpLenMm || 0) / 1000, 0) : (s.bays * s.bayLen) / 1000;
  const mUnistrut = trayUnistrut ? Math.max(1, d4Qty) * 0.8 * 2.4 : 0;

  const rolledQty = colCount + totalBeams, rolledCutM = colCutM + bmCutM, rolledWpM = colWpM + bmWpM, rolledMass = colMass + bmMass + mUnistrut;
  const plQty = eD1 + eD2a + eD2b + eD3, vPl = vD1 + vD2A + vD2B + vD3, mPl = mD1 + mD2A + mD2B + mD3;
  const mGross = rolledMass + mPl;
  const abQty = eD1 * sD1.bolts, wbJoints = eD2a + eD2b + eD3, wbQty = eD2a * sD2a.bolts + eD2b * sD2b.bolts + eD3 * sD3.bolts;
  const groutVol = 0.35 * 0.35 * 0.025 * d1Qty;
  const linearWeldM = eD2a * sD2a.weldM + eD2b * sD2b.weldM + eD3 * sD3.weldM;

  const rows = [
    { cat: 'Rolled steel', scope: 'Columns', size: `${p.colSec} (${p.grade})`, qty: colCount, unit: 'pcs', lv: `${colCutM.toFixed(3)} m`, mass: colMass.toFixed(3), basis: 'Gross cut length x catalogue kg/m', cls: '' },
    { cat: 'Rolled steel', scope: 'Beams', size: `${p.beamSec} (${p.grade})`, qty: totalBeams, unit: 'pcs', lv: `${bmCutM.toFixed(4)} m`, mass: (bmMass + mUnistrut).toFixed(3), basis: trayUnistrut ? 'Beams + 41x41 Unistrut tray supports (H2)' : 'Gross cuts excluding cope deductions', cls: '' },
    { cat: 'Rolled steel subtotal', scope: `${rolledQty} physical members`, size: '', qty: rolledQty, unit: 'pcs', lv: `${rolledCutM.toFixed(4)} m`, mass: rolledMass.toFixed(3), basis: `Workpoint length ${rolledWpM.toFixed(3)} m`, cls: 'sub' },
    { cat: 'Base plate', scope: isMoment ? 'D1M (Moment)' : 'D1', size: `${p.grade} ${sD1.dimLabel}`, qty: eD1, unit: 'pcs', lv: `${vD1.toFixed(4)} m3`, mass: mD1.toFixed(3), basis: isIntentOnly ? 'Excluded (H6 Intent Only)' : `From template (7850 kg/m3)`, cls: '' },
    { cat: isMoment ? 'Moment end plate' : 'Fin plate', scope: isMoment ? 'D2M (Flange)' : 'D2A', size: `${p.grade} ${sD2a.dimLabel}`, qty: eD2a, unit: 'pcs', lv: `${vD2A.toFixed(5)} m3`, mass: mD2A.toFixed(3), basis: isIntentOnly ? 'Excluded (H6 Intent Only)' : 'Gross plate volume x 7850 kg/m3', cls: '' },
    { cat: isMoment ? 'Moment end plate' : 'Extended fin plate', scope: isMoment ? 'D2M (Web)' : 'D2B', size: `${p.grade} ${sD2b.dimLabel}`, qty: eD2b, unit: 'pcs', lv: `${vD2B.toFixed(6)} m3`, mass: mD2B.toFixed(3), basis: isIntentOnly ? 'Excluded (H6 Intent Only)' : 'Gross plate volume x 7850 kg/m3', cls: '' },
    { cat: 'Coped fin plate', scope: 'D3', size: `${p.grade} ${sD3.dimLabel}`, qty: eD3, unit: 'pcs', lv: `${vD3.toFixed(5)} m3`, mass: mD3.toFixed(3), basis: isIntentOnly ? 'Excluded (H6 Intent Only)' : 'Gross plate volume x 7850 kg/m3', cls: '' },
    { cat: 'Plate subtotal', scope: 'Structural connection plates', size: '', qty: plQty, unit: 'pcs', lv: `${vPl.toFixed(6)} m3`, mass: mPl.toFixed(3), basis: isIntentOnly ? 'Connections by fabricator' : 'Provisional gross mass estimate', cls: 'sub' },
    { cat: 'Gross steel subtotal', scope: 'Rolled members + plates', size: '', qty: rolledQty + plQty, unit: 'pcs', lv: '', mass: mGross.toFixed(3), basis: isMoment ? 'Moment frame basis (H6)' : isIntentOnly ? 'Intent only basis (H6)' : 'Provisional design gross tonnage', cls: 'total' },
    { cat: 'Anchor bolts', scope: isMoment ? 'D1M' : 'D1', size: p.abSpec, qty: abQty, unit: 'pcs', lv: '', mass: '', basis: `${sD1.bolts} per column base template`, cls: '' },
    { cat: 'Web / joint bolts', scope: isMoment ? 'D2M+D3' : 'D2A+D2B+D3', size: p.wbSpec, qty: wbQty, unit: 'pcs', lv: '', mass: '', basis: `${wbJoints} bolted joints`, cls: '' },
    { cat: 'Bolt subtotal', scope: 'Fasteners only', size: '', qty: abQty + wbQty, unit: 'pcs', lv: '', mass: '', basis: 'Bolt counts without nut/washer mass', cls: 'sub' },
    { cat: 'Grout', scope: 'D1 Base', size: `Grout ${sD1.dimLabel}`, qty: d1Qty, unit: 'pads', lv: `${groutVol.toFixed(5)} m3`, mass: '', basis: 'Source pad volume only', cls: '' },
    { cat: 'Declared linear weld', scope: 'Joints', size: `${isMoment ? '8' : '6'} mm fillet`, qty: wbJoints, unit: 'joints', lv: `${linearWeldM.toFixed(3)} m`, mass: '', basis: 'Sum of template weld seams', cls: '' },
    { cat: 'All-around weld', scope: isMoment ? 'D1M' : 'D1', size: `${isMoment ? '8' : '6'} mm fillet`, qty: eD1, unit: 'joints', lv: '', mass: '', basis: 'Column perimeter weld seam', cls: 'warn' },
    { cat: 'Reference excluded', scope: loadedDoc?.pipes?.length ? `D4 trays (${traySpanM.toFixed(1)}m) & ${loadedDoc.pipes.length} pipe` : 'D4 cable tray clips', size: 'Electrical / Piping', qty: d4Qty + (loadedDoc?.pipes?.length || 0), unit: 'instances', lv: '', mass: '', basis: trayHold ? 'HOLD pending Electrical interface (H2)' : 'Reference discipline; excluded from structural MTO', cls: 'warn' },
  ];
  return { rows, rolledMass, mPl, mGross, totalBolts: abQty + wbQty, linearWeldM, d1Qty, d2aQty, d2bQty, d3Qty, d4Qty, sD1, sD2a, sD2b, sD3 };
}
