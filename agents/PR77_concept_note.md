# DWG engineering concept note — PR77
## Goal
Open genuine binary DWG in the existing production CAD editor, retain exact original source and safe identity, edit using native commands, and emit actual standalone binary DWG rather than a renamed DXF file. Do not merge before explicit owner approval.

## Architecture
File → signature, immutable bytes and SHA-256 → isolated local WASM codec → DXF projection → existing native CAD authority/session, renderer, commands and history. Stored original is authoritative for native edits; compare original and edited projection, resolve exact hex handle plus owning object/space, check baseline values, patch the native binary object, encode and re-read. Compare known fields and inventory identity; report unknown fields, never promise full retention from self-reopen. Original DWG recovery record includes the blob, hash, version, projection and inventory; reverify source hash during reload. Conversion creates a separate copy; it never silently clears dirty state.

Use pinned LibreDWG 0.13.3 for working AC1015 native writer; reader also probes AC1018/21/24/27/32. Latest LibreDWG build exhausted memory; stable library delivers actual R2000 native writes, not modern output. Build locally with DWG_LIBREDWG_SOURCE=/path/to/pinned/checkout tools/dwg/build-codec.sh under Emscripten 4.0.23. tools/dwg/prepare-reader.sh is pinned reader-only fallback. GPL licensing requires separate deployment/distribution decision; generated artifacts ignored by Git. Independent native libdxfrw is used to read actual files, not verify by producer alone.

## Honest scope
Native patch supported source fields only; no full object retention claim, no arbitrary nested edits, no modern-version write claim. New geometry-only native API uses explicitly remapped handles/layer/styles and only LINE/CIRCLE/ARC/POINT model geometry. Separate experimental full conversion currently fails independent reader. Warnings and existing DXF fallback are preferred to hiding loss.

## Replay
tools/dwg/inventory.mjs, probe.mjs, project-replay.mjs, engineering-replay.mjs, identity-replay.mjs, curve-replay.mjs, simple-replay.mjs, multi-edit-replay.mjs, version-matrix.mjs and bench.mjs execute real corpus data and create machine-readable receipts. tests/dwg/browser.test.js uses real Chromium/Firefox where available and actual app upload/save. Corpus paths pinned in tests/dwg/corpus.json. Never replace missing real sources or unsupported version writes with synthetic results.

## Next direction
Alternative reader/writer MCDA prioritizes qualified native writer for R2004/R2010+ and independent interoperability, not another DXF editor or a disguised format. Add semantic custody for 20 entity/object families, including opaque fields and extension dictionaries; prove nested edits without weakening source owner checks. Add independent holdouts, native CAD audit, 100k authentic model, browser file delivery on supported Chromium+Firefox, and exact engineering timing pairs before approval.
