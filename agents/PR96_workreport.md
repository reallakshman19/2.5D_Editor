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

## GEO-16–20 continuation (20 Dec 2026, 09:56 Muscat)
Owner approved development continuation only. Baseline editor 0b957c73904ff437fdbdc082a2f4ba359a8e0329; 3DM 1441497a7713a4b9053fbb2f4f8e3e3fb5c46053. No merge, deployment or independent reviewer. Target shared model transaction/history, actual native source authority, independent binary readback and browser/worker tests. Existing unresolved source data remains explicit; new authoring is not source recovery.
- GEO-16: shared model command + worker validation for arbitrary local shape bodies; direct generic authoring in 2.5D and independent 3D Edit, source IDs, saved tessellation, generic renderer and live UXML transport. Added production canvas browser replay (2 assemblies / 8 body kinds / 20 edits and undo/redo); exact-head CI browser result not yet obtained. Legacy side-page authoring still passes.
- GEO-17: source occurrence/anchor/evidence attachment on native workbench, strict canonical source custody, no topology replacement. Five explicit dimension trials on three previously unresolved actual inputs, 5 critical + 2 general checks per trial and already-resolved refusal. These are authoring trials, not recovered source dimensions; 65 original omissions remain.
- GEO-19: shared strict single-shell containment proof; 24 analytical volumes maximum error 0.3921%; five contact/overlap falsifiers; 30 paired timings, 10 previous unresolved, comparable median improvement 88.5%. Existing material regression re-passed. No configuration default changed.
- Source-attached geometry is intentionally not projected from an unverified single-origin canvas record; the native exchange publishes it from full anchor custody. Generic free assemblies are drawn on both canvases. Browser results and exact commit receipt go to the private index/Drive separately.
- Exact candidate f4f9379 real Chromium: artifact 17350728842 (SHA256 verified) 14/14 tests, no skipped/failed/flaky. New canvas tests passed 2 assemblies, 8 types, 20 edit/undo/redo roundtrips and 8 exported bodies. Screenshot review revealed scale issue at whole-model zoom; add explicit fit-to-assembly option (not forced camera) and verify actual rendered mesh counts. Existing stale expected=7 receipt check corrected to observed suite inventory 14; no validation removed. Four additional native files fetched at exact source blob hashes; 10 original sources 139 occurrences, 42 eligible bodies, 97 warnings, 4 positive original chains. New full tee-branch fixture 14/14 from Simplified_Analysis. 3DM browser exact candidate 14 + 16 passes. Local external parser read 11 positive exchanges (61 emitted primitives), plus 40 binary parity witnesses. Remaining: fifth genuine native positive source and 2 independently produced native RVM reference files.
- Actual mobile main-canvas download exposed SP02 host/outlet eligibility regression (1/3 source bodies), distinct from fully successful native page. Root cause: editable import reassigns route/segment IDs and removes internal attachment attributes while the physically validated pair retains its joint owner IDs. New source-joint identity custody function remaps only unchanged physical EP1/EP2 pairs with an originally verified source joint, complete current peer validation, explicit original station and no conflicting live assertion. Actual browser-generated failing file retained unchanged for regression. Recomputed export restores 3/3 original source bodies and 4/4 generic bodies, 6 critical controls + 3 general passed locally. Strengthened actual canvas test to assert original source body count and rendered mesh receipts. No default, source dimension, merge or deployment change.
- Final phase gate at 69ac2f0 flagged deletion of a source alias in the test-only cloned negative witness. Replaced with immutable object construction, keeping the exact same deliberate missing-alias challenge. Production and browser assets unchanged; local six critical + three general source-joint falsifiers still pass. Exact 3DM pin 69ac2f0 completed 259 suites and 15 workbench +18 cross-app Chromium journeys. Final editor test-only head requires Phase Gates/CI confirmation; no additional 3DM code cycle for test-only difference.

## GEO-21–25 consolidated prototype development (2026-12-20 10:48 Muscat)
Owner authorized all five batches, static architecture and draft/unmerged PRs. Reuse original common geometry envelope, explicit source authority, worker and undo history. Do not infer missing geometry.
- GEO-21/24: generic assembly body selection now uses actual rendered Three.js mesh hit and stable occurrence/body ID; canvas gesture moves selected local body on view plane, explicit body fit, cancel, and existing model/worker transactions. Actual desktop/mobile browser test extended to select a rendered body, retain bystanders, edit/undo/redo and export body identity; separate focused Chromium job within the same CI campaign. Full D-drive and Linux regression preserved.
- GEO-22: five explicit source attachment development trials pass 5 critical + 2 general controls each; six conflict witnesses and three general controls pass. Explicit dimensions are not original source recovery. Full local npm test:pcd unavailable in partial checkout (missing pcd-vendor.smoke.mjs); CI is the authoritative full regression.
- GEO-23/25: exact editor candidate to be pinned by 3DM converter PR6. Actual model ledger and binary identity validation, full exact-head browser evidence to Drive and Master Index; no release, solver default change or independent review.

