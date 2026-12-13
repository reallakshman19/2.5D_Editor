# PR41 — Unified engineering workspace

## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Converge PR38 common geometry and PR39 audit corrections |
| Source | PR38 / PR39 |
| PR | 41, draft OPEN |
| Branch | feat/unified-engineering-workspace |
| Base | a7219e32d97538ee66a3b1af0a36417205f5460b |
| Foundation | 926a686c386dc756fb6ccbff053efa4802a9fddc |
| Incoming | 24b7dc71bae8fddf290830bca893fc98e32d1560 |
| Stage | 2 — integration implementation |
| Last completed | 1 — initialize and open draft |
| Engineering status | IN_PROGRESS, exact rotated exchange validated; camera fit and latency attribution pending |
| Exact next action | Replay exact rotated project reopen and inspect instrumented pointer stage timings |

Current HEAD: resolve branch for exact integration SHA. Handover in 60 seconds: 18 nonoverlap files ported as exact blobs; eight shared files reconciled. No source branch changed. Highest risk: support advisory ownership and shared preview lifecycle. No main merge.

## 1. Mission and Engineering Intent
One authoritative editable geometry per active domain; retain separate renderers, common source IDs, transfer, transaction history and preview purity. Preserve camera and HUD corrections, SJSON intake, schematic valve and support preview. No solver change, duplicate models, mocks or new release gates.

## 2. Mission Status
| Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| INT-01 convergence | P0 | IMPLEMENTED | 2 | 26 PR39 paths; 18 exact and 8 reconciled |
| INT-02 command parity | P0 | VALIDATED | 2 | 31/31 connected scenarios, six signed drags, three rings and PR39 4/4 groups at 870a381c |
| INT-03 physical geometry | P0 | VALIDATED | 2 | R22-A schematic flanges: missing explicit clock UI addressed; replay pending |
| INT-04 exchange | P0 | VALIDATED | 2 | 35/35 mixed DXF, 12/12 LINE on three predecessors, exact rotated UXML and editable reopen PASS b5e46a5a |
| INT-05 performance | P1 | IN_PROGRESS | 2 | 300 interactions |

## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| DEC-001 | Decision | P0 | ACCEPTED | PR38 foundation; port PR39 without changing source branches | Yes |
| DEC-002 | Decision | P0 | IMPLEMENTED | Preserve PR38 fit bounds, orientation default, pending preview, source selection and disposal; adopt PR39 explicit fit and warning sync | Yes |
| DEC-003 | Decision | P0 | IMPLEMENTED | Existing coordinator tool reset retained; add public shell reset API; track 3D right drag excursion, not final delta only | Yes |
| RISK-001 | Risk | P0 | INVESTIGATING | combined runtime and eight shared files | Yes |
| ISS-001 | Defect | P0 | VALIDATED | assembly UI omitted explicit bolt clock required by flangePhysicalProfile; optional no-default control now forwards to existing layout, compact test checks 9 source dimensions, clock, mating face and wall for each flange | Yes |
| RISK-002 | Risk | P0 | INVESTIGATING | advisory support not authoritative topology; copy/rehost/delete/export semantics | Yes |
| RISK-003 | Risk | P0 | INVESTIGATING | schema envelope and source custody | Yes |

Validation: no local git/network or D-drive browser available in this session; use existing CI. Five critical + two general falsifiers required; not yet run on integration candidate. No qualification infrastructure added.

### INT-03 first correction
Actual source trace: catalogue-assembly-planner chosen() omitted boltClockDeg; catalogue-assembly-layout already propagates explicit signed clock and mating face; flangePhysicalProfile / hubFlangeProfile reject bolted geometry without finite clock. Added optional user-entered angle, no fabricated default or insertion blocker. Compact benchmark explicitly enters 30 degrees and compares both flange profiles and physical mesh. This is a targeted correction, browser outcome pending. Prior integration commit 34b60fea5fa06b14475e198fca32234aef72567f.

