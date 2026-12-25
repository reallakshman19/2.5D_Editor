export const DEFAULT_OCR_OPTIONS = Object.freeze({
  endpointGapTol: 0.05,
  toleranceMode: 'fixed', // fixed | partition | local; exposed in OCR HUD
  localScaleFraction: 0.12, // fraction of original chord length, exposed in OCR HUD
  overlapDedupTol: 0.03,
  collinearAngleTolDeg: 1.5,
  curveChordAngleTolDeg: 15, // maximum original-to-conic chord direction error; HUD configurable
  collinearOffsetTol: 0.04,
  circleFitTol: 0.08,
  ellipseFitTol: 0.12,
  arcFitTol: 0.08,
  polygonFitTol: 0.08,
  minArcSweepDeg: 20,
  minCircleSegments: 8,
  maxTextHeightMm: 8.5,
  minTextHeightMm: 0.6,
  textMode: 'review', // review | ocr-labels | group-poly | skip
  textRotationDeg: 0, // editable selected-word baseline angle
  textTranscription: '', // never auto-populated from classifier scores
  textConfidenceMin: 0.62,
  textMarginMin: 0.05, // visible editable best-vs-runner-up similarity margin
  replaceMode: 'replace', // 'replace' | 'archive-layer'
  archiveLayerName: '_OCR_RAW', // editable in Archive HUD
  enableCircles: true,
  enableEllipses: true,
  enableArcs: true,
  enableHexagons: true,
  enableLines: true,
});
