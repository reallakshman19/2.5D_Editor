# Shared geometry editing — work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Seamless 3D ↔ 2.5D ↔ 2D editing of original geometry |
| Source task | Owner direction, 2026-12-13 |
| PR | Pending |
| Branch | feat/shared-geometry-editing |
| Base commit | a7219e32d97538ee66a3b1af0a36417205f5460b |
| Current HEAD | Resolve branch |
| PR status | Draft preparation |
| Current stage | 1 — initialize |
| Last completed stage | Source architecture inspection |
| Engineering status | IN_PROGRESS |
| Exact next action | Reuse source identities and engineering/native authority; common editing adapters |
## Handover in 60 seconds
PR37 merged before this assignment. Current viewer and 3D Edit use common engineering route engine and native CAD document, but independent selection and edit UI. Begin common source selection and command/preview ownership; preserve independent cameras, native DXF fidelity and full XYZ.
## 1. Mission and Engineering Intent
One editable source per active domain, not one flattened universal document. 2D/2.5D/3D are views; native DXF and engineering route topology remain distinct authoritative domains. Use same transaction/undo/export, no implicit depth loss, mocks, gates, merge or solver changes. Pending edits may be cancelled on switch initially; seamless draft continuation is subsequent work.
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| CM-A common identity and selection | P0 | INVESTIGATING | 1 | viewer selectComponent vs independent 3D selection |
| CM-B common editing command and preview | P0 | INVESTIGATING | 1 | existing endpoint, scope, attachment and preview engines |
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
