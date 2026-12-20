# PR #96 — Geometry-first UXML/RVM workreport

## Identity and scope
Repository: reallakshman19/GLB-PCF-2.5-Editor; PR: https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/96; base 6e4e81b1300d1a169be4cf1cee8292c05390ed09; tested production candidate dee5b1aef03c4aba5216f1c0ad0eb7f3afdfcd35. Branch codex/geometry-first-uxml-rvm. Workstream GEO-01–05, Basic Coding Hygiene approved. Initial PR_PENDING report preceded implementation; renamed after PR assignment. Owner declined IR onboarding; draft, unmerged and no deployment.

## Implementation
Common authoritative geometry contract; native UXML publication of authoritative source-kernel resolved bodies and transform/hash/role/provenance; current CEG export and string/blob parity; configurable resolved geometry switch initially off; legacy export remains intact.

## Engineering validation
Real WT01 repo UXML 36 components, 69 source anchors preserved, 71 output/legacy anchors; 17 emitted, 19 unresolved explicitly (11 supports, 4 elbows, 2 flanges, 1 reducer, 1 valve). RVM 1,282,760 bytes, 15,984 facets; separate Python reader max world deviation 0.0003845 mm, real hollow pipe analytic volume error 0.07137%, mesh serialization max relative volume error 1.19e-7. 20 constructed conformance bodies, 5 critical + 2 general groups passed; native old-file omission detected, rename invariance, transform/rebase, mixed validity, degenerate topology, role/profile, edit parity. CLI PRIM payloads and ATT identical. String/blob UXML semantic parity; legacy source untouched. 3 earlier repository-generated RVM reads (not external native viewer reference). BM_CII 40-element inventory only. Nine process scale runs (10k/50k/100k ×3), all occurrence readbacks; compile p50 0.612/2.450/4.109s; max RSS ~1003 MiB. Browser replay NOT_RUN due Chromium absent; native Navisworks NOT_RUN. First 3DM CI 253/254, stale facet unsupported assertion, corrected locally 6/6. GLB full CI pending at report. Original 27 candidate code/test blobs matched local exact bytes; correction is test-only.

## Status
PARTIAL (GEO-01–05). Direct parameter/mesh authoring is not BREP/CSG; qualified code-4 torus, external envelope profile, source advanced geometry, actual browser and native viewer, 5 model end-to-end and 30 paired timing objectives remain open. No guessed shapes. No merge.

## Evidence and roadmap
- https://drive.google.com/file/d/1h4vOiCMThT7TNp2HaYbVTqAgThHPYwp1/view
- https://docs.google.com/document/d/1Xb8KYcsg_gi4hHWTl6xQLNUKzT6kAA9j/edit
- https://docs.google.com/spreadsheets/d/1bOvI4ePx7P_4yBbsH6y482hrM2IVo8BXAcRxlopXEl0/edit#gid=251224
- GEO-06 authoritative source geometry, GEO-07 kernel operations and native references, GEO-08 actual browser settings, GEO-09 scale, GEO-10 full fidelity. Next priority: source geometry authority over family recipes.

## GEO-06–10 development delta — 2026-12-20 Asia/Muscat
- Static browser-only architecture retained; no new server/backend or paid API. Both PRs remain draft; no deployment or merge. Independent review not commissioned (owner declined).
- GEO-06: real WT01_C2 native model 17 -> 22 of 36 occurrences resolved (4 elbows + 1 reducer); 14 explicit no-body (missing authority). Six actual native UXML fixtures: 26/26 eligible RVM bodies, 67 explicitly without geometry, stable IDs and source anchors unchanged. Tangent recovery is explicit opt-in with configurable match tolerance.
- GEO-07: generic GLB, arbitrary explicit polygon extrusion with holes, placed-section sweeps, torus segments and faceted analytics; 20 volume witnesses, max relative error 0.143%; five critical and two general kernel falsifiers. Actual RHBG and BM CII GLB sources 283 and 372 occurrences imported, respectively, without catalogue classification. Native torus code 4 and general Boolean/BREP operations not qualified; no guessed geometry.
- GEO-08: static geometry authoring workbench, configurable output profile and tessellation, worker progress and cancellation, preview budget; actual browser journeys added to existing CI. Local Chromium unavailable; CI browser outcome must be confirmed separately.
- GEO-09: 30 baseline/candidate pairs (10k, 50k, 100k repeated source cylinder occurrence stress tests), PRIM and ATT hashes match every pair. Median compiler time 428 -> 371 ms (13.2%), 2265 -> 1793 ms (20.8%), 4569 -> 3452 ms (24.4%). Not an industrial large-model benchmark; stop further small-scale optimization under 20% improvement.
- GEO-10: 3 positive native UXML chains and 2 distinct direct GLB positive exports; 3 other actual native UXML sources topology-only. Five complete native UXML exchanges and three independent AVEVA native RVM viewer references remain outstanding. No external viewer or independent engineering review claimed.
- Evidence: https://drive.google.com/drive/folders/1Q_HAhRJo0Hvz9ibtXyuAK5YqgKlpIK0v ; live checkpoint and evidence receipt: https://docs.google.com/spreadsheets/d/1bOvI4ePx7P_4yBbsH6y482hrM2IVo8BXAcRxlopXEl0/edit#gid=251224

## GEO-11–15 — continuing development (2026-12-20)
Plan: inventory source omissions, author generic multi-body geometry independently of catalogue classes, preserve native source identities and anchor-relative geometry, cross-application browser replay with 3DM. No server, invented source dimensions, IR, merge or deployment.

- GEO-11: recovered both SP02 bodies by a unique exact ENGINEERING_ATTACHMENT_ID alias, with peer geometry and source endpoint verification. Six unchanged native source models: 28/93 resolved, 65 explicitly unresolved (14 WT01 + 51 other topology-only); field-specific warnings. Two generic multi-body assemblies authored with independent shapes, roles, placements and attributes through native UXML. Assembly re-export binds current owner origin; hash and duplicate ID checks. Five alias + five authoring falsifiers and four general checks passed. Original source graph preserved.
- GEO-14/15: actual native-file browser authoring page and worker linked from editor runtime settings. Full native transfer does not rebuild topology; six source models and two authored extensions replayed locally, 32/32 eligible bodies including four explicit additions; all original UID/anchor/attribute records preserved. 15 cross-application Chromium journeys specified in 3DM draft checks; actual CI receipts are tracked in the index/Drive separately. No claim of five original-source positive native chains (only three).
- CI correction: existing immutable PCD consumer gate flagged the test-only cloned-array push in duplicate-alias counterexample. Replaced with immutable array construction, no gate changes, no production module delta.
- Static packaging correction: the assembly page is staged in the existing Pages package. Its dedicated worker is bundled by the existing local preparation script with the same explicit PCD public API Node-assert shim; raw page script does not import the vendor's Node-only index. Existing deployable asset verification covers both page and worker. No server/deploy change.