- Exact first candidate a712ec4 focused Chromium passed 2 geometry canvas tests (8 shape types, 22 edit/undo/redo transactions, actual 2.5D and 3D canvas picks). Subsequent source-vs-downloaded-file falsifier exposed live hydration rewriting legacy ROUTE_ID/SEGMENT_ID. Preserve original native non-adapter raw attributes in explicit historical geometrySourceRecord; live source geometry and current route attributes remain authoritative. Extend actual two browser journeys to require complete original raw metadata, including catalogue properties; no provenance attached to newly authored occurrence before reimport. Re-run exact candidate.

## 2026-12-20 — GEO-IR-01 corrective development (owner-authorized)
Owner approval: corrective code and Basic Coding Hygiene; draft retained, no merge/deploy.
Preserve the sealed independent review separately. Reproduce source-authority and
exchange defects, correct targeted modules, replay actual originals and adversarial
falsifiers; distinguish developer verification from independent acceptance.

Corrective modules: explicit native OD/wall authority with units, explicit
null/current-editor precedence, rejected conflicts; preserved native exchange
valid bodies and rejected siblings; standalone shared geometry hydrated into
the generic editor; unchanged assets retain their exact hash and provenance
during pose edits. Original source classification is retained on native export.
No catalogue values invented. Owner source corpus (private replay only):
10 originals, 139 occurrences; 53 written versus 42 before, 86 unresolved;
11 BM1 raw-authority pipes recovered without a reviewer mapping.
Reverse exchange: 20/20 shared generic bodies and 10/10 source classifications
preserved through the actual editable import/export pipeline.
Targeted PCD contract suite and Chromium desktop/mobile replay: 18/18
editor assertions passed. Source pack and benchmark artifacts remain private.
Limits: anchored complex source assemblies lacking an explicit edit relation,
direct industrial RVM viewer, protected 372-body scale model, full CI and
fresh independent delta review remain open. Do not merge or deploy.

## 2026-12-20 — GEO-31–35 continuation
Owner authorized five corrective batches and actual-source Chromium validation;
PR96 must remain draft/unmerged. Prior remote tree 3487ab46102e99c2deaad1e0bf6b4cd240f9596b.
Work: anchored exchange custody, direct canvas edit, tolerance-controlled mesh
publication/readback, original-source replay and delta evidence. No invented dimensions,
no default change, no release. Independent re-review is distinct from developer replay.

GEO-31: snapshot exact geometry-bearing editable projection for routed/anchored
exchange; no-op retains body hash, pose, provenance and typed source anchors.
Changed geometry retains historical body plus explicit warning, never stale
current geometry. Known descriptive edits leave geometry intact. Recovery
records chunk the projection snapshot. Source-bound assembly authority remains
separate from editable unbound geometry.
GEO-33: rendered body drag and view-normal rotation on desktop and touch;
model-mm/scene-m axis conversion, transient mesh preview, explicit stage/apply,
single undoable transaction; cancellation restores prior geometry.
GEO-34: optional UXML analytic chord error budget (µm, 0 preserves manual
segments); generic analytic assembly budget in mm. For annular pipe and circular
bend surfaces use radius/sweep-derived bounds; unknown curved boundaries retain
existing mesh and warn, caps warn without suppressing geometry.
Actual input replay (owner-private): 10 originals, 139 occurrences, 53 native
physical bodies, 86 lack sufficient/consistent physical authority. 53/53
published bodies and typed source anchors survived computational editable
round-trip; 10 endpoint-change/revert controls passed. Chromium 20/20
cross-application original-source publication/conversion journeys, 12 actual-body
drag/rotation, 20 rollback cycles and 2 cancellations passed (desktop/mobile
touch); 18 existing editor and 12 reverse checks passed. Three facet budgets
on all 10 originals, 30/30 retained eligible inventory. Targeted PCD suite
and new regression test passed. This developer replay is not a fresh IR.

## 2026-12-20 — GEO-36–40 corrective continuation
Owner approved next five tasks, actual source and browser validation, both drafts
unmerged. Baseline exact tree cd0a9813cc29df1859d90f334d1a71ddf8683fe2.
Source-bound body pose/role editing is separate from typed engineering anchors
and source graph. No new engineering dimensions or solver defaults. A fresh
reviewer receives independent original inputs before seeing the candidate.

GEO-36: added source-bound body editor (isolated real mesh on the existing
canvas) with numeric and direct drag/rotation, role, cancel and undo/redo.
Actual source anchors, engineering topology and original immutable source stay
unchanged; edited pose is explicit, attachment validity is unverified.
53/53 selectable real bodies, 15/15 multi-anchor edits, 30/30 undo/redo and
65/65 rejection/recovery controls passed; 60/60 final Chromium checks across
three actual source models and two viewports. Two preliminary gesture runs
(58/60 and 57/60) retained: canvas scrolling changed projected hit location;
final replay measured hit points after dialog closure. 20/20 original model
publication/conversion journeys. Original source 139 occurrences, 53 physical
bodies and 86 unresolved; no new authority fabricated. New targeted test,
PCD and modular checks run locally. Independent reviewer and exact-head CI
separate. No merge, deployment or solver-default change.

