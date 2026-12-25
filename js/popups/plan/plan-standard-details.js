// Plan Studio's own standard connection details. They are used for the built-in samples, for a model that states no
// connections (then marked provisional), and where the user picks a joint type. A file's own details always come first.
export const DEFAULT_TEMPLATES = {
  'TPL-BP-4M20-PINNED': {
    templateId: 'TPL-BP-4M20-PINNED', detailRef: 'D1', family: 'PINNED_BASE_PLATE', fixity: 'PINNED_BASE',
    parts: [{ partKey: 'BASE_PLATE', shape: 'BASE_PLATE', material: 'S355', thicknessMm: 20, lengthXjMm: 350, widthYjMm: 350, heightZjMm: 20, originLocalMm: { xj: 0, yj: 0, zj: 0 } }, { partKey: 'GROUT_PAD', shape: 'GROUT_PAD', material: 'NON_SHRINK_GROUT', thicknessMm: 25, lengthXjMm: 350, widthYjMm: 350, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: -25 } }],
    boltGroups: [{ groupKey: 'ANCHOR_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 26, rows: 2, cols: 2, firstBoltXjMm: -125, gaugeXjMm: 250, gaugeYjMm: 250, minEdgeEndMm: 50, embedmentMm: 350, projectionMm: 75 }],
    welds: [{ weldKey: 'COL_SHAFT_TO_BASE_PLATE', legMm: 6, sides: 'ARROW_SIDE', allAround: true, seamStartLocalMm: { xj: -101.6, yj: -101.8, zj: 20 }, seamEndLocalMm: { xj: 101.6, yj: 101.8, zj: 20 } }],
  },
  'TPL-BP-STIFF-8M24': {
    templateId: 'TPL-BP-STIFF-8M24', detailRef: 'D1M', family: 'MOMENT_BASE_PLATE', fixity: 'FIXED_BASE',
    parts: [{ partKey: 'BASE_PLATE', shape: 'BASE_PLATE', material: 'S355', thicknessMm: 25, lengthXjMm: 450, widthYjMm: 450, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: 0 } }, { partKey: 'GROUT_PAD', shape: 'GROUT_PAD', material: 'NON_SHRINK_GROUT', thicknessMm: 25, lengthXjMm: 450, widthYjMm: 450, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: -25 } }],
    boltGroups: [{ groupKey: 'ANCHOR_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 24, holeDiameterMm: 30, rows: 2, cols: 4, firstBoltXjMm: -165, gaugeXjMm: 330, gaugeYjMm: 110, minEdgeEndMm: 55 }],
    welds: [{ weldKey: 'COL_MOMENT_BASE_WELD', legMm: 8, sides: 'BOTH_SIDES', allAround: true, seamStartLocalMm: { xj: -101.6, yj: -101.8, zj: 25 }, seamEndLocalMm: { xj: 101.6, yj: 101.8, zj: 25 } }],
  },
  'TPL-FIN-MAJOR-3M20': {
    templateId: 'TPL-FIN-MAJOR-3M20', detailRef: 'D2A', family: 'FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FACE_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 100, heightZjMm: 180, originLocalMm: { xj: 101.6, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 151.6, pitchZjMm: 60, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'FIN_PLATE_TO_COL_FLANGE', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 101.6, yj: 3, zj: -90 }, seamEndLocalMm: { xj: 101.6, yj: 3, zj: 90 } }],
  },
  'TPL-EXTFIN-MINOR-3M20': {
    templateId: 'TPL-EXTFIN-MINOR-3M20', detailRef: 'D2B', family: 'EXTENDED_FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FLANGE_TIP_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'EXTENDED_FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 195, heightZjMm: 180, originLocalMm: { xj: 3.6, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 153.6, pitchZjMm: 60, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'EXT_FIN_PLATE_TO_COL_WEB', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 3.6, yj: 3, zj: -90 }, seamEndLocalMm: { xj: 3.6, yj: 3, zj: 90 } }],
  },
  'TPL-MOMENT-ENDPLATE-6M20': {
    templateId: 'TPL-MOMENT-ENDPLATE-6M20', detailRef: 'D2M', family: 'MOMENT_END_PLATE', fixity: 'RIGID_MOMENT',
    setbackRule: { mode: 'END_PLATE_THK', clearanceMm: 20 },
    parts: [{ partKey: 'MOMENT_END_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 20, lengthXjMm: 200, widthYjMm: 20, heightZjMm: 320, originLocalMm: { xj: 101.6, yj: 0, zj: 0 } }],
    boltGroups: [{ groupKey: 'MOMENT_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 2, firstBoltXjMm: 151.6, pitchZjMm: 80, minEdgeEndMm: 40 }],
    welds: [{ weldKey: 'BEAM_TO_ENDPLATE_WELD', legMm: 8, sides: 'BOTH_SIDES', allAround: true, seamStartLocalMm: { xj: 101.6, yj: 0, zj: -140 }, seamEndLocalMm: { xj: 101.6, yj: 0, zj: 140 } }],
  },
  'TPL-COPED-FIN-3M20': {
    templateId: 'TPL-COPED-FIN-3M20', detailRef: 'D3', family: 'COPED_FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FACE_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 100, heightZjMm: 170, originLocalMm: { xj: 3, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 53, pitchZjMm: 55, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'FIN_PLATE_TO_MAIN_BEAM_WEB', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 3, yj: 3, zj: -85 }, seamEndLocalMm: { xj: 3, yj: 3, zj: 85 } }],
  },
  'TPL-TRAY-CLIP-M10': {
    templateId: 'TPL-TRAY-CLIP-M10', detailRef: 'D4', family: 'TRAY_HOLD_DOWN_CLIP', fixity: 'BEARING_CLIP',
    setbackRule: { mode: 'BEARING_GAP_MM', clearanceMm: 14.3 },
    parts: [{ partKey: 'NEOPRENE_ISOLATION_PAD', shape: 'CLIP_BRACKET', material: 'EPDM_SHORE_70A', thicknessMm: 14.3, lengthXjMm: 60, widthYjMm: 300, heightZjMm: 14.3 }],
    boltGroups: [{ groupKey: 'HOLD_DOWN_CLIPS', grade: 'SS316', diameterMm: 10, holeDiameterMm: 11, rows: 1, cols: 2, gaugeYjMm: 320 }],
    welds: [],
  },
};
export const isStandardDetail = id => Object.hasOwn(DEFAULT_TEMPLATES, id);
export const INTENT_ONLY = 'INTENT_ONLY';
