# DWF export

| File | Task |
|---|---|
| `write-dwf.js` | The normal way: the solids of the 3D view, or the lines of a drawing, as a DWF file |
| `solid-scene.js` | Parts to the scene of the writer: one closed shape for each part, groups, names, properties |
| `drawing-rows.js` | Lines of a drawing to thin bars |
| `export-dwf.js` | The second way: shapes made from UXML by the rules of a schema, with a report |
| `dwf3d-kernel.js` | The writer itself, version 0.7.0, prebuilt and minified |

`dwf3d-kernel.js` came with pull request 128 as a built file. Its source is not in this repository, so change it
there and copy the build, not here. It packs the ZIP part of the file with fflate (MIT licence, Copyright Arjun Barrett).
It has no network, storage or page access. Its scene format is `scene-ir-v2`: `prototypes` (shapes by ID), and a tree of
nodes with `name`, `prototypeId`, `transform` (16 numbers by columns), `material` and `properties`.

What a viewer needs, and the kernel does not check: two objects of one group must not have the same name
(`namesOnce`), because a viewer then sees one object.

The files are read back by `js/popups/iso/iso-dwf-reader.js` in `tests/dwf-export.test.mjs` and in
`tests/site/dwf-export-browser.mjs`.
