# Audit PR3 — PCF round-trip qualification

Scope: T3.2-D1 (critical): recursive ENGINEERING-ATTRIBUTES, component leakage of file headers, MESSAGE-SQUARE text/position corruption and loss of authored editable route ownership.

## Reproduction and repair

A small external PCF with a square message before a pipe reproduced recursive growth (575, 984, 1501 bytes over three successive exports before correction). Its text split into a spurious NOTE attribute; subsequent exports treated CO-ORDS as the message. The parser now separates file-level records and engineering transport data from semantic attributes. Typed custom values survive, while conflicting native scalar edits take precedence. The writer sorts component property keys, emits the message as an explicit TEXT record, and emits only actual coordinates. Square notes without explicit coordinates use their next component's position for presentation, not fabricated geometry.

The optional version 1 ENGINEERING-EDITABLE-PROJECT header contains editor-owned routes, attached/inline components, guides, links and project properties, plus the identities of any separately imported PCF reference records. It excludes reference payloads, UXML source envelopes and edit history. The import path validates the project and regenerates its native physical PCF projection, comparing it with the file's native records before accepting ownership. A changed, malformed, unknown-version, duplicate or misplaced extension cannot replace native geometry. Such files remain reference-only and report a warning. External PCF without an extension remains reference-only. No imported/split pipes are automatically consolidated.

This is a private application extension rather than a portable editable PCF standard. A native project remains the full-fidelity format; legacy PCF without this extension, a source whose native projection is omitted, UXML source custody and extensions above 8 Mi characters are intentionally not silently promoted. CRLF is accepted; other modifications, including formatting differences, fail the conservative byte comparison. PCF with the optional header contains editor model data in addition to physical records.

## Qualification

- Nine dedicated regression tests: ten external and ten authored canonical round trips (unchanged bytes), typed attribute/native edit authority, explicit and inferred annotation locations, mixed source/reference separation, route identities and connections, physically tangent catalogue elbow, node edit/undo, text/byte/chunk equivalence, malformed and stale metadata rejection, six industrial geometries and a 1,000-pipe split-route round trip.
- Local broader regression: 420/430 passed; ten blocked by the absent generated pinned catalogue manifest. All ten are required by the hosted pinned-catalogue job.
- The module-size gate passed.
- Local browser execution is blocked by the missing Chromium executable behind the installed launcher. Hosted CI explicitly installs Chromium; separate blocking tests qualify the modules and the actual full viewer entry point.

No production merge is authorized by these local results alone. PR #113 must complete and its raw CI evidence must be verified before PR3 can target main.
