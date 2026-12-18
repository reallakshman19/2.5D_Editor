import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {projectTextPrimitive} from '../../formats/dxf/render/dxf-text-renderer.js';
import {cleanMTextFormatting,parseMTextRuns} from '../../formats/dxf/render/annotations/mtext-format.js';
import {nativeTextCorners} from '../../formats/dxf/spatial/native-selection-geometry.js';

test('literal MTEXT paragraphs and reference width drive display and picks while preserving drawing bytes',async()=>{
 const raw=String.raw`First\nSecond\PThird\\nLiteral`;
 const formatted='First\nSecond\nThird\\nLiteral';
 assert.equal(cleanMTextFormatting(raw),formatted);
 assert.equal(parseMTextRuns(raw).cleanText,formatted);
 const bytes=await readFile(new URL('../../test/benchmark-piping-rack.dxf',import.meta.url));
 const doc=DxfDocumentParser.parse(bytes);
 const note=doc.entities.find(e=>e.type==='MTEXT'&&e.attributes.text?.includes('PIPING RACK PR-01'));
 assert.equal(note.attributes.rectWidth,5000);
 const projection=projectTextPrimitive(note,{});
 assert.ok(projection.lines.length>4);
 assert.match(projection.lines.join(' '),/PIPING RACK\s+PR-01.*NATURAL GAS.*65 degC/);
 assert.ok(projection.bounds.max.x-projection.bounds.min.x<7000);
 assert.deepEqual(nativeTextCorners(note),projection.bounds.corners);
 assert.ok(bytes.equals(Buffer.from(DxfDocumentWriter.writeBytes(doc))));
});
