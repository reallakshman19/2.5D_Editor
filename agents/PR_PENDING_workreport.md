# B04 — B04 — Physical route length and atomic support-station layouts
## 0. PR Mission Control
| Item | Value |
|---|---|
| Mission | Existing route comparison reports resolved circular elbow developed lengths, unknown when unavailable; detour ranking distinguishes unresolved bends. Explicit spacing/start/end/setback/exclusion preview, and atomic existing support insertion writer. Station screen is not structural/solid clearance certification. |
| Source | Owner approved next three batches B02/B03/B04 |
| PR | Pending number; draft on publication |
| Branch | feat/b04-route-support-layout |
| Base | 978681f02fa9db74f9fa620ae08870725380ef2e, PR56 branch; no merge |
| HEAD | Resolve live candidate |
| Stage | Stage 2 — implementation slice, local validation |
| Engineering status | IMPLEMENTED, full original batch IN_PROGRESS |
| Exact next action | Complete physical collision and clash isolation and 30 routes/60 clearance/40 dimension checks; verify actual browser batch layout, 12 native exports. |

Handover: 7/7 local tests: 25 layouts/150 independent station comparisons, actual authored support exclusions, 45/90 elbow analytic formula, unknowns, atomic batch undo/redo and oblique geometry. Browser support form and catalogue fixture still need replay. B01 broader CI still pending. No main changes; no merge without Approved.
## 1. Mission and Engineering Intent
Existing route comparison reports resolved circular elbow developed lengths, unknown when unavailable; detour ranking distinguishes unresolved bends. Explicit spacing/start/end/setback/exclusion preview, and atomic existing support insertion writer. Station screen is not structural/solid clearance certification. Reuse existing authorities. No new storage or geometry kernel. Remaining roadmap scope not claimed complete.
## 2. Mission status
| Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Production slice | P1 | IMPLEMENTED | B04 | Changed source and executable tests |
| Local validation | P1 | VALIDATED | B04 | 7/7 local tests: 25 layouts/150 independent station comparisons, actual authored support exclusions, 45/90 elbow analytic formula, unknowns, atomic batch undo/redo and oblique geometry. Browser support form and catalogue fixture still need replay. |
| Browser and original roadmap completion | P1 | IN_PROGRESS | B04 | Complete physical collision and clash isolation and 30 routes/60 clearance/40 dimension checks; verify actual browser batch layout, 12 native exports. |
## 3. Engineering item register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| IMP-001 | Improvement | P1 | IMPLEMENTED | Existing route comparison reports resolved circular elbow developed lengths, unknown when unavailable; detour ranking distinguishes unresolved bends. Explicit spacing/start/end/setback/exclusion preview, and atomic existing support insertion writer. Station screen is not structural/solid clearance certification. | Yes |
| RISK-001 | Risk | P1 | INVESTIGATING | Full browser, catalogue and workload evidence pending | Yes |
| DEC-001 | Decision | P1 | ACCEPTED | Keep independent draft based on PR56 to retain acknowledged contract without merging PR56 | Yes |
## 4. Evidence
Source changes and original hashes: https://drive.google.com/file/d/1uYgThEGaKTbW2zp6jqwo793MCnS_-Vof/view . 7/7 local tests: 25 layouts/150 independent station comparisons, actual authored support exclusions, 45/90 elbow analytic formula, unknowns, atomic batch undo/redo and oblique geometry. Browser support form and catalogue fixture still need replay. Candidate CI to follow. No claim exact full PR HEAD runtime (local CI merge archive).
## 5. Next five
B01 final receipts; B02 runtime completion; B03 connected feature completion; B04 route/support completion; B05 revision comparison.
