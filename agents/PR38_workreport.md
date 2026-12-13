# Shared geometry editing — work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Seamless 3D ↔ 2.5D ↔ 2D editing of original geometry |
| Source task | Owner direction, 2026-12-13 |
| PR | 38 |
| Branch | feat/shared-geometry-editing |
| Base commit | a7219e32d97538ee66a3b1af0a36417205f5460b |
| Current HEAD | 9ecfc7ce47aa39e71d9e43ee50a3834a5d138842 (production); resolve live PR ref |
| PR status | Draft OPEN |
| Current stage | 2 — implementation |
| Last completed stage | R05 native WCS and catalogue transfer, source feature selection |
| Engineering status | IN_PROGRESS; R04 panel and engineering history observed; native selection defect corrected in R05, runtime pending |
| Exact next action | Inspect R05 actual native/catalogue transfer; complete TopoFix/secondary attachment and screen snaps |
## Handover in 60 seconds
R04 exact documentation successor 5996e7b99c3e366c8d1c0c42a1946c57d62b1461 artifact 16656615912, 53 files. Actual cross-view endpoint/Copy preview and cancellation journey returned, 7/7 camera presets, 4/4 panel transitions, 100/100 history cycles, 37 exact support positions/139 occurrences. Support placement eligible=0/results=[], NOT_RUN. Native DXF first commit moved Z 10→35, Undo restored 10; following Move failed 10!==11 with selection cleared. RCA: viewer coordinator _afterHistoryStep cleared selection even for surviving entities. R05 corrects retention and adds same native WCS control adapter to Viewer, transfer guarded by exact native session/document/revision and complete ordered selected IDs. Catalogue insertion/replacement shares source row/payload, explicit station/orientation and stable engineering command identity; current model reprepare. Exact other source route/span start/mid/end snap, no off-plane flattening or implied topology.
24/24 executed Node v22.16.0 direct falsifiers on exact published blobs c570958eeb0242bdbe44d04174223520755006fb and 21b62795100a973738abc0307d7580f41a5a0dfa: 13 native/engineering transfer identity, revision, selection, immutable input and one-shot cases; 11 source-model feature and invalid/off-plane cases. Actual R05 Chromium, native reverse transfer, catalogue transfer, full exchanges and performance remain pending.
Highest residual risk: actual native and catalogue view handoff plus source fidelity; R06 remaining five: CM02-D TopoFix and secondary network/restraint/attachment session adapters and actual native/catalogue/support draft cases (at least 12 distinct switch journeys, source-eligible support fixture required); CM03-D screen-space source port/feature snapping with actual 30 cases, explicit tolerance and no inferred connection; CM04-D eight operations in three representations, 24 actual workflows; CM05-D 12 native/engineering DXF/UXML/project roundtrips with actual coordinates and identities; CM06-D 300 comparative interactions and independent review. Retire R04 panel and endpoint transfer as proven at that revision. No solver, artificial gates, duplicate model or merge.
## 1. Mission and Engineering Intent
One editable source per active domain, not one flattened universal document. 2D/2.5D/3D are views; native DXF and engineering route topology remain distinct authoritative domains. Use same transaction/undo/export, no implicit depth loss, mocks, gates, merge or solver changes. Pending edits may be cancelled on switch initially; seamless draft continuation is subsequent work.
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| CM-A common identity and selection | P0 | VALIDATED | 2 | 10/10 direct checks; bounded CM01 cross-view journey returned |
| CM-B common editing command and preview | P0 | IN_PROGRESS | 2 | R04 endpoint/Copy witnessed; R05 native/catalogue transfer implemented, runtime pending |
| CM-C working planes and snapping | P0 | IN_PROGRESS | 2 | R05 exact source-span feature selection, 11 direct checks; screen-space snap outstanding |
| CM-D cross-view history, publication and exchange | P0 | IN_PROGRESS | 2 | R04 100 history pairs; native history selection corrected; 12 exchanges outstanding |
| CM-E performance and UI | P1 | IN_PROGRESS | 2 | data-only handoff; current comparative measurements pending |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | INVESTIGATING | Independent view selection | yes |
| ISS-002 | Defect | P0 | INVESTIGATING | Divergent editing UI and preview lifecycle | yes |
| RISK-003 | Risk | P0 | ACCEPTED | Projection cannot silently erase XYZ depth | yes |
| DEC-004 | Decision | P0 | ACCEPTED | Keep existing engineering and native CAD engines as domain authorities | yes |
| ISS-005 | Defect | P0 | VALIDATED | R04 actual panel typed results and visibility | yes |
| ISS-009 | Defect | P0 | IMPLEMENTED | Preserve surviving native selection on history | yes |
| IMP-010 | Improvement | P0 | IMPLEMENTED | Native/catalogue shared draft adapters and revision custody | yes |
| IMP-011 | Improvement | P0 | IMPLEMENTED | Exact source-route/span feature selection | yes |
| QST-012 | Question | P0 | INVESTIGATING | Eligible source support relocation case unavailable in R04 | yes |
## 4. Evidence
Source inspection only at initialization; browser not run.

