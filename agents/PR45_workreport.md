# PR45 — Workspace UI Authority R01
## 0. Mission control
| Field | Value |
|---|---|
| Mission | Recover PR43 and resolve Stage-2 IR UI defects |
| Source | https://drive.google.com/file/d/1qlV7x1hWyFThWr7WuDPqt8Ha-HSYOej7/view |
| PR | 45 draft |
| Branch | fix/workspace-ui-authority-r01 |
| Base | 428d3d19ccd25888c435a3690c8c6924afe17259 |
| Current HEAD | Batch C main compatibility and extended overlay candidate containing this report |
| Stage | 5 U03/U05 consolidated closure batch C |
| Last completed | U01/U02 implementation; CAD CI passed |
| Engineering status | U05 native selection regression correction; exact CI pending |
| Exact next action | Obtain exact candidate runtime receipts; challenge real prepared/unprepared catalogue; complete PR39/44 compatibility and engineering replay |
Handover: PR43 parent and main tree identical; exact 62-file PR43 delta retained. PR39 is 106 commits behind; do not merge stale branch. PR44 untouched. U02 responsive shell changes implemented, not yet browser verified.
## 1. Engineering intent
Preserve CAD and engineering source data while ensuring reachability and consistent responsive layouts. No new gates, no mocks.
## 2. Mission status
| Work | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| U01 PR43 source custody | P0 | IMPLEMENTED | 2 | exact tree comparison |
| U01 PR39 semantic review | P0 | INVESTIGATING | 2 | old patch inspection; residual review pending |
| U02 responsive shell | P0 | VALIDATED | 2 | catalogue, rail, compact strip, grouped sync, settings popup |
| U03 command lifecycle | P0 | IMPLEMENTED | 3 | IR-08/09/10/14 |
| U04 overlay/runtime | P1 | IMPLEMENTED | 4 | IR-16/17/18 |
| U05 integration | P0 | IN_PROGRESS | 5 | PR44 coexistence |
## 3. Engineering item register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | IMPLEMENTED | IR-01 missing PR43 | yes |
| ISS-002 | defect | P0 | IMPLEMENTED | IR-02–07,12,13 responsive layout | yes |
| ISS-003 | defect | P0 | IMPLEMENTED | command HUD/cancel | yes |
| RISK-001 | risk | P0 | INVESTIGATING | stale PR39 semantic overlap | yes |
| RISK-002 | risk | P0 | ACCEPTED | PR44 overlaps viewer/renderer | yes |
| DEC-001 | decision | P0 | ACCEPTED | exact source delta without branch merge | yes |
| DEC-002 | decision | P1 | ACCEPTED | compact retains all commands, scroll if required | yes |
## 4. Verification
Actual browser witness integrated in inherited W03/W04. Five critical: inventory parity, reachability, bounded toolbar, checkbox/dialog placement, original native edit behavior. Two general: settings height invariant and viewport parity. Not yet executed. Original report no blind Stage1 certification.
## 5. Next five
PR39 per-hunk semantic inventory; actual 82 palette observations/8 states; U03 328 capability observations/20 cancels; U04 36 overlay transitions; U05 30 edits/20 switches/10 save/reopens. No merge without Approved.
Concept https://docs.google.com/document/d/182dCZ00BEkes-Nfib9gJN9O8d_wWQKosRRv3PKjBiZs/edit

U03: actual-controller activation outcome, explicit unavailable BL/OCR, shared form HUD mode and close synchronization, one monochrome path registry. 7 source contract falsifiers added. U02 previous CAD CI 465 passed, 1 skipped, 56 native 3D; Windows browser pending. Full 328 actual command observations not run.

U03 follow-up source review: exposed existing HUD cancel through public API (previous caller optional-chained nonexistent method); added actual browser BL/OCR refusal and annotation Escape/Close/HUD cancel across Piping and Line diagram. Prior U02 Windows workflow walkout batch II step completed success; detailed per-case receipt not retrieved, do not infer all observations passed.

