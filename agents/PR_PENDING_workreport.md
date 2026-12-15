# CAD Runtime R01 — work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | Scalable native CAD execution; PEFS import unresponsive |
| Source | Owner PEFS_improved(1).dxf; Unified CAD Runtime R01 concept |
| PR | PENDING |
| Branch | feat/unified-cad-runtime-r01 |
| Base commit | 428d3d19ccd25888c435a3690c8c6924afe17259 |
| Current HEAD | initial report commit |
| PR status | DRAFT preparation |
| Stage | 1 initial report |
| Last completed | Concept |
| Engineering status | Source audit; no performance proof yet |
| Exact next action | Implement exact spline evaluation reuse, import instrumentation and bounded execution foundation |
Handover: PEFS contains 33,037 native entities. PR43 is 10 commits ahead/1 behind main and overlaps viewer controls; isolate this draft from PR43 and reconcile later, do not merge. No destructive flattening, no default UI changes, no mock.
## 1. Mission and Engineering Intent
Retain native source precision, stable identity, exact selection and native DXF export while removing repeated computational work. Reuse existing authority/geometry engines. No alternate CAD kernel.
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| PEFS independent audit | P0 | VALIDATED | 1 | ezdxf 33037 entities, 0 errors/fixes |
| Geometry evaluation reuse | P0 | IN_PROGRESS | 1 | native-curves.js |
| Runtime responsiveness | P0 | INVESTIGATING | 1 | synchronous UI authority |
| GPU batching | P0 | NOT_STARTED | 1 | scene builder |
| Actual browser replay | P0 | NOT_STARTED | 1 | required |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | INVESTIGATING | Synchronous full import | yes |
| ISS-002 | defect | P0 | ACCEPTED | Repeated spline basis preparation | yes |
| ISS-003 | defect | P0 | INVESTIGATING | Per-primitive GPU objects | yes |
| RISK-001 | risk | P0 | ACCEPTED | PR43 ancestry diverges; preserve workspace fixes | yes |
| DEC-001 | decision | P0 | ACCEPTED | No new geometry kernel, retain exact sampling behavior | yes |
## 4. Validation
Five critical and two general falsifiers planned, none passed for candidate. Source audit is not app replay. No merge without explicit Approved.
