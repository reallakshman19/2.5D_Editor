# Walkout F1–F15 — workreport

## 0. PR Mission Control
Mission: shared build, coordinate/owner, command lifecycle, chrome, and exchange remediation.
Source: [Concept R01](https://docs.google.com/document/d/1M4YwRYJnYPvpBf8FbItwpe2Kd2l6xTa-dkXfPw6bbhM/edit), [original audit](https://drive.google.com/file/d/1JTOnWPzAVhrIfPVHWl2vkgSdkfWPjyE5/view).
PR: 43 | Branch: fix/walkout-unified-workspace-r01 | Base: 18d1fe813240831f29708c534800661e809c4c60 (PR42 stack) | HEAD: Batch I candidate | Stage 2 | Draft | Not merged.
Handover in 60 seconds: W01+W02 implementation candidate; preserve PR42. Highest risk: source catalogue preparation, WCS plane and owner custody. Next: actual clean install, source catalogue and geometry/browser replay. No artificial gates.

## 1. Mission and Engineering Intent
Preserve engineering geometry and physical provenance; unify contracts, not kernels. No fake data, no unsupported strict connections, no merge without Approved.

## 2. Mission Status
| Work | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| W01 F1 F2 | P0 | IMPLEMENTED | 2 | Candidate; validation pending |
| W02 F3 F5 F9 | P0 | IMPLEMENTED | 2 | Candidate; validation pending |
| W03 F4 F6 F7 F8 | P1 | NOT_STARTED | 1 | Concept |
| W04 F10–F13 | P1 | NOT_STARTED | 1 | Concept |
| W05 F14 F15 | P1 | NOT_STARTED | 1 | Concept |

## 3. Engineering Item Register
F1–F15 retain original audit IDs. DEC-001 stack on PR42, not main, to preserve owner/geometry changes. RISK-001 native OCS/WCS precision. RISK-002 upstream catalogue unavailable; manual editing with warning. RISK-003 original local receipts inaccessible; use actual repo fixtures. QST-001 verify clean install and browser execution. Production changes implemented; validation pending.

## Stage 2 — Batch I
F1/F2: dependency lock mismatch corrected, one prepared runtime script for serve/deploy and CI, exact pinned manifest hashes, retry/manual warning. F3: typed XYZ inspector, native OCS conversion with single-axis patch. F5: principal construction-plane contract, explicit plane and offset in pointer HUD and coordinate editor, exact oriented guide records. F9: owner-aware capabilities, source geometry/ports and standalone placement, existing equipment editor, preserve catalogue-pinned source; general pipe/fitting profile authoring remains partial. Macro AT syntax supported for first coordinate. Five new targeted node test groups, including 30 independent spatial cases; actual CI/browser results pending. No claim of full closure. Next actual install on two OS, actual pointer and profile UI replay, W03+W04, W05. No merge.

## Batch I targeted actual browser replay
First production candidate da7401340118fc9c32e648184b69913a6327ef9d: GitHub workflow 49347093994 clean root npm ci + five new engineering test groups completed successfully on Linux and Windows. Packaging workflow 49347093978 passed. Linux existing three major runtime steps passed; raw logs not yet available at intake. Add existing D-drive browser runner entry for 18 actual observations: 1 catalogue, 15 pointer-created guides (five families × three views, independent near/far unprojection), 1 standalone VALVE AT placement/undo, 1 actual rack XYZ Inspector edit/undo/redo. Capture real screenshot/JSON, no mock. Preserve pinned test Three.js by replacing only generated node_modules/three with existing test symlink after npm ci, remove redundant Windows worker rebuild. Exact new replay pending. F9 full 42-case capability audit and supported profile-authoring details remain incomplete.