## 5. CM01 implementation
Shared source-ID selection uses existing native session manager and one engineering selection manager. 3D retains only presentation mirror, reconciled on activation/publication; viewer selection can carry multi-selection and primary. Viewer inspector/context now expose same existing geometry editing UI kernels for Move/Rotate/Copy/Delete/endpoint/reroute/attachment/profile. Same authoritative engine, preview overlay and history. Inactive view draft cancelled; cross-view draft continuation and explicit working-plane constraints remain next work. Added source selection tests and real Chromium view switching journey (pending). No merge.

CM01 integration: inactive viewer only stores selection; no repeated hidden inspector rebuild or hidden scene materialization on 3D click. Activation reconciles current IDs; stale edit drafts cleared on revision change. Actual ASIM browser test now performs 2D plan endpoint preview/apply, 2.5D and 3D geometry equality, cross-view Undo/Redo and exact full-model restoration. Pending execution.

Direct checks on exact production source: 10/10 pass (stable primary, source identity, deleted IDs, unknown primary, invalid IDs, native domain separation, actual CAD selection manager, native removal, engineering retention, explicit reset). Browser 2D plan edit/2.5D and 3D projected geometry/Undo-Redo assertions submitted, not executed. View-specific renderers retained. No claim of seamless in-progress draft transfer yet. Next roadmap: CM02 common session; CM03 work plane/XYZ and snap; CM04 shared geometry mutation catalogue/topology/history; CM05 persistence/physical fidelity; CM06 incremental performance and independent review.

## 6. Concept and OnBoard IR R02 — documentation reconciliation
Production SHA 08ed564681fb0fa46e1d3e476bda25fb42ccf694; artifact 16654094859 has 31 members including failure JSON. Awaited auditSharedGeometryViews precedes auditR04Browser; later screenshots establish cross-view subroutine returned (one actual endpoint, full-model history checks). Later expected notice but got invoked; full runtime not passed. ISS-005: command outcome discrepancy INVESTIGATING. Separate cold-safe owner requirements from Stage 2 producer evidence; align CM01–CM06 IDs, independent source custody, exposure, three review levels, negative controls and native return. No production code changed by this documentation update. No reviewer receipt or independent assessment. Next CM02–06 per roadmap.
## 7. CM02–CM06 initial production batch
CM02 transferable endpoint, connected move, branch, rotation and reroute intent: one-shot handoff carries raw XYZ, operation, anchor, waypoints, explicit elbow records, clearance inputs, snap/plane and preview request, not model copies or prepared worker results. Incoming view re-prepares against same engine/model/owner; changed identity invalidates, Apply in flight not transferred. Non-endpoint attachment/copy/delete/native drafts remain view-local. CM03 explicit source XY/XZ/YZ/Free XYZ constraints and configurable drag increment, common math; arbitrary plane and feature snaps remain. CM04 common command receipts sequence, immediate synchronous result publication and fresh panel assertion; full parity outstanding. CM05 cross-view browser extended to transfer preview before Apply and preserve exact history. CM06 one-shot data-only transfer avoids background view rebuild; performance and independent runtime pending. Actual tests submitted, not claimed passed. No merge.

CM02 integration: Copy/Delete scope intent also transfers, including stable prepared copy identity and raw displacement; destination re-prepares rather than transfers worker output. Source feature snapping offers exact selected span start/midpoint/end, with warning rather than projected false snap outside the active plane. Native/attachment/profile/insert/TopoFix draft transfer remains outstanding. Cross-view apply/undo browser still pending. No production certification.

## 8. Executed direct checks and next reconciliation
50/50 direct Node v22.16.0 checks on exact published blobs 18accae874f776ce90daa5ca8787c9ce43a55ddf and f81246f12ffebd2f1378426e44090364f093b16d: 36 source coordinate cases (XYZ/XY/XZ/YZ × no snap/3.2/25 mm × signed/zero displacement), five transfer checks, nine source-feature/input checks. These are function-level producer evidence; actual Chromium transfer, apply/history and performance not yet executed on this candidate.
Production batch: 2502d94a2b62c1a57e42c6f42c7c09c1445842ab. Current runtime 49065027278 for that revision; later docs-only/whitespace revision may trigger its own CI. Remaining native/attachment/profile/insert/TopoFix draft transfer, arbitrary planes and broader feature snaps, full operation parity, persistence and measured performance. No independent reviewer receipt.

## 9. R04 production continuation
R03 artifact 16656260105 (32 files) includes CM02-3D-transferred-preview.png; awaited cross-view endpoint subroutine returned including reverse transfer/apply/history before later invoked/notice failure. RCA: organizeWorkspace replaces Tree/Inspector handlers with a toggle returning undefined, so new receipts did not cure it. R04 toggle returns actual typed panel result and verifies aria-expanded. Support host placement and authored physical profile now carry explicit editable values and preview flag through same model/source handoff; other attachment subforms are not claimed transferable. Explicit arbitrary working plane through source endpoint with user-entered normal and reference axis; local U/V displacement snapping, source feature off-plane rejection, new waypoint constraint. Copy prepared IDs transferred and cancellation browser witness extended. Browser and persistence/profile evidence still pending. Native CAD, catalogue insertion/replacement, TopoFix and broader attachment session adapters remain. No merge.

