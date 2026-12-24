# Audit PR2 — pipe routing and elbow tangent qualification

Base: `main` at `e1adc1d90c472a23a95a931fcd0cc9f98e315e98` (merged PR #112). Original findings are in the 22 December 2026 master audit. Scope is T1.1-D1 and T1.1-D3. T1.1-D2 catalogue SKEY / ITEM-CODE remains a separate catalogue task.

## Decisions and reproduced defects

- **T1.1-D1:** default HUD Manual / sharp routing has no authorized bend radius. On baseline, the derived 250 mm schematic ELBOW was emitted in PCF even though pipes continued to the sharp corner. The new baseline reproduction failed on the extra ELBOW block, and invalid / competing tangent scenarios emitted phantom elbows too. Do not invent a fabrication radius or promote advisory corner anchors into physical ports. Manual/sharp exporting retains the two adjoining pipe spans, skips the synthetic ELBOW, and emits an explicit warning. An advisory CEG/UXML corner remains labelled VISUAL_CORNER_ONLY with no physical ports or segment; it cannot render as another physical solid, appear as an additional snap endpoint, or leave a dangling portable PCF connection. Existing active sharp pipe geometry remains as authored; it is not a qualified fabrication elbow.
- A sourced catalogue elbow continues to materialize its two real tangent nodes and ports. An explicitly specified compatible radius produces a dimensional export bend with exact tangent coordinates and the actual angle/radius. Refuse to publish an invented physical elbow for impossible/overlapping trims, unresolved datum, protected/fixed corners or occupied pipes. Existing live schematic versus explicit physical-export contract is retained.
- **T1.1-D3:** the initial HUD-forward-collinear test produced two contiguous PIPE blocks. Prepared HUD LINE continuation now extends the original free pipe and its endpoint when direction and topology are compatible. Preserve stable record identities, immutability, worker publication, undo/redo and actual coordinates. Explicit segment/node IDs, reverse/oblique directions, imported records, attached/fixed/connected or otherwise protected boundaries and spec changes retain separate spans. Existing historical/imported models are not mass-normalized, and purposeful split operations are not coalesced.

**Added on 24 December 2026:** the views, GLB and RVM now show a bend at such a corner (`core/engineering/shown-corners.js`). What T1.1-D1 decides for the model stays as it is: no physical ports, no extra snap point and no ELBOW in PCF. The browser qualification checks both.

## Local test evidence — December 22, 2026

| Gate | Observed |
| --- | --- |
| Original focused qualification on baseline | 5 passed / 9; 4 reproduced failures |
| PR2 focused regression and qualification (final) | 14/14 passed |
| New dedicated routing CI command | 70/70 passed (includes focused tests) |
| Previous PR1 regression command | 138/138 passed |
| Broader selected route, native CAD, history, physical fitting and export suite | 217 passed / 219; 2 blocked by absent generated snapshot |
| Real Chromium 131.0.6778.0, production HUD and renderer | Manual 2 PIPE, 0 exported ELBOW, 3 visual profiles; catalogue-fixture 1 ELBOW, inlet/outlet gaps each 0 mm; zero browser errors |
| PR1 real Chromium requalification | 36/36 snap probes, 2/2 vertical riser probes, 12/12 plane transitions, zero browser errors |
| 600-line architectural guard | Passed on the locally materialized checkout |

The catalogue browser fixture is a deterministic dimensional record fed through the actual catalogue-resolution/trim command path, not a claim that the real pinned database was qualified locally. Two broader tests could not complete because `data/catalogue/snapshot/manifest.json` is generated during runtime preparation and is absent in this checkout: actual pinned DN65 source OD discrepancy and U02 source-backed connected valve replacement. The dedicated non-advisory CI includes a separate job using the pinned PipeComponentData checkout, runtime preparation, and both original tests. Hosted Windows/full engineering gates are separate from local results.

## Run

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test tests/audit-pr2-routing-qualification.test.mjs
npx playwright install chromium --with-deps
node tests/audit-pr2-routing-browser.mjs
```

See `.github/workflows/audit-pr2-routing-qualification.yml` for the complete blocking qualification and pinned-source jobs.
