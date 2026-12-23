import { splitPcfDocument } from './splitPcfBlocks.js';

export function parsePcfText(text, log) {
  const { blocks, document, warnings } = splitPcfDocument(text, log);

  const parsed = {
    meta: {
      sourceFile: 'unknown',
      lineCount: text.split('\n').length,
    },
    blocks,
    document,
    warnings,
  };

  return parsed;
}
