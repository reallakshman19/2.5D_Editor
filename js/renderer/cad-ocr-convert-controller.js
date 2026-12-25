/**
 * js/renderer/cad-ocr-convert-controller.js
 *
 * Full-sync compatibility wrapper for Node tests (workerFactory: null).
 */
import { runOcrRequest } from '../../runtime/cad/ocr-analysis-protocol.js';
import { CadOcrConvertControllerCore } from './cad-ocr-convert-core.js';

export class CadOcrConvertController extends CadOcrConvertControllerCore {
  constructor(options = {}) {
    super({ directRunner: runOcrRequest, ...options });
  }
}
