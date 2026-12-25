import { splitPcfBlocks }     from '../../js/vendor/splitPcfBlocks.js';
import { parsePcfText }       from '../../js/vendor/parsePcfText.js';
import { normalizePcfModel }  from '../../js/vendor/normalizePcfModel.js';
import { toGenericComponent }  from '../../core/component-model.js';
import { pcfComponentsToCeg } from '../../formats/pcf/pcf-to-ceg.js';

export function parsePcf(text, log) {
  if (!text || typeof text !== 'string') {
    log.error('PCF_PARSE_FAIL', { message: 'Input text is empty or invalid' });
    return [];
  }

  try {
    log.info('PCF_PARSE_START', { lineCount: text.split('\n').length });

    const parsed     = parsePcfText(text, log);
    const model      = normalizePcfModel(parsed, log);

    const rawComponents = (model.components || []).map(comp => toGenericComponent(comp));
    const { graph, components } = pcfComponentsToCeg(rawComponents, { name: 'PCF Import' });

    log.info('PCF_PARSE_DONE', {
      componentCount: components.length,
      cegComponentCount: Object.keys(graph.components || {}).length,
      anchorCount: Object.keys(graph.anchors || {}).length,
      warnCount: log.count('WARN'),
    });

    return components;
  } catch (err) {
    log.error('PCF_PARSE_ERROR', { error: err.message });
    return [];
  }
}