## 2026-12-20 — GEO-41–45 corrective continuation
Owner approved next five tasks with actual source models and browser validation; keep draft unmerged. Exact prior tree 75fbc92b05f626096d64e9efc5cd2b39fe1b0aae (head 6e3667c73f65ae849de5968f3a38cec7aeb93815). Scope: source-derived adjacent bend ownership and trim integrity, typed anchor/port no-op custody, explicit physical export intent, source-evidence resolution and matched performance. No inferred missing dimensions or silent geometry changes. Fresh independent review cold first.

### GEO-41–45 corrective implementation, 2026-12-20
- Source-authorized native bend recovery: unique CP/EP1/EP2, incident pipes, OD/wall, equal tangent setbacks and compatible angle/radius. Ambiguity or conflicts produce an explicit warning, not fabricated body geometry. BM1 11 → 13 written bodies; original engineering anchors/connectivity are retained.
- Native typed anchor/port/segment/support/owner custody records: unchanged editable graph certificate; restore exact source typed records and occurrence order only when valid. Actual worker path excludes mirrored attributes from signature. Any engineering geometry edit invalidates certificate; body-only edit does not. Recovery transport chunks include typed custody.
- Scene context toggle and explicit physical export-off warning for body edits. No solver defaults changed.
- Reproducible browser and native checks, source documentation and immutable receipts held in owner-private GEO-41–45 evidence; no proprietary models added to Git. Independent GEO-45 Stage 1 sealed before candidate inspection. Remaining geometry with insufficient source data is not represented as physical geometry.
- Draft only; no merge/deploy.
- Independent GEO45 negative corrections: raw main-editor no-edit publication now retains source route authority (rather than rewritten editable route IDs); SP01 mixed CP/already-tangent end recovers the documented trim. Cross-owned source port rows are quarantined from live topology, retained as structured evidence and warned, not certified as valid.
- CI contract delta (test/report only): original analysis CP/BP are retained on no-op UXML exchange, exactly matching source IDs and fields, while no unsupported live outlet host, extra port or segment is created. The older assertion required discarding source records; replaced by stronger exact-source and negative-authority assertions. Focused local suite 5/5. Independently reviewed production tree unchanged.

## 2026-12-20 — GEO-46–50 corrective campaign
Owner authorized next five tasks (geometry creation/recovery highest priority, actual original source and browser replay, all three PRs remain draft/unmerged). Retain source and editable authority; no inferred missing dimensions, solver defaults, or deployment. Exact previous draft heads are recorded in GEO-41–45 return. Target classify every outstanding occurrence, source-qualified recovery / explicit authored geometry, duplicate raw/typed diagnostics, repeat import lifecycle, independent native contour and receiver checks, exact-head verification. Independent Stage 1 source-only assessment initiated before candidate review.

### GEO-46–50 corrective continuation — 2026-12-20
- GEO-46 reproduction: real replacement-confirmation decline left persistent Loading despite preserving the current model. Current source intent now owns text open/cancel/finish; protected restore reports cancellation, stale intent cannot publish; modular 600-line limit maintained. Actual originals: 60/60 repeated loads, 10/10 declined replacements, 10/10 retries, desktop/mobile, zero page errors.
- GEO-47: typed-versus-raw duplicate authority and canonical numeric/unit/JSON evidence; retain raw/typed records and warnings; no historical snapshot treated as live. Actual 20 mutations and 20 controls.
- GEO-49: generic source-anchored polygon (holes)/annulus with validated mesh preview and orbit, explicit evidence/role, two unique owned anchors and radial reference, direct dimensional evidence amendment with provenance. Actual 12 authored sections, independent material-volume calculation; 2 WT flange authored orientations enable 24 vs 22 bodies; not original evidence. Original pack remains 139 occurrences, 55 physical bodies, 83 insufficient source records, one contradictory reducer. 18/18 browser source authoring/converter checks. No original engineering dimensions guessed.
- Validation: test:pcd and test:phase0 passed; actual private evidence retained owner-only; correction remains draft, not merged or deployed. Production scope remains evidence-limited.
- Independent first-freeze falsifiers triggered correction: compare live derived OD/wall aliases and installed gasket override dictionary/JSON against typed authority; preserve nominal-vs-installed distinction; stamp source authority as unverified when contradictory, with entered amendments explicitly distinct. Unknown/self/nonreciprocal native port target warns, preserves original record and does not silently repair. Five actual independent conflict mutations + five untouched controls, three connection falsifiers passed. Source preview now shows an orange open wireframe envelope for dimensionless pipes/bends, with persistent warning, verified live Solid 3D vs dimension-qualified SP01 (4/4 browser checks; no horizontal overflow); qualified wall geometry remains hollow. Final editor phase0 passed, actual 82/82 repeated import controls and 18/18 recovery browser checks. All drafts remain unmerged.
