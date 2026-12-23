import {PCF_EDITABLE_PROJECT,isPcfDocumentAttribute} from '../../formats/pcf/pcf-attribute-contract.js';
/**
 * Single source-of-truth for all recognized PCF block-start keywords.
 * Kept in sync with pcf-parser.js COMP_TYPES and Pcfx_PcfAdapter.BLOCK_STARTS.
 */
import {pcfUnits} from '../../formats/pcf/pcf-units.js';

export const PCF_BLOCK_TYPES = new Set([
  // Core pipe components
  'PIPE', 'BEND', 'ELBOW', 'TEE', 'OLET', 'VALVE', 'FLANGE',
  'REDUCER', 'REDUCER-CONCENTRIC', 'REDUCER-ECCENTRIC',
  'COUPLING', 'CROSS',
  // Fittings / hardware
  'CAP', 'GASKET', 'BOLT', 'WELD', 'STRAINER',
  'UNION', 'BLIND-FLANGE', 'TRAP', 'FILTER', 'INSTRUMENT',
  // Supports / annotations
  'SUPPORT', 'MESSAGE-SQUARE', 'MESSAGE-CIRCLE',
]);

// Records that are not components. They belong to the document and end the component before them.
const SECTION = /^(?:CONTINUATION|MATERIALS|END-CONNECTION-[A-Z-]+|END-POSITION-[A-Z-]+)$/;
const KEYWORD = /^[A-Z][A-Z0-9-]*$/;
const indentOf = line => line.length - line.trimStart().length;

function readAttribute(line) {
  // Normal keys AND angle-bracket keys, e.g. "PIPELINE-REFERENCE  P1" and "<SUPPORT_NAME>  RST-001"
  const match = line.match(/^\s*(<[^>]+>|[A-Z][A-Z0-9_\-]*)(?:\s+(.*))?$/);
  return match ? [match[1], (match[2] || '').trim()] : null;
}

const inheritable = attrs => Object.fromEntries(Object.entries(attrs).filter(([key]) => !isPcfDocumentAttribute(key)));

/**
 * Split a PCF into component blocks and the document around them.
 * document: headerLines (verbatim), units, records (verbatim non-component sections, each with
 * the number of components that precede it) and materials (verbatim lines of the MATERIALS section).
 */
export function splitPcfDocument(text, log) {
  const lines = text
    .split(/\r?\n/)
    .map(l => l.trimEnd())
    .filter(l => l.trim() !== '');

  const blocks = [], warnings = [];
  const document = { headerLines: [], units: null, records: [], materials: [] };
  const fileAttrs = {};
  let pipelineAttrs = fileAttrs, sawPipeline = false;
  // The open section: a component block, a verbatim record, the materials list or a header.
  let state = 'header', scope = null, scopeIndent = 0, nested = false;

  const openRecord = (kind, line, indent) => {
    scope = { kind, lines: [line], after: blocks.length };
    document.records.push(scope);
    state = kind === 'pipeline' ? 'pipeline' : 'record';
    scopeIndent = indent;
    nested = false;
  };

  for (const line of lines) {
    const trimmed = line.trim(), token = trimmed.split(/\s+/)[0], alone = token === trimmed, indent = indentOf(line);
    // The saved editor project is read separately and is never source content to write back.
    if (token === PCF_EDITABLE_PROJECT) continue;

    if (state === 'materials' ? PCF_BLOCK_TYPES.has(token) && alone && indent <= scopeIndent : PCF_BLOCK_TYPES.has(token)) {
      const inherited = inheritable(pipelineAttrs);
      scope = { type: token, lines: [line], rawAttrs: { ...inherited }, inherited };
      blocks.push(scope);
      state = 'block'; scopeIndent = indent; nested = false;
      continue;
    }
    if (state === 'materials') { document.materials.push(line); continue; }

    const outside = state === 'header' || indent <= scopeIndent;
    if (alone && outside && SECTION.test(token)) {
      if (token === 'MATERIALS') { state = 'materials'; scopeIndent = indent; document.materials.push(line); }
      else openRecord('section', line, indent);
      continue;
    }
    if (state !== 'header' && nested && outside) {
      // The file indents its attributes, so a line back at keyword level starts something new.
      if (token === 'PIPELINE-REFERENCE') {
        openRecord('pipeline', line, indent);
        pipelineAttrs = { ...fileAttrs };
        const attribute = readAttribute(line);
        pipelineAttrs[attribute[0]] = attribute[1];
        continue;
      }
      if (state !== 'pipeline') {
        openRecord('unknown', line, indent);
        if (KEYWORD.test(token)) warnings.push('PCF record ' + token + ' is not a supported component; kept unchanged for export');
        continue;
      }
    }
    if (indent > scopeIndent) nested = true;

    const attribute = readAttribute(line);
    if (state === 'block') {
      scope.lines.push(line);
      if (attribute) { scope.rawAttrs[attribute[0]] = attribute[1]; delete scope.inherited[attribute[0]]; }
    } else if (state === 'header') {
      // Lines before the first block keyword are PCF header lines
      if (log) log.info?.('PCF_HEADER_LINE', { line });
      document.headerLines.push(line);
      if (!attribute) continue;
      if (attribute[0] === 'PIPELINE-REFERENCE' && !sawPipeline) { sawPipeline = true; pipelineAttrs = { ...fileAttrs }; }
      (sawPipeline ? pipelineAttrs : fileAttrs)[attribute[0]] = attribute[1];
      if (isPcfDocumentAttribute(attribute[0])) fileAttrs[attribute[0]] = attribute[1];
    } else {
      scope.lines.push(line);
      if (state === 'pipeline' && attribute) pipelineAttrs[attribute[0]] = attribute[1];
    }
  }

  document.units = pcfUnits(fileAttrs, warnings);
  for (const warning of warnings) log?.warn?.('PCF_DOCUMENT', { message: warning });
  return { blocks, document, warnings };
}

export function splitPcfBlocks(text, log) {
  return splitPcfDocument(text, log).blocks;
}