### INT-01 combined checkpoint
Integration 34b60fea: actual compact browser log PASS 6/18/20, one network, 20 history cycles, zero geometry or application errors (run 49121539339); CAD contract checks passed. Existing no-large-modules check failed viewer-tab.js after convergence (run 49121539300). Extracted non-CAD keyboard delete routing to existing viewer-route-ops module without changing behaviour. No gate alteration. Current Viewer line count 595. R22 clock change b9ced0f5 awaits actual browser result. Combined PR39-specific browser replay and five graphical edits remain outstanding.

### INT-02 / INT-04 — actual failure-driven correction
Exact prior HEAD 3483ca699850b6f8e404c44e49a7c446b8c2b433: six workflows green but D-drive raw connected receipt 25/28: three axis drag failures, intended delta 0 on X/Y/Z. Compact receipt PASS, two physical flange walls, zero flange warnings, 20 history cycles; 12/12 native LINE exchange and 24/24 industrial interoperability observations. ISS-002: local draft custody variable `basis` shadowed engineering WCS/render basis, so attachNativeGizmo received null at construction. Separate immutable engineeringAxisBasis from draftCustody; same mapping for arrows, planes and rings. Extend actual pointer loop to six signed 100 mm cases with independent direction dot product, visible handle pick, exact 25 mm snap, preview purity, all-node coordinate and connection checks and undo. Ring normals independently checked. ISS-003: advisory-only copy previously assigned source.routeId even when original lacked it. Separate strict and advisory membership, remap advisory host only, test copy does not promote custody. ISS-004: informational preview summary was counted as warning; count actual warning entries, not summary alone. Existing compact workflow now replays existing connected browser and PR39 tests as advisory (no release gate); isolated Playwright path corrected. All new code runtime results pending. Next: inspect raw signed drag and ring receipts, PR39 audit results and source copy suite, fix findings; verify real industrial support copy/reopen, DXF mixed fidelity, performance. No merge, no claim of full pass.

### INT-02A/B / INT-03 / INT-04 / INT-05 consolidated batch
Pinned 51d67768 targeted raw logs: 31/31 connected cases, six signed ±100 mm pointer moves exactly, ring angles 29.999992 / 29.999986 / 30.000028 degrees, two SJSON/support custody tests pass, three of four PR39 browser groups pass. F-AUD-07 stopped at floating HUD locator, while actual desktop default is docked (workspace settings). Explicitly choose floating in the test, no default change. Five actual pointer gestures on constructed compact20 model: three signed translations and two rotations with cross-view apply, compare all source IDs, node coordinates, connection IDs, fitting dimensions, support coordinates, preview purity and undo. Existing compact project save/reopen after restoration retained. 30 mixed native DXF cases (six types × five WCS moves), including inclined OCS, bulges, nested mirrored insert and ellipse; exact raw independent entity/definition and group-code comparison after edit/undo/redo; no new release gate. LINE witness now checks section closure, EOF, layer, hex handles and rejects unexpected non-LINE. Performance baseline 3483ca69 (300 pointer operations): 1k mixed Viewer/3D p95 36.1/32.6ms; 10k line 43.6/32.4ms; 50k mixed 131.1/38.6ms. Actual Viewer selection was rebuilding inspector and highlighting twice for native hits: eliminate duplicate single-entity panel render and transient highlight when coordinator already owns final native selection. Same existing 300 pointer benchmark rerun, no claimed speedup until actual receipts. Latest implementation runtime pending. No merge.

### INT-06/07/08 failure-driven continuation
Actual 870a381c compact run 49128808846: PR39 four browser groups passed, connected 31/31, three compact translations passed with 20 components and 22 connected route nodes; rotation witness falsely required old segment orientation even though rotated XYZ correctly changes classification. Independent expected orientation now calculated from transformed endpoints, all other segment properties still exact. Mixed DXF 25/30: all five ELLIPSE moves failed field-overlay serialization; source codec omitted extrusion, generic conic transform introduced it with changed geometry representation. ISS-005 production correction: decode explicit native ellipse normal (DXF-defined +Z when omitted), generated writer preserves normal, translation only changes WCS center, affine ellipse retains own source fields/order. Added five inclined partial ellipse cases with nonzero param interval, raw tags, untouched records and undo/redo/reopen. No new gate. Runtime replay pending. Preserve all existing branches. Performance not yet measured on latest optimization; do not claim improvement.

