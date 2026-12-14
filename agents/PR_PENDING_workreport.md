# Walkout F1–F15 — workreport

## 0. PR Mission Control
Mission: shared build, coordinate/owner, command lifecycle, chrome, and exchange remediation.
Source: [Concept R01](https://docs.google.com/document/d/1M4YwRYJnYPvpBf8FbItwpe2Kd2l6xTa-dkXfPw6bbhM/edit), [original audit](https://drive.google.com/file/d/1JTOnWPzAVhrIfPVHWl2vkgSdkfWPjyE5/view).
PR: PENDING | Branch: fix/walkout-unified-workspace-r01 | Base: 18d1fe813240831f29708c534800661e809c4c60 (PR42 stack) | HEAD: initialization | Stage 1 | Draft | Not merged.
Handover in 60 seconds: W01+W02 first; preserve PR42. Highest risk: source catalogue preparation, WCS plane and owner custody. Next: inspect exact source then grouped production changes. No artificial gates.

## 1. Mission and Engineering Intent
Preserve engineering geometry and physical provenance; unify contracts, not kernels. No fake data, no unsupported strict connections, no merge without Approved.

## 2. Mission Status
| Work | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| W01 F1 F2 | P0 | INVESTIGATING | 1 | Source audit |
| W02 F3 F5 F9 | P0 | INVESTIGATING | 1 | Source audit |
| W03 F4 F6 F7 F8 | P1 | NOT_STARTED | 1 | Concept |
| W04 F10–F13 | P1 | NOT_STARTED | 1 | Concept |
| W05 F14 F15 | P1 | NOT_STARTED | 1 | Concept |

## 3. Engineering Item Register
F1–F15 retain original audit IDs. DEC-001 stack on PR42, not main, to preserve owner/geometry changes. RISK-001 native OCS/WCS precision. RISK-002 upstream catalogue unavailable; manual editing with warning. RISK-003 original local receipts inaccessible; use actual repo fixtures. QST-001 verify clean install and browser execution. No production changes yet.
