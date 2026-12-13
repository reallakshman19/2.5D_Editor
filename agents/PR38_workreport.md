# Shared geometry editing — work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Seamless 3D ↔ 2.5D ↔ 2D editing of original geometry |
| Source task | Owner direction, 2026-12-13 |
| PR | 38 |
| Branch | feat/shared-geometry-editing |
| Base commit | a7219e32d97538ee66a3b1af0a36417205f5460b |
| Current HEAD | 08ed564681fb0fa46e1d3e476bda25fb42ccf694 (production); resolve PR head for evidence-only successor |
| PR status | Draft OPEN |
| Current stage | 2 — implementation |
| Last completed stage | CM01 initial shared selection and viewer command integration |
| Engineering status | IN_PROGRESS |
| Exact next action | Inspect CM01 Chromium results, then common edit-session and working planes |
## Handover in 60 seconds
PR37 merged before this assignment. Current viewer and 3D Edit use common engineering route engine and native CAD document, but independent selection and edit UI. Begin common source selection and command/preview ownership; preserve independent cameras, native DXF fidelity and full XYZ.
## 1. Mission and Engineering Intent
One editable source per active domain, not one flattened universal document. 2D/2.5D/3D are views; native DXF and engineering route topology remain distinct authoritative domains. Use same transaction/undo/export, no implicit depth loss, mocks, gates, merge or solver changes. Pending edits may be cancelled on switch initially; seamless draft continuation is subsequent work.
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| CM-A common identity and selection | P0 | IMPLEMENTED | 2 | 10/10 direct source-selection checks; browser pending |
| CM-B common editing command and preview | P0 | IN_PROGRESS | 2 | viewer reuses existing 3D command forms and preview; session continuation pending |
| CM-C working planes and snapping | P0 | NOT_STARTED | 1 | preserve XYZ |
| CM-D cross-view history, publication and exchange | P0 | NOT_STARTED | 1 | existing authority |
| CM-E performance and UI | P1 | NOT_STARTED | 1 | incremental rendering |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | INVESTIGATING | Independent view selection | yes |
| ISS-002 | Defect | P0 | INVESTIGATING | Divergent editing UI and preview lifecycle | yes |
| RISK-003 | Risk | P0 | ACCEPTED | Projection cannot silently erase XYZ depth | yes |
| DEC-004 | Decision | P0 | ACCEPTED | Keep existing engineering and native CAD engines as domain authorities | yes |
## 4. Evidence
Source inspection only at initialization; browser not run.

## 5. CM01 implementation
Shared source-ID selection uses existing native session manager and one engineering selection manager. 3D retains only presentation mirror, reconciled on activation/publication; viewer selection can carry multi-selection and primary. Viewer inspector/context now expose same existing geometry editing UI kernels for Move/Rotate/Copy/Delete/endpoint/reroute/attachment/profile. Same authoritative engine, preview overlay and history. Inactive view draft cancelled; cross-view draft continuation and explicit working-plane constraints remain next work. Added source selection tests and real Chromium view switching journey (pending). No merge.

CM01 integration: inactive viewer only stores selection; no repeated hidden inspector rebuild or hidden scene materialization on 3D click. Activation reconciles current IDs; stale edit drafts cleared on revision change. Actual ASIM browser test now performs 2D plan endpoint preview/apply, 2.5D and 3D geometry equality, cross-view Undo/Redo and exact full-model restoration. Pending execution.

Direct checks on exact production source: 10/10 pass (stable primary, source identity, deleted IDs, unknown primary, invalid IDs, native domain separation, actual CAD selection manager, native removal, engineering retention, explicit reset). Browser 2D plan edit/2.5D and 3D projected geometry/Undo-Redo assertions submitted, not executed. View-specific renderers retained. No claim of seamless in-progress draft transfer yet. Next roadmap: CM02 common session; CM03 work plane/XYZ and snap; CM04 shared geometry mutation catalogue/topology/history; CM05 persistence/physical fidelity; CM06 incremental performance and independent review.