### INT-07A/08A validated; INT-08B edited exchange
61c25dd6 raw compact run 49129207311 PASS: all five graphical edits, three exact ±100mm drags and two rotations 29.999973920637487° / 30.00003847817881°; 20 occurrences, one network, 22 connected route nodes, 20 history cycles, original 42 anchors and two explicit support hosts. 31/31 connected, PR39 4/4, 35/35 mixed DXF including ten ellipse cases plus LINE witness (36/36 Node test count), two SJSON support tests. ISS-005 validated for translation. Previous test exported only after undo; edited model now captured before undo of Z rotation, with original baseline, exact 20 component/42 anchor/39 port/20 segment/2 support identities, independent rotated anchor and physical vector calculations, source record and incidence comparisons, station preservation, save/reopen and re-export of rotated and original models. This is an engineering witness extension, not a new release gate. Full latest latency/LINE replay and edited export runtime remain pending. Actual validated package archived in Drive https://drive.google.com/file/d/1NwigoR3RX5MNN3V1Uh3qaVPFZNcXKlOX/view. No merge.

### INT-08B / INT-09A — actual edited export and performance findings
5174b3cf compact artifact 16682417871: five actual edits passed; rotated UXML independently verified 20 components, 42 anchors, 39 ports, 20 segments, two explicit support hosts, six physical frame vectors; max anchor error 2.2737367544323206e-13 mm, native identities, incidence and physical dimensions preserved. Reopen exact model comparison failed solely on ten `branchDirection: undefined` properties created by unconditional rotateNetwork assignment. ISS-006: preserve optional field absence, rotate only finite existing branch vectors; no weakening of the exact reopen test. Raw failing archive https://drive.google.com/file/d/1DPRlT0yz9yOvej_Le6SmzBs9iVV6Ol-r/view. 870a381c runtime artifact 16682781432 independently extracted: 12/12 edited LINE journeys PASS (moves, rotations, copies and deletes); 300 correct pointer operations, p95 Viewer/3D 50.3/33.2 ms (1k), 73.7/33.2 ms (10k), 167.2/53.8 ms (50k), versus 36.1/32.6,43.6/32.4,131.1/38.6. RISK-004 observed latency regression, attribution unknown; do not speculate about runner contention. Add low-overhead browser-only stage observation around actual spatial queries, renderer pick/highlight, selection update and CPU WebGL submit. Original methods and receiver retained, descriptors restored, no mocks, no new gate. Stage totals inclusive, not additive; RAF timing not GPU presentation. Current checkpoint replay pending. Next: exact edited model reopen, 300 per-stage samples, measured optimization, seven camera presets and six viewport cases, IR after owner approval. No merge.

### INT-08D complete; INT-09E viewport geometry
Actual b5e46a5a compact run 49130723963 PASS; exact edited project reopen and native re-export, 20 components/42 anchors/39 ports/20 segments/2 supports, six physical vectors, max anchor error 2.2737367544323206e-13 mm. Five graphical edits, 35 mixed cases + LINE witness, four PR39 groups pass. ISS-006 resolved. Stage-profiled runtime 49130724010 has not reached scale step at this checkpoint; no performance claim. ISS-007 source geometry issue: orthographic preset sphere radius set only from vertical extent, horizontal half-width shrinks in portrait. Use current canvas aspect to fit the same sphere on both axes; existing margin retained. In perspective orientation-preserving box fit, near corners need additional distance due to depth; compute required distance per actual bounding corner and retain existing conservative minimum. Add 42 actual camera preset + Fit checks (seven × six viewports) to existing compact browser journey, verifying NDC XYZ containment, direction and up vector, clickable view controls, no horizontal overflow and exact model purity, six screenshots. Observations advisory, no new release gate. Runtime pending; compare real profiler before further performance optimization. No merge.

INT-09E immediate existing CAD contract replay 49131681734 exposed F13/F18: new perspective-only FOV computation unnecessarily executed during orthographic fit. Corrected by evaluating FOV/depth only for actual perspective camera. Existing falsifiers unchanged. Latest replay pending.