U04: scoped registry retires owned modeless/modal dialogs at workspace switch; focused Escape routed once. Equipment, inventory and diagnostics retire pending subscriptions/work on close; property/material/default/runtime/LAFEA/catalogue dialogs and Project settings registered. Existing Layer Manager, ViewCube, BM1 and Macro closed on viewer exit. Linked theme is explicit user preference; independent 3D canvas remains unchanged. Catalogue unavailable error includes preparation path and retry. Full browser receipts pending; no claim of 36 observations. U03 exact predecessor CAD contracts/phase green. PR39 semantic residual and U05 integration outstanding.

U04 validation: seven registry/theme contract falsifiers and actual app browser witness wired into existing walkout batch II. Modal catalogue uses native dismiss; switch checks use modeless dialogs. Four theme states and model JSON invariance. 36 complete overlay transitions not yet demonstrated. Prior U03 exact CAD contracts and Linux runtime succeeded; Windows walkout I/II/III steps completed. Exact case receipts still to inspect. Theme initialization follows stored shell when linked. Catalogue close invokes native dialog close before removal.

U04 CI reconciliation: d750a84 new U04 walkout/unit group passed on both Linux and Windows; CAD contracts, Phase Gates and deployment passed. Wider Linux branding/engineering step failed; exact log not available during run. Source inspection established new themeLink key must not be included in legacy migration map (editor-branding test iterates every legacy key); separated it as APP_THEME_LINK_KEY without changing stored value. Latest candidate full CI pending.

U05 independent receipt reconciliation (artifact 16831268204, exact predecessor 5f23f7e): W01/W02 18 PASS, W03/W04 17 PASS + 1 FAIL, W05 6 PASS. U02: 82 palette reachability observations, 4 toolbar states with 49 commands each, checkbox 13x13, centered catalogue, unchanged toolbar height. U03 failed at page.goto timeout before observations; advisory workflow success was not proof. Artifact 16833107698 also reveals native transfer regression: R14 selection [] after switching, hidden/missing WCS form, independent preview continuity assertion. RCA: U03 public HUD cancel invokes normal Escape (idle selection clear) from workspace switch and pre-palette callback. ISS-004 P0: separate command retirement from Escape; preserve native selection. U05 adds 20 actual transfers on rack, reuses already loaded production app for U03/U04; rerun R14 native exchange. PR44 2d31ab1 overlap three paths: workflow, scene-renderer, viewer-tab; no merge. PR39 inspected support indexing/translation, copy semantics, SJSON, valve geometry, camera, debug, command bar, editor support preview; newer authority retained rather than stale patch. Residual review not fully closed. No 328/36/30/10 completion claimed.

## 6. Closure batch A — shared command viewport layout
Original Stage-2 report https://docs.google.com/document/d/1uRQHODuJxSFE8YwP7tv99GYRzZf5tTTlzxTR54u-P98/edit ; owner requested batches. Exact predecessor 5fad688 all four workflows green; actual walkout 43/44, U03 failed because annotation XYZ textarea intercepts HUD cancel. Exact previous R14 native exchanges 12/12 per retrieved receipt; 20/20 rack transfers, 18/18 overlay transitions, 4/4 theme states, 82 palette reachability. Main advanced to PR46 30b383b; branch reconciliation reserved for batch C. ISS-005: independent absolute shared form overlays existing HUD dock. Batch A places shared forms/endpoint editor in same flow dock, scrolls it, keeps canvas/gizmo stage unchanged, external HUD returns to dock instead of retaining a conflicting drag location; mobile external HUD uses shared flow, independent CAD retains floating behavior. Endpoint local close now retires owning shared controller. No new geometry parameters or changes to engineering data. Added actual mouse/focus/hit-test checks in existing U03 across both engineering modes and 1440/1100 widths: 36 rows planned (8 refusal,24 annotation keyboard cancel,4 combined close/click cancellation), including dragged HUD redock, source unchanged. Tests pending exact CI; no claims of passed runtime. Remaining full 328 parity, 8 layout,36 overlay, 2 runtime cases and PR39/44/46 reconciliation. No merge. 

