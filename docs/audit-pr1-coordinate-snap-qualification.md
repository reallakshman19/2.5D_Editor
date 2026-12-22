# Audit PR1 — coordinate, snap and plane-lock qualification

Baseline: `main` at `caef77b46daff239ac1f4bea2077a87ea0fffb4a`, the exact revision documented in the 22 December 2026 master audit. Scope: T0.1-D1/D2/D3 and T0.2-D1/D2/D3/D4 only. The original Windows `audit/qualification` directory is absent from the Git tree and shared Drive folder; these tests independently reproduce the relevant failures and validate production code, not the missing original harness.

| Audit finding | Verification on main | PR1 change / evidence |
| --- | --- | --- |
| T0.1-D1 | Solid cursor read from mixed view-plane scene units | Exact view-plane read converted once through shared PCF model axes; native DXF WCS preserved. Real perspective views and live browser check. |
| T0.1-D2 | Profile switches cleared preset and forced front | Keep current explicit engineering preset when switching camera/visual profiles, including non-empty models. 12 browser transitions + unit coverage. CAD defaults unchanged. |
| T0.1-D3 | Both line diagram callbacks invoked same viewer mode setter | One mode notification, compatibility fallback for older callback-only callers. Actual browser button dispatch. |
| T0.2-D1 | Orthographic metres were compared with mm; perspective fixed 50 mm | CSS pixel aperture projected at actual feature depth; scene-to-model tolerance scaling; exact source point. Baseline 0/36 vs patched 36/36 separate real-camera orthographic probes (7 px offset, zoom 0.1–8); outside-aperture rejection; perspective probes. |
| T0.2-D2 | Wrong axis swizzle in non-CAD snap marker | Shared scene axes, camera-facing and depth-scaled marker; browser asserts exact model coordinate of marker. |
| T0.2-D3 | Planar kernel rejected vertical routes; no inline fittings in candidate collection | Authored physical projection (pipe endpoints/midpoints, fitting ports/centres, spatial nearest/perpendicular/intersection); restrict candidates for explicitly selected guide plane. Native planar CAD rules remain intact. |
| T0.2-D4 | No bore warning; HUD raycast did not pass CSS tolerance/reference policy | Advisory nominal-size mismatch warning, shared NPS/DN normalization; screen tolerance + exclude GLB reference for engineering modify/insert pick. Does not make a specification change or certify mating compatibility. |

## Local qualification (22 December 2026)

- Node 24.24.0, Three.js from the root lockfile: 138/138 selected regression/qualification tests passed, covering CAD native grips and snaps, DXF grips/splines, camera, visual modes, HUD draft commands, route topology, 3D Edit plane/identity/gizmo and engineering line batches.
- Chromium 147.0.7727.0 headless (local npm-distributed Chromium, not the audit's Windows Chromium 148): 36/36 production HUD mousemove/click aperture checks (three visual profiles, six zooms, endpoint and midpoint); 2/2 additional vertical-riser click checks; 12/12 plane transitions; exact source point and marker positions; one mode callback; editable-source raycast options; zero console/page errors.
- Module-size gate passed on the locally materialized source subset. A stale pre-existing camera source-string assertion (17/18 baseline tests passed) was updated to match the already-present active-key/default-sphere behavior; new behavioral tests independently exercise the actual transitions.
- New qualification workflow runs the same targeted regression suite and production HUD Chromium fixture on a full checkout. CI is separate from local results.

Run:
```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test tests/engineering-hud-snap-qualification.test.mjs
npx playwright install chromium
node tests/engineering-hud-snap-browser.mjs
```
For another compatible installed Chromium, set `CHROMIUM_EXECUTABLE_PATH`. The browser fixture uses actual route-engine projection, renderer and HUD click handlers with a minimal source adapter and local Three.js import map, not full main-page UI or the original catalogue audit. The qualification does not claim all eleven audit tools or PCF/GLB round-trip release criteria pass. PR2 onward remain out of scope.
