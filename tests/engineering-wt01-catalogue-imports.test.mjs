// WT-01: the catalogue dialog used nominalSizeLabel without importing it (SP-05), so the
// dialog threw before drawing its pipe-record buttons. Guard: every nominal-size helper the
// dialog calls is imported.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('designer-catalogue imports every nominal-size helper it calls', async () => {
  const src=await readFile(new URL('../js/ui/designer-catalogue.js',import.meta.url),'utf8');
  const imported=new Set((src.match(/import\s*\{([^}]*)\}\s*from\s*'[^']*nominal-size\.js'/)?.[1]||'').split(',').map(s=>s.trim()).filter(Boolean));
  for(const name of new Set(src.match(/\bnominalSize\w+(?=\()/g)||[]))assert.ok(imported.has(name),name+' is called but not imported');
});