## 7. Closure batch B — controller-owned palette identity and browser matrix
Predecessor 4e44aa8 has no attached pull_request or push workflow run and zero check runs at inspection. Do not infer A success. ISS-006: native draft/insert/annotation activation previously set palette independently of real controller; bridge now publishes actual live controller tool, including idle/refusal and direct keyboard or command-bar paths. Engineering HUD subscriber publishes normalized live tool, retires shared editor on external-mode exit. OCR alias canonicalized; aria-pressed follows active tool and per-command aria-busy records pending async actions without disabling commands. Native geometry-form Escape retires command without idle selection clear; Piping switch retires native command and resets stale CAD HUD after clearing source. Existing 41 palette entries unified through same dispatch. Added real browser 4x82=328 activation/cancel observations, per-state JSON with pass/fail, and eight responsive blank/loaded toolbar combinations; no force click or simulated controller. Matrix loaded conversion must restore original model through actual Undo if it commits. Local container inaccessible in this turn; no runtime execution claim. Existing B02 10/18 verified findings remain until exact receipts. 36 overlay/runtime cases and PR39/44/46 reconciliation remain. No new gate or merge.

## 8. Closure batch C — current-main source compatibility and overlay lifecycle
Live main 30b383b (PR46) vs old base 428d3d1: nine changed paths; eight are byte-identical to the old base in PR45 or new in main, copied by exact main blob reference (five production paths + three tests). Ninth workflow overlap reconciled by retaining PR45 tests and adding PR46 WT01 test; batch II advisory timeout 8->22 min and Windows job 65->85 min to accommodate 328 additional real UI cases. No new release gate. No merge or change to main. PR44 live 1a0077b has five path overlaps: workflow, renderer, coordinator, viewer-tab and inspector; no unfinished worker/performance source imported. PR39 semantic residual remains. ISS-007 delayed native details toggle can register settings after workspace switch: claim ownership on actual summary click, reject delayed acquisition outside active viewer. Extended overlay witness 18->36 transitions across nine actual controls, retaining four theme observations. Matrix now proves source population for blank/loaded states and persists per-case receipts rather than losing partial results after timeout. Prior A/B exact CI absent; 7 local module falsifiers reported in prior evidence, no new actual browser or 36/328 pass claim. Actual runtime prepared/unprepared replay still required. Existing 10/18 verified closure unchanged. Next: exact candidate CI/browser receipt, physical engineering roundtrips, PR39/44 semantic integration reconciliation.

### Batch C engineering witness
Local Node 22.16 replay on recovered baseline source overlay: PR46 WT01 3/3 plus four independent analytical contract cases, total 7/7. Seven directly compared source/test/reader Git blobs match exact production commit 9b2762e. Full checkout dependencies not all independently hash-verified; not full integrated browser. Four pipe mass comparisons match independent annular volume at existing reader output six-decimal kg precision; max absolute error 3.66448e-7 kg. Initial witness used 1e-7 kg tolerance, failed solely at documented output rounding; retained both receipts, no production precision change. Fourteen NPS table checks and fourteen DN inputs, four missing-dimensional families, ten three-restraint metadata publication/re-import cycles, edited anchor provenance. Metadata cycles are not full file exchanges. New independent tests retained in same existing engineering CI test command. No exact A/B/C workflow run yet; previous native R14 12/12 and 20/20 transfer receipts are predecessor-only. Prepared catalogue snapshot absent in local recovered checkout; no fake source generated. Remaining actual 36/328/8, prepared/unprepared runtime and 30 edits/10 full exchanges/reopens require runtime execution. PR39 residual and PR44 overlap reconciliation remain. No merge.
