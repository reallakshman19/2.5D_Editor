import { autoSuggestOcrOptions, analyzeOcrConversion, deriveOcrConversionPlan } from '../../core/geometry/ocr-reconstruct/index.js';
import { captureOcrRecords, ocrContext, sameOcrContext } from './ocr-analysis-capture.js';
export { captureOcrRecords, ocrContext, sameOcrContext };

const automaticKeys = ['endpointGapTol', 'overlapDedupTol', 'collinearOffsetTol', 'circleFitTol', 'ellipseFitTol', 'arcFitTol', 'polygonFitTol'];
function executeRequest({ records, options, auto = false, overrides = {} }, analyze) {
  const effective = { ...options };
  if (auto) {
    const suggested = autoSuggestOcrOptions(records);
    for (const k of automaticKeys) effective[k] = suggested[k];
  }
  Object.assign(effective, overrides);
  return { options: effective, plan: analyze(records, effective) };
}
export function runOcrRequest(request) { return executeRequest(request, analyzeOcrConversion); }
export function runOcrTransportRequest(request) { return executeRequest(request, deriveOcrConversionPlan); }
