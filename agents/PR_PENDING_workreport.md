# B03 — B03 — Source-precision perpendicular and fitting CP snapping
## 0. PR Mission Control
| Item | Value |
|---|---|
| Mission | Existing picker now exposes actual bounded perpendicular feet on PIPE and authored fitting CP, retaining WCS identity and plane/visibility filtering. No inferred unbound fitting port or forced connection. |
| Source | Owner approved next three batches B02/B03/B04 |
| PR | Pending number; draft on publication |
| Branch | feat/b03-source-precision-connected |
| Base | 978681f02fa9db74f9fa620ae08870725380ef2e, PR56 branch; no merge |
| HEAD | Resolve live candidate |
| Stage | Stage 2 — implementation slice, local validation |
| Engineering status | IMPLEMENTED, full original batch IN_PROGRESS |
| Exact next action | Complete connected selection, physical replacement/line-wide operations, fixed endpoint/support policy; 40 edits, 50 replacements, 20 line changes, 12 exchanges. |

Handover: 7/7 new tests including 60 WCS source snap checks, plus existing source snap suite (8 test groups total). Real authored tee tested. Local full catalogue tests could not run: synchronized catalogue snapshot absent from CI source archive. B01 broader CI still pending. No main changes; no merge without Approved.
## 1. Mission and Engineering Intent
Existing picker now exposes actual bounded perpendicular feet on PIPE and authored fitting CP, retaining WCS identity and plane/visibility filtering. No inferred unbound fitting port or forced connection. Reuse existing authorities. No new storage or geometry kernel. Remaining roadmap scope not claimed complete.
## 2. Mission status
| Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Production slice | P1 | IMPLEMENTED | B03 | Changed source and executable tests |
| Local validation | P1 | VALIDATED | B03 | 7/7 new tests including 60 WCS source snap checks, plus existing source snap suite (8 test groups total). Real authored tee tested. Local full catalogue tests could not run: synchronized catalogue snapshot absent from CI source archive. |
| Browser and original roadmap completion | P1 | IN_PROGRESS | B03 | Complete connected selection, physical replacement/line-wide operations, fixed endpoint/support policy; 40 edits, 50 replacements, 20 line changes, 12 exchanges. |
## 3. Engineering item register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| IMP-001 | Improvement | P1 | IMPLEMENTED | Existing picker now exposes actual bounded perpendicular feet on PIPE and authored fitting CP, retaining WCS identity and plane/visibility filtering. No inferred unbound fitting port or forced connection. | Yes |
| RISK-001 | Risk | P1 | INVESTIGATING | Full browser, catalogue and workload evidence pending | Yes |
| DEC-001 | Decision | P1 | ACCEPTED | Keep independent draft based on PR56 to retain acknowledged contract without merging PR56 | Yes |
## 4. Evidence
Source changes and original hashes: https://drive.google.com/file/d/1uYgThEGaKTbW2zp6jqwo793MCnS_-Vof/view . 7/7 new tests including 60 WCS source snap checks, plus existing source snap suite (8 test groups total). Real authored tee tested. Local full catalogue tests could not run: synchronized catalogue snapshot absent from CI source archive. Candidate CI to follow. No claim exact full PR HEAD runtime (local CI merge archive).
## 5. Next five
B01 final receipts; B02 runtime completion; B03 connected feature completion; B04 route/support completion; B05 revision comparison.
