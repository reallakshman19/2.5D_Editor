import { DxfTokenStream } from './dxf-token-stream.js';
import { DxfDocument } from '../model/dxf-document.js';
import {drainCadSteps} from '../../../core/cad-work-slices.js';
import { indexSourceSteps, indexSectionsSteps } from './dxf-source-index.js';
import { parseHeaderSection, parseTablesSection, parseBlocksSection, parseEntitiesSectionSteps } from './dxf-section-parser.js';

/** Preservation-first native parse. No source handle allocation, geometry conversion or CEG. */
export class DxfDocumentParser {
  static parse(input, options = {}) {return drainCadSteps(this.parseSteps(input,options));}
  static *parseSteps(input, options = {}) {
    const stream = options.preparedSource?yield* DxfTokenStream.restorePreparedSteps(input,options.preparedSource):new DxfTokenStream(input,{defer:true});
    if(!options.preparedSource)yield* stream.prepareSteps();
    const doc = new DxfDocument({
      id: options.documentId,
      tokenStream: stream,
      source: {
        fileName: options.fileName || 'untitled.dxf',
        acadVersion: stream.acadVersion,
        encoding: stream.encoding,
        declaredCodepage: stream.declaredCodepage,
        newline: stream.newline,
        format:stream.binary?'binary':'ascii',binaryCodeWidth:stream.binaryCodeWidth,
        inputKind: stream.inputKind,
        byteFidelity: stream.inputKind === 'bytes' ? 'exact-input-bytes' : 'provided-utf8-text',
      },
    });
    doc.diagnostics = stream.diagnostics;
    if (stream.diagnostics.some(d=>d.code==='INVALID_BINARY_TAG')) return doc;
    yield* indexSourceSteps(stream, doc);
    const sections = yield* indexSectionsSteps(stream, doc);
    const structuralErrors = new Set(['INVALID_GROUP_CODE', 'MISSING_GROUP_VALUE', 'NESTED_SECTION', 'SECTION_NAME_MISSING', 'UNEXPECTED_ENDSEC', 'UNTERMINATED_SECTION', 'EOF_MISSING', 'DATA_AFTER_EOF', 'ORPHAN_TAG']);
    if (doc.diagnostics.some(d => d.severity === 'error' && structuralErrors.has(d.code))) return doc;
    // Semantic-invalid records remain inspectable, but never become editable/savable native documents.
    for (const section of sections) {
      yield {phase:'Decoding '+section.name};
      const view = stream.substream(section.bodyStart, section.end);
      if (section.name === 'HEADER') parseHeaderSection(view, doc);
      else if (section.name === 'TABLES') parseTablesSection(view, doc);
      else if (section.name === 'BLOCKS') parseBlocksSection(view, doc);
      else if (section.name === 'ENTITIES') yield* parseEntitiesSectionSteps(view, doc);
      else if (section.name === 'OBJECTS' || section.name === 'CLASSES') {
        const target = section.name === 'OBJECTS' ? doc.objects : doc.classes;
        for(const r of doc.raw.records){
          if((r.ordinal&255)===0)yield {phase:'Decoding '+section.name,completed:r.ordinal,total:doc.raw.records.length};
          if(r.span.start>section.span.start&&r.span.end<=section.span.end&&r.type!=='ENDSEC')target.push(r);
        }
      }
    }
    return doc;
  }
}