R04 follow-up: arbitrary-plane input displays effective projected source XYZ and uses that same coordinate for preview/apply; support browser case now transfers prepared station to Viewer and back before committing, when source-eligible cases exist. Not run yet.

## 10. R04 evidence and next action
56/56 direct JavaScript checks executed against published working-plane blob 0b9be36e1dd94882c4d4bdabb522abf82ed6ef24: 36 orthogonal/free coordinate cases, nine independent oblique projection cases, 11 local-snap, source-feature and invalid-frame/input cases. Actual R04 browser not yet verified.
ISS-005 root cause located and code corrected, actual runtime pending. IMP-006 support/profile transferable intent; IMP-007 oblique plane math, effective XYZ and local snap; IMP-008 actual Copy and support transfer/cancel/history checks submitted. Next five CM02-C–CM06-C in reconciled roadmap. No artificial gates or merge.

## 11. R05 native interoperability and source feature selection
R04 current-head artifact 16656615912: 53 members; native-sync.dxf failure 10 !== 11 after first successful native edit/undo. Panel feedback no longer first failure; R04 reaches native sequence. RCA viewer CAD coordinator _afterHistoryStep clears selected source IDs even if surviving. R05 preserves pruned surviving source selection, adds shared native WCS transform adapter in Viewer reusing native controls/gizmo/command/preview; transfer native session/document/revision/ordered multi-selection and raw inputs, no prepared command transfer, reprepare preview in destination. Existing 2D CAD tools retained. Native keyboard routing restricted to active Viewer and leaves common native edit keys to its adapter. Broader exact source route/span feature snap through current model with explicit identity, no screen-nearest implicit topology. Browser native 3D preview → Viewer Apply → 3D inspection → Viewer Undo and retained selection assertion submitted. Remaining catalogue/TopoFix and other subforms, actual screen-space snaps, 24 workflows/12 exchanges/300 comparative interactions not complete. No merge.

R05 extension: shared catalogue insertion and physical replacement adapters carry explicit catalogue row/payload, host station, orientation, and stable engineering insertion/command IDs; reprepare in destination against same source. Unsupported insertion modes retain existing Viewer HUD flow. Native launcher subscribes to native selection; native stale preview cleared and active native form closes when another CAD tool activates. Added actual native reverse-transfer and catalogue station transfer journeys. Not run yet.

R05 source inspection corrected catalogue current-owner guard scope for both entry points; native closed panel explicitly hidden. Existing viewer orchestration line count reduced to owner limit where practical. Full browser execution remains pending.

## 12. R05 reconciliation and direct falsifiers
R04 exact documentation successor 5996e7b99c3e366c8d1c0c42a1946c57d62b1461 artifact 16656615912, 53 files. Actual cross-view endpoint/Copy preview and cancellation journey returned, 7/7 camera presets, 4/4 panel transitions, 100/100 history cycles, 37 exact support positions/139 occurrences. Support placement eligible=0/results=[], NOT_RUN. Native DXF first commit moved Z 10→35, Undo restored 10; following Move failed 10!==11 with selection cleared. RCA: viewer coordinator _afterHistoryStep cleared selection even for surviving entities. R05 corrects retention and adds same native WCS control adapter to Viewer, transfer guarded by exact native session/document/revision and complete ordered selected IDs. Catalogue insertion/replacement shares source row/payload, explicit station/orientation and stable engineering command identity; current model reprepare. Exact other source route/span start/mid/end snap, no off-plane flattening or implied topology.
24/24 executed Node v22.16.0 direct falsifiers on exact published blobs c570958eeb0242bdbe44d04174223520755006fb and 21b62795100a973738abc0307d7580f41a5a0dfa: 13 native/engineering transfer identity, revision, selection, immutable input and one-shot cases; 11 source-model feature and invalid/off-plane cases. Actual R05 Chromium, native reverse transfer, catalogue transfer, full exchanges and performance remain pending.
Production 9ecfc7ce47aa39e71d9e43ee50a3834a5d138842; runtime 49068341928. R06 remaining five: CM02-D TopoFix and secondary network/restraint/attachment session adapters and actual native/catalogue/support draft cases (at least 12 distinct switch journeys, source-eligible support fixture required); CM03-D screen-space source port/feature snapping with actual 30 cases, explicit tolerance and no inferred connection; CM04-D eight operations in three representations, 24 actual workflows; CM05-D 12 native/engineering DXF/UXML/project roundtrips with actual coordinates and identities; CM06-D 300 comparative interactions and independent review. Retire R04 panel and endpoint transfer as proven at that revision. No solver, artificial gates, duplicate model or merge.
