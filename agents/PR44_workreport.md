# PR44 — Unified CAD Runtime R01 work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Scalable native CAD execution; PEFS import unresponsive |
| Source | Owner PEFS_improved(1).dxf; Unified CAD Runtime R01 concept |
| PR | 44 (draft) |
| Branch | feat/unified-cad-runtime-r01 |
| Base commit | 428d3d19ccd25888c435a3690c8c6924afe17259 |
| Current HEAD | B02 candidate commit containing this report; predecessor 1126dd7 |
| PR status | OPEN DRAFT |
| Stage | 3 B02 staged scene and planar batching |
| Last completed | B01 (9/9 falsifiers, 474 pass / 1 skip) |
| Engineering status | B02 candidate; F17 corrected; exact CI and actual source app replay pending |
| Exact next action | Run exact B02 CI and actual PEFS browser replay; then reconcile worker transport |
Handover: one staged candidate authority, same native parser and geometry, cancellable cooperative parsing/projection/indexing. Existing production native line pages already batch eligible splines/lines; do not reinvent. No true worker migration yet: legacy controllers still directly read native class instances. Initial GPU scene preparation now yields through the same native scene builder and line-page generator. Detached candidate atlas/scene adopted only after preparation; cancellation disposes resources. Conservative same-plane mesh pages batch nonconflicting transparent hatch fills/atlas labels; hatch outlines reuse line pages. Bulk spatial tree, GPU submission and full edits remain synchronous. Actual PEFS has 2196 one-loop solid hatches (2189 color 7, seven color 8), 1389 texts / 583 unique strings. Actual-source 200-curve replay found 263,940 legacy adaptive points; 0 point-coordinate differences after prepared-basis reuse. Native spline/hatch extrema and deferred selection samples avoid retaining those dense arrays; hatch display chord tessellation is separated from engineering measurement. PR43 branch 10 ahead/1 behind main; reconcile later, do not merge.
## 1. Mission and Engineering Intent
No source flattening, no file limit, no new parser or CAD kernel. Preserve original raw bytes, mathematical curves, selection and editing. Cooperative execution is transitional toward worker authority and progressive GPU publication, not proof of fully responsive application.
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Original PEFS audit | P0 | VALIDATED | 1 | ezdxf 33037, 0 errors/fixes |
| Spline preparation reuse | P0 | IMPLEMENTED | 2 | same de Boor evaluation, once per sampling invocation |
| Cooperative parse/project/index | P0 | IMPLEMENTED | 2 | generator plan, staged atomic publication, production DXF route |
| True worker runtime | P0 | NOT_STARTED | 3 | migration of direct UI document reads remains |
| GPU batching | P0 | IMPLEMENTED | 3 | staged outline + conservative planar mesh pages; CI pending |
| Actual browser replay | P0 | INVESTIGATING | 3 | source available; repository checkout DNS unavailable |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | IN_PROGRESS | Synchronous import | yes |
| ISS-002 | defect | P0 | IMPLEMENTED | Repeated spline basis preparation | yes |
| ISS-003 | defect | P0 | IN_PROGRESS | Unbatched hatch/text and precision-dependent page fallbacks | yes |
| RISK-001 | risk | P0 | ACCEPTED | Divergent PR43 ancestry | yes |
| RISK-002 | risk | P0 | ACCEPTED | Large single entity, bulk tree, block/table parse and GPU publication still synchronous | yes |
| DEC-001 | decision | P0 | ACCEPTED | Same native generator plan for synchronous and cooperative paths | yes |
| DEC-002 | decision | P0 | ACCEPTED | Reuse existing line-page batching; no parallel writable model | yes |
## 4. Validation
B01 9/9 passed, 474 regression pass / 1 skip. B02 adds seven real Three.js page falsifiers and one session cancellation test, wired existing CI. First B02 head 1126dd7 failed pre-existing F17 atlas disposal regression (job 152161080593): reverted unbounded standalone overflow allocation to preserve bounded atlas contract; record exhaustion in actual browser harness; progressive atlas residency deferred to B04. Added original-hash browser harness tests/pefs-b02-browser.mjs, no DXF uploaded to GitHub. Existing CI publishes small exact tracked source/Three archive for offline replay; not a new gate. Current candidate tests pending. Actual full PEFS candidate replay harness not run because checkout DNS unavailable. Independent original-source sample: 100 standalone and 100 hatch splines, zero coordinate mismatches; estimated 16.9M standalone samples + 12.8M per hatch pass; estimates not measured full-model allocations. No claims of performance gains until observed. No merge without explicit Approved.
## 5. Next packages
1. Run nine critical/general tests and actual PEFS profile (six phase groups).
2. Progressive scene construction and existing page allocation/selection profiling.
3. Hatch/text batching with exact ID and order mapping.
4. Worker-backed authority migration and cancellation/revision tests.
5. Real browser PEFS/ASIM/rack interoperability plus scale and recovery.
