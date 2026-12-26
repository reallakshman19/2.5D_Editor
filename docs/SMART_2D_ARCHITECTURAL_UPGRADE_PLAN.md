# Smart 2D architectural upgrade plan

**Release record · 26 December 2026 UTC.** The plan began at `8ddb7686`. P0–P5 first shipped in the static Pages editor at `7b732487ae0b4aeba3d28e38a74846a86fd4ce02`. Pages deployed and qualified ordinary pipe snaps at `e4a0fae2d24df07b1a7b51a64705bef4994e6388` and the bare-span snap-to-tee handoff at `73efa170da04620cecac6d67e7fed5c318fc1480`. Sections 2–7 record the baseline, design and targets. Sections 8–17 record delivered work, remaining gaps and qualification evidence. [Original drafting audit](SMART_2D_DRAFTING_AUDIT.md) · [P0–P5 release](#13-deployed-release-and-live-qualification) · [Ordinary snap release](#15-ordinary-pipe-snap-qualification) · [Bare-span handoff release](#16-bare-span-snap-to-tee-handoff) · [Local indexed tee qualification](#17-page-backed-tee-authoring)

## 1. Design for the working area, account for the whole plant

Keep one editable engineering model. Give each accepted edit a revision, an exact set of changed records, and the dependencies that need rechecking. The canvas, property editor, material take-off (MTO), interference checks and file writers should all consume that revision. Load and draw detail near the designer. Keep a lightweight directory of the entire plant so a pipe outside the view can still affect a snap, a clash or a quantity.

**First delivery slice.** The branch workflow established the prepared edit contract before the indexed project format. It qualified plan snap, preview, commit, 3D, diagnostics, UXML, undo and reopen on the audit and scale fixtures. [P0 and P1 implementation](#8-p0-and-p1-implementation)

**Professional workflow outcome** — designers can answer “what will change?”, “why was this part chosen?”, “what has actually been checked?” and “can I recover and issue this exact revision?” directly in the editor. The application remains a static download. All project computation and storage stay on the user's device by default.

## 2. Pre-upgrade evidence and limits

| Existing capability to retain | Gap to close |
| --- | --- |
| [Live worker ownership](../runtime/engineering/live-authority-client.js), normalized records, [publication deltas](../editor/published-model-delta.js), undo and compatibility edits | A local sync edit can relinquish ownership. Add one shared command contract across entry points and explicitly fence stale previews and results. Avoid a second writer or history stack. |
| [Authored port index](../core/engineering/authored-port-index.js), [branch validation](../core/engineering/branch-port-connection.js) and [segment spatial worker](../runtime/engineering/spatial-worker.js) | [Endpoint search](../editor/source-endpoint-search.js) caches route contents but still visits each other route's candidates. Use indexed physical faces before enabling pointer-rate snap queries. |
| [Diagnostics worker](../runtime/engineering/diagnostics-worker.js) accepts route updates, and the panel already flags partial scans | [The evaluator](../core/engineering/network-diagnostics.js) rebuilds topology and sweeps all pipes per result. Its comparison cap can end the scan with large regions unchecked. [Export review](../core/engineering/export-preflight-review.js) requests topology only. |
| [Work scheduling](../runtime/engineering/work-scheduler.js), [transport windows](../runtime/engineering/authority-transport-budget.js), line batches, instancing, overview geometry, pick indexes and label limits | CPU concurrency and individual caches have limits. Coordinate memory and eviction across model, workers, GPU, recovery, catalogue and export. A page hidden by the camera can still own engineering records. |
| [IndexedDB recovery](../runtime/engineering/project-db.js), compact history, deduplicated meshes and [portable project reader](../core/engineering/project-format.js) | Portable JSON still uses whole-document parse and stringify. [Project I/O](../runtime/engineering/project-client.js) has buffer copies and local fallbacks. Large saves and imports can peak far above steady-state editing memory. |
| [GitHub Pages packaging](../.github/workflows/deploy-pages.yml) and [pinned family loader](../data/catalogue/library.js) | The local packed build contains 75 files totaling 22,022,833 bytes. The fitting family alone is 6,410,927 bytes on disk. Measure actual cold requests separately. Split frequently used lookup data from large detail records. |

### A reproducible failure at scale

I ran the repository's [mixed routes, loops and branches fixture](../tests/engineering-ir19-mixed-model.mjs) through the production endpoint search and diagnostics in Node 22.23.2 on Windows, Intel i5-9300HF. Each query had one known hit at the first node of route 1, excluding route 0, with 1 mm tolerance. Search used 20 warm-ups then 100 samples. Each scan below is one run. The two scans use the same model in order, so elapsed times include different cache and runtime conditions.

| Pipe spans | Warm search p50 / p95 | Default scan | Complete comparison count | Complete scan time |
| ---: | ---: | --- | ---: | ---: |
| 10,000 | 0.54 / 0.80 ms | Complete | 140,766 | 0.34 s |
| 50,000 | 3.16 / 4.29 ms | Partial at 2,000,000 | 4,182,146 | 2.44 s |
| 100,000 | 5.58 / 8.50 ms | Partial at 2,000,000 | 17,107,746 | 6.53 s |

Doubling spans from 50k to 100k increased sweep comparisons by about 4.1× on this layout. The cap counts many pairs subsequently rejected on the other axes. It says little about the fraction of the plant checked. These are algorithm measurements, with no browser rendering, worker transport or real project performance implied.

**Controlled negative case.** I appended two isolated 100 mm OD pipes 40 mm apart beyond the original X extent. Both 50,002 and 100,002 span runs showed zero reported overlaps with `partial=true`. Both complete runs found exactly one. The default warning is correct. A professional review needs a way to finish the remaining work and navigate to the pair. Increasing the global cap alone leaves the growth problem intact.

## 3. One engineering authority and disposable projections

Preserve the [document architecture contract](CAD_DOCUMENT_ARCHITECTURE.md). Native piping and PCF-derived semantics belong to the engineering graph (CEG). Original CAD documents keep their own save fidelity. Meshes, projected symbols and labels are derived views. A route's line number, a spatial tile and an object's identity are separate concepts.

```mermaid
flowchart TD
  UI[Smart 2D, 3D, Inspector, keyboard and macros] --> Q[Indexed pick and intent]
  Q --> P[Read-only plan at revision R]
  C[Pinned catalogue and project rules] --> P
  P -->|Preview then Apply| W[Existing single engineering writer]
  W -->|Revision R+1 and change set| D[Dependency and invalidation service]
  W --> H[Undo and recovery journal]
  D --> S[Ports, bounds and connectivity]
  S --> Q
  D --> V[Visible render pages, annotations and picks]
  D --> M[Quantities and evidence]
  S --> A[Resumable checks and issues]
  W --> F[Pinned revision reader]
  F --> E[Project save and export]
  A --> E
  M --> E
```

### Contracts to implement

| Contract | Responsibility and invariant |
| --- | --- |
| Physical reference | Use project identity plus stable owner ID, route ID where scoped, occurrence ID and face role. Resolve to the current node, XYZ in model mm, local axis, end form, occupancy and size evidence. Construction centres support dimensions, never physical incidence. Maintain explicit old-to-new role mappings on replace, split and join. Ambiguity creates a broken reference. |
| Edit plan | Include command ID, project/owner epoch, base revision, selected scope, read dependencies, catalogue/rule pins, proposed writes and removals, preconditions, impact counts, conflicts and alternatives. A preview has no model side effects. Apply checks the revision, pins and occupancy again. A stale plan returns a refreshed diff for confirmation. |
| Commit receipt | Extend the existing record delta with before/after bounds, changed port IDs, host/owner changes, affected line and class keys, annotation dependencies and inverse history. Assign the next revision once. Undo/redo also publish fresh revisions. A failed multi-record edit publishes nothing. Keep the recovery acknowledgement separate from the live revision. |
| Engineering value | Record the declared value, effective value, unit, owner, source row and revision, rule or calculation, status and reason. Distinguish zero, unknown, conflict and inapplicable. Preserve unrecognized populated source fields on supported round trips. |
| Derived result | Key by project, epoch, revision, scope and relevant pin versions. Carry coverage, exclusions and reason for incompleteness. Reject obsolete replies. Reuse prior work only when its dependencies are proven unchanged. Cache loss must be recoverable from authored data. |

**Where the code goes.** Keep pure rules and plan builders in `core/engineering`. Extract command-family handlers behind the existing [network transaction](../core/engineering/network-transaction.js) entry point. Let `editor` translate tool intent and selection into plans. Keep worker scheduling, page delivery and persistence in `runtime/engineering`. Renderers and forms subscribe to typed results. Writers under `formats` declare their supported fields. Migrate one command family at a time and run parity tests against the existing path. Retire each duplicate mutation path after parity.

**Example of bounded work.** Moving a tee invalidates its old and new bounds, incident spans, links, connected takeouts, hosted supports, dependent dimensions, quantities and nearby interference pairs. A tag-only edit refreshes its label, search entry and report row. It schedules zero geometric checks. A class-wide change may genuinely touch every line. Show that scope and prepare it in cancellable batches, then publish one validated revision.

## 4. Large models on static Pages

### Delivery and storage policy

1. **Publish code and public reference packs only.** Use the existing static build, relative URLs under the repository subpath and a build manifest with versioned worker, codec and catalogue filenames. Lazy-load importers, full solids and detailed catalogue families. Index by family, type and DN, retaining stable source row IDs and revision checks. A pin mismatch disables dependent changes with an explanation. Keep user projects and private class libraries out of the deployed bundle.
2. **Make the baseline portable.** Require no API server, database server, custom response headers, shared memory, background daemon or remote file-range service. Use normal module workers and transferable typed buffers. Feature-detect direct file access, persistent storage and optional origin-private file storage (OPFS). Support file input and bounded Blob downloads. Offline caching can follow a verified build install. If a required pack is unavailable offline, preserve edits and identify the missing pack.
3. **Keep the current project reader.** First measure peak usage across open, save, undo, crash recovery and export. Admit legacy JSON only within a conservative estimated working budget including decoded text, expanded assets, history and transient copies. Never send a large failed worker operation straight back to the UI thread. Provide a size explanation and a safe retry path. A new output format alone cannot make an old oversized JSON input safe. Qualify a separate streaming legacy importer before promising that migration.
4. **Introduce an opt-in indexed package when the measurements justify it.** Use a versioned manifest, units, catalogue pins, global ID and bounds directory, cross-page references, record chunks, annotations, history, deduplicated assets, per-chunk integrity checks and a final directory with offsets. Read user-selected file slices locally. Use independent compression per chunk. Store authored records once, with tile references for long objects. Stage new files, verify completeness and reopen before replacing a known-good copy. Keep legacy readers and offer older-format export only when representable. Never silently downgrade new fields.
5. **Separate crash recovery from the user's project file.** Extend the existing revision-checked IndexedDB recovery with periodic checkpoints and bounded journal replay. Persist changed chunks, then atomically publish the manifest pointer. Keep the previous checkpoint until verification. Handle quota denial, eviction, tab conflicts, permission changes and interrupted writes. Show live revision, last recoverable revision and last explicitly saved revision separately. Fork on conflicting writers. Offer a portable save when local recovery fails. A download request alone does not prove a disk write.

### Keep the active working set small

- **Two independent indexes.** A semantic directory maps ports, relations, owners and reverse dependencies across the plant. A spatial hierarchy maps conservative XYZ bounds to lightweight IDs. Subdivide dense regions, place oversized spans in a higher level, and split very long routes into record pages. Deduplicate by stable ID. Fetch neighboring pages for snapping and contact even across view boundaries. Never infer engineering connectivity from spatial proximity.
- **Bounded residency.** Begin with today's in-memory model and paged derived data. For larger indexed projects migrate the existing worker's record tables to a page reader. Keep the global directory, dirty records, active selection and preview dependencies resident. Replace full UI replicas with subscribed slices before claiming out-of-core editing. Pin pages read by a commit or export, release on cancellation, and evict reconstructible detail first. If required dependencies cannot be loaded, withhold that operation. Offer an explicitly limited overview where possible.
- **A shared memory budget.** Count typed buffers, source assets, estimated object costs, GPU allocations, messages in flight and peak staging bytes separately. Start testing at 256 MiB of evictable caches on constrained devices and 512 MiB on the reference desktop. These figures exclude authored data and are tunable. At 80% trim idle pages, stop speculative work and lower visual detail. At the ceiling queue or reject further allocations before starting them. Limit oversized records separately. Verify actual process peaks as estimates can miss copies.
- **Interactive rendering.** Extend line and pipe batches, fitting instances and page pick indexes. Use world-space doubles for engineering, page-local GPU coordinates for distant plants and a viewport-relative origin. During navigation show overview lines and significant symbols. Refine visible fittings, insulation and labels on idle. Keep selected objects and active dimensions visible. Use stable label priorities, collision rectangles and a manual offset. Resolve picks against full engineering precision even when the drawing is simplified.
- **Fair work scheduling.** Extend the current scheduler with predicted bytes per job and cancellation between chunks. Prioritize pointer queries and commit validation, then visible geometry, recovery, background checking and export. Reserve progress for recovery and long jobs. Coalesce superseded pointer queries. On worker loss restore the last acknowledged state and rebuild indexes under a fresh epoch. Avoid replaying an uncertain mutation.

### Complete checks without freezing edits

Replace the global clearance sweep incrementally. Use a hierarchy of expanded pipe bounds, including applicable insulation and tolerances. Query neighbors at both old and new locations. Enumerate each unordered pair once using canonical IDs and deterministic page ownership. Preserve existing finite-envelope, authored outlet and solid-contact rules as separate levels of evidence. Missing dimensions produce an explicit unassessed set. Dense regions can still have quadratic true candidate counts.

Keep port degree and reverse adjacency incrementally. Additions can join groups directly. For a deletion or link removal, traverse the previously affected group to detect splits. If that covers much of the plant, mark the group count pending and finish it in the background. A stale count cannot be presented as current.

Give a full check a revision, rule version, scope, work queue, resumable cursor and completed partitions. Separate **incomplete analysis** from **complete analysis with paginated findings**. Preserve results for unchanged partitions, invalidate cross-boundary pairs as well as local pairs, and expose progress, cancellation and resume. Restart invalid work after edits. Compare small fixtures to independent exhaustive pair checks and the large fixture to a complete reference scan. Provide a selectable issue list with zoom, owner, cause, repair preview and recheck.

## 5. Resolve the audit through shared operations

### Routing, equipment and drawings

- **Snap and connect.** Extend the spatial worker with a physical-face query. Distinguish terminal, empty fitting face, pipe interior and construction point. Use screen distance to suggest candidates and a separate engineering tolerance for acceptance. Stacked elevations require a choice. A unique compatible outlet previews the existing `linkBranch` command. Occupied, reversed, unresolved or incompatible ends show a reason. Keep a deliberate geometry-only snap available.
- **Insert tee or resolve corner.** On a pipe interior, propose split, trims, exact catalogue tee, station remapping, branch and links together. At a corner require a chosen opposed through-run, valid third direction, known elevations and clearance on all legs. Show changed lengths, affected supports, retained line IDs and any conflicting fittings. Offer an alternate route if takeout cannot fit. Never assume which overlapping sketch line owns the run. A free tee needs explicit binding before it participates in connectivity.
- **Batch edit and orientation.** Share one scope resolver across box selection, individual parts, line, class and downstream run. Deduplicate owners. Show matched, unchanged, blocked and affected dependent parts before Apply. Use [Change](../core/engineering/part-change-plan.js) for reducer propagation, preserve independent branches and stop at the next reducer. Axial operator rotation only changes the operator frame. A tee or reducer flip remaps physical roles and must validate connected sizes, geometry and clearances.
- **Equipment and annotation references.** Extend shell/nozzle records with explicit flat or parameterized dished head profiles, local axes, head datum and mounted nozzle references. Saddle stations reference the vessel and distinct hardware records. Recompute nozzle faces and attached piping on a proposed head change. Persist linear and elevation dimensions using endpoint or datum IDs, view plane, measurement mode, units and graphical offsets. Re-evaluate references after edits. Show broken references with a relink action. Start with driven measurements. Driving geometry from constraints is a separate feature.

### Specifications, quantities and deliverables

- **Trace each field.** Defaults seed new lines. Explicit occurrence overrides survive bulk line edits. A pinned part row supplies its physical dimensions. A change of size or schedule invalidates incompatible dimensions. Show disagreements between authored, inherited and catalogue values. A line rating carried as context never becomes a manufacturer's rating. Keep operating cases, units and pressure basis explicit.
- **Version project classes.** Extend the existing specification registry with source, edition, applicable materials, sizes, schedules, end forms, branch rules, permitted operating ranges and precedence. Keep preferred DN steps distinct from allowed choices. Ship CS150/300/600 only as unqualified templates until approved tables and test cases exist. Return pass, fail or unknown with a source and reason per rule. Do not infer pressure suitability from a class name.
- **Reconcile exceptions.** For WT01 offer a grouped preview for the eight missing ODs. Record candidate count, exact source match, scope and dimensional effects. Require explicit selection for ambiguous rows. Keep unmatched values unknown. Report support function, hardware, host section, bolt count and mass evidence independently. Show known subtotals and missing quantities instead of a misleading complete total.
- **Issue from a pinned revision.** Extend export review with a per-format capability table, unresolved references, evidence coverage, and exact check revision. Save remains available with unresolved work. Draft exports identify omissions. A reviewed issue requires the project's declared checks to be complete, with unresolved exceptions recorded against IDs. Package revision, rule pins, quantities, findings and format losses in a local report. Preserve unsupported fields in the native project and disclose losses in PCF, UXML or DXF. Compare exported semantics using independent expectations and a reopen test.

## 6. Delivery order and gates

The rollout design calls for reversible feature switches where behavior changes. Compare old and new readers on the same inputs. Only the selected writer can commit. A rollback must keep a compatible reader for files already created.

| Stage | Deliverable and dependencies | Exit test |
| --- | --- | --- |
| P0 · Establish evidence | Add the two audit replays, seeded pair below, timings, per-worker bytes and action counts to packed-site checks. Record source pins and browser/device profile. | Reproduce today's partial result. Separate cold/warm load, peak memory and UI timing. Include denied storage and no direct file access. |
| P1 · One branch from pick to export | After P0, add typed physical references, plan/receipt, indexed port queries, snap preview and first dependency subscriptions. Keep existing storage. | Both WT01 links persist, undo/redo and reopen correctly. A conflicting second plan fails cleanly. No full endpoint scan on pointer moves. |
| P2 · Complete large-model review | After P1, incremental connectivity, bounded spatial checks, issue navigation, coverage, cache accounting, renderer pages and recovery stress. | Detect the planted pair after pausing and resuming. Moving it away removes the issue. Deleting a bridge splits a group. No hidden-page false clearance. |
| P3 · Production piping | Use P1 plans and P2 coverage for interior/corner tee, flip, batch scopes, line presets, class packs, quantity reconciliation and revision-based export review. | Rebuild both audit workflows. Unknown inputs stay visible. Validate real class records only where independently sourced. No partial write on blocked multi-edit. |
| P4 · Equipment and drafting | Reuse P1 references and P3 evidence for heads, axial nozzles, saddles, hardware, dimensions and annotation layout. | Move a head, change a reducer and split a span. Verify references, symbol direction, measured values, conflicts, undo, reload and export disclosures. |
| P5 · Projects beyond memory | Start the file and memory feasibility test in P0. Proceed after P2 if open/save or residency exceeds target. Deliver indexed package reader, staged writer, page-backed commands and streamed exports in that order. Can run alongside P3–P4. | Open a project larger than the configured working set, edit across pages, export all records and recover after interruption. Prove equivalence with a fully resident reference on smaller pairs. |

**Qualification sequence.** Measure the baseline and negative fixtures first. Compare physical-face discovery with the earlier search, including stacked elevations, occupancy, cross-line links and undo. Qualify snap preview and revision-checked commit for existing outlets before interior splits and corner placement. Sections 13, 15 and 16 record the deployed evidence. Section 14 lists the remaining work.

### Traceability to all 20 audit rows

**16 closed · 4 partial** in the qualified release scope. The [original audit](SMART_2D_DRAFTING_AUDIT.md#gap-findings-and-disposition) records the finding-level disposition and distinguishes editor behavior from remaining project data.

| # | Finding | Status | Qualified behavior or remaining work |
| ---: | --- | --- | --- |
| 1 | Valve handles | Closed | Shared axial angle, matching 2D and 3D direction, and stored operator data. |
| 2 | Reducer and OLET discovery | Closed | Fitting menu access, filtered rows and pinned source distinctions. |
| 3 | Disconnected branches | Closed | P1 checked links to vacant faces with line identities preserved. |
| 4 | Snap and corner tees | Partial | Closed in the deployed loaded editor for compatible outlets and terminals, eligible interior and corner tees, and the bare-span handoff. The packed candidate qualifies page-backed tee authoring and recovery. The original Sketch tie-ins and geometry repairs remain open. [Finding 4 closure](SMART_2D_DRAFTING_AUDIT.md#finding-4-closure) |
| 5 | Measurement datum | Closed | Start and end weld faces plus P4 fitting-face identities that survive replacement. |
| 6 | Vertical pipe | Closed | XYZ, positive and negative Z steps, end-on symbols, stacked picks and elevation dimensions. |
| 7 | Inspector propagation | Closed | P3 line edits batch atomically and retain occurrence overrides. |
| 8 | Advanced property reset | Closed | Active scope and field survive Inspector rebuilds, with Apply feedback. |
| 9 | Repetitive specifications | Partial | P3 presets and sourced validation are available. Approved class sections and operating-case rules remain open. |
| 10 | Title and downloads | Closed | Resident rename and P5 staged native save, revision tracking and on-disk reopen. |
| 11 | Support identity and size | Partial | Tag, actual host section, re-stationing and hardware references are covered. Supplier hardware selection and qualification remain open. |
| 12 | Size and schedule order | Closed | Preferred sequence, full catalogue selection and numeric schedule sort. |
| 13 | Converted elbow | Closed | Tangent and turn checks with pinned dimensions and separate line-rating context. |
| 14 | Downstream reducer | Closed | The resident catalogue-backed preview reconciles the affected run and preserves independently sized branches. |
| 15 | OLET interference | Closed | The verified outward span is recognized as the authored transition. Reversed and unrelated clashes stay in the review. |
| 16 | Open ends and missing OD | Closed | P2 physical incidence and P3 source-backed OD reconciliation cover the editor defect. Original project data still require disposition. |
| 17 | MTO warning totals | Partial | P3 issues and occurrence CSV trace unknowns. Complete supplier hardware and mass evidence remain outstanding. |
| 18 | Label culling | Closed | P2/P4 retain selected labels and allow collision layout and manual offsets. |
| 19 | Vessel and supports | Closed | P4 qualified authored heads, centered mounted nozzles, saddles and a bound-pipe preview. |
| 20 | Multi-edit and dimensions | Closed | P3 batch transactions and P4 persistent, relinkable measured references. |

## 7. Qualification and release criteria

**Regression anchors.** On the local audit implementation WT01 begins at 3 groups, 9 open ends, 12 spans, 8 missing ODs and no pipe overlap. After two explicit connections expect 1 group, 5 open ends, 3 line numbers, 45.213 m of pipe to the reported precision and two exported links. PS-4 and PS-5 remain DN 250 on 273 mm OD hosts. The sketch begins with 7 groups, 16 open ends, 35 spans and 3 overlap findings. Preserve its 400 mm leg versus 457 mm tangent warning until an authorized geometry change resolves it. A lower warning count alone is insufficient.

**Proposed budgets, subject to P0 calibration.** Use a reference 16 GB desktop with at least four physical cores and hardware WebGL, plus an 8 GB constrained profile. Record actual GPU, browser, viewport and power mode. Test the production static build under its subpath. Use 5 cold opens, 100 warm interactions per case, and 3 complete reviews. Report median, p95 where sample size permits, worst case, worker timing, dropped frames and process peaks. Keep the results for each machine separate.

| Scenario | Initial qualification target |
| --- | --- |
| 10k / 50k / 100k mixed spans, reference desktop | Median time from local file choice to usable overview ≤2 / 5 / 10 s respectively. Record time to full edit readiness separately. |
| 100k, loaded working area | p95 pointer-to-visible snap ≤50 ms, local edit to visible acknowledgement ≤150 ms, p95 navigation frame ≤33 ms. No whole-project transfer for a single local edit. |
| Full envelope check at 100k + witness | Complete within 30 s on reference profile while navigation remains usable. Report exactly one planted pair. Never label interrupted, excluded or stale work as checked. |
| 100k open → edit → save → export | Initial target ≤2 GiB incremental browser process peak above empty editor on reference profile. Log GPU and worker usage separately where measurable. After 20 cycles, retained tracked allocations within 10% of warmed steady state. |
| Constrained device and 250k exploration | Prioritize reliable overview, explicit capacity messages and safe recovery. Qualify editing and export separately. No advertised 250k support until P5 passes on representative files. |
| Drafting productivity | Compare identical end states, clicks, keystrokes, correction attempts and elapsed time on branch creation, line setup, multi-change and vertical offsets. Test the original audit's 50% click-reduction hypothesis against the original workflow and record the local baseline separately. |

**Workload diversity.** Extend [the browser scale harness](../tests/engineering-b4-full-scale.mjs), [designer operations](../tests/engineering-designer-scale-operations.mjs), [UXML scale tests](../tests/engineering-uxml-industrial-scale.mjs) and [audit regressions](../tests/smart2d-drafting-audit.test.mjs). Add one very long route, many short lines, stacked dense racks, heavy fittings, distant coordinates, mixed equipment and reference meshes. Specify counts for fittings, links, supports, annotations, source bytes, triangles and history in each result. Synthetic span counts alone cannot qualify an industrial project. Include a representative, permission-cleared real plant before making capacity claims.

**Reliability tests.** Inject worker failure before and after commit, stale index replies, unavailable catalogue, cancelled export, exhausted quota, two tabs, tab termination during checkpoint, missing asset, corrupt chunk and WebGL context loss. Verify the last confirmed save survives. Compare IDs, relationships, units, effective values, quantity totals and preserved source data after reload. Exercise real disk Save As and reopen in a permissive browser environment, since the earlier audit checked generated payloads in memory.

## 8. P0 and P1 implementation

In Smart 2D, open **Fitting → Connect branch**, then point at an authored tee or OLET outlet in plan. Pick the elevation explicitly when faces stack. A unique compatible terminal produces a link preview with the two line identities, size and gap. A vacant outlet accepts a length and optional line number for a straight pipe. **Apply branch connection** publishes one undoable operation. Use **Refresh preview** if the model changes before Apply.

- The spatial worker indexes physical face positions. Pointer messages contain the query point and radius. The current model supplies occupancy, axis, elevation, nominal size and end form when preparing the connection. A long route sends only the resolved faces for branch preparation. [Port reference](../core/engineering/physical-port.js) · [Spatial index](../core/engineering/physical-port-spatial-index.js) · [Network preparation](../core/engineering/prepare-branch-connection.js)
- The plan binds Apply to the captured session and revision. Worker and scoped preparation share the same fit rules. A link adds one relation without changing existing route coordinates. A new branch adds its pipe and relation together. The commit records the exact change and its undo entry. The existing project reader and UXML writer retain the relations on reopen and export. [Plan and receipt](../editor/branch-connection-plans.js) · [History](../editor/route-history-delta.js)
- P1 displayed the checked revision and offered a recheck when routes or connections changed. Its capped scan reported partial coverage at the comparison limit. P0 keeps the known offscreen interference as a negative control for P2. [Clearance fixture](../tests/smart2d-qualification-fixtures.mjs)
- The **Connect branch from the plan view** runtime setting can disable the indexed tool. The Connected network editor remains available for explicit links. Interior pipe splits, corner tees, and resumable full scans remain in the later stages above.

Run `npm run test:smart2d` for worker parity, stale and conflicting plans, read-only previews, one-step undo, saved model replay and the planted overlap. Set `SMART2D_WT01_FILE` and `SMART2D_SKETCH_FILE` to include the two supplied local audit files. Both inputs were read in place.

Run the packed browser check with `node tests/site/smart2d-branches-browser.mjs --site <packed-site>`. Pass the original files via `--wt01` and `--sketch`. Add `--scale 10000,50000,100000 --opens 5 --moves 100 --reviews 3` to run the synthetic scale matrix. Use `--receipts <directory>` for generated files and a JSON receipt. The Pages workflow runs the synthetic acceptance check each time it qualifies a packaged site. [Packed browser test](../tests/site/smart2d-branches-browser.mjs) · [Pages workflow](../.github/workflows/deploy-pages.yml)

The original WT01 replay retains 3 line numbers, 12 spans and 45.2134 m of pipe. The two viewport connections reduce the model from 3 to 1 connected group and from 9 to 5 open ends against the audited implementation. The native project and UXML each carry both links. The sketch still has 7 groups, 16 open ends, 3 overlap findings and 1 unresolved attachment.

### P0 and P1 packed-site qualification

The final build ran on Windows with Chromium 148, a Core i5-9300HF, 15.9 GiB RAM, SwiftShader and a 1440 × 900 viewport. Each synthetic size adds a three-span branch fixture and the two interference witness pipes. Open time is the median of five fresh browser contexts through model publication and two animation frames. Snap p95 uses 100 warm pointer events. Wheel p95 uses 29 frame intervals during zoom. Apply time is one browser click-to-status sample at each size.

| Pipe spans | Open median | Warm snap p95 | Wheel frame p95 | Apply sample | Browser clearance | UXML bytes |
| ---: | ---: | ---: | ---: | ---: | --- | ---: |
| 10,005 | 1.02 s | 33.9 ms | 116.7 ms | 116.2 ms | Complete | 66,180,563 |
| 50,005 | 3.98 s | 37.8 ms | 83.3 ms | 26.6 ms | Partial | 346,011,264 |
| 100,005 | 7.30 s | 33.8 ms | 916.6 ms | 20.6 ms | Partial | 696,290,215 |

At 100,005 spans the first snap took about 1.0 s. The measured branch edit sent 1,156 estimated bytes of spatial requests and 6,940 estimated bytes of preparation requests. It sent zero segment rows to the spatial worker. The browser verified undo, redo, the rendered Solid 3D batch, portable save and reopen, and the exact relation in the emitted UXML. Three completed Node reference scans took 3.25–3.83 s and found the planted pair. The default browser scan reached its comparison cap.

Chromium's combined sampled working sets at 100,005 spans were 465 MiB on the empty editor, 2,220 MiB after editing and 4,173 MiB after export. The sampled increase of about 3.62 GiB exceeded the proposed 2 GiB budget. The 696 MB UXML took 25.2 s to generate in this run. Wheel navigation missed its frame target under software rendering. These results qualify the branch workflow on the synthetic fixture. Hardware WebGL and representative industrial capacity remain unqualified.

Packed-browser acceptance also exercised IndexedDB recovery and injected storage denial with the file picker disabled. Chromium canceled download-to-disk delivery in this environment. The harness compared the generated Blob bytes, wrote a portable copy, and reopened that copy through the app's file input.

## 9. P2 navigation and clearance review

Dense views use spatially batched pipe centerlines. The renderer restores full detail for a close working area and refreshes only changed overview tiles. It keeps selection visible and continues resolving picks against the detailed pages. Overview geometry has a separate cache limit and the **Centerline overview during large-model navigation** runtime switch. [Navigation presentation](../js/renderer/pipe-navigation-presentation.js)

**Diagnostics** starts an envelope scan for the current engineering revision. **Pause scan** stops at the next worker slice. **Close** also pauses. Reopening the panel retains its position and **Resume scan** continues it. **Cancel scan** discards the cursor. Geometry and link changes mark the report stale and **Recheck current model** starts review of the new revision. **Zoom to pair** selects and fits both pipes in a listed finding. A page reload restores project data through the existing recovery workflow and starts a fresh clearance review. [Review controls](../js/ui/engineering-diagnostics-panel.js)

The scan enumerates overlapping XYZ bounding partitions across the whole model. Each unordered pipe pair has one owner. The worker keeps completed partition results under a cache budget and reuses results when both partitions and cross-route contact rules are unchanged. A revised route supplies new bounds to the next pass. Global connectivity is assembled from cached route fragments, so deleting a bridge can split a group. Coverage and excluded dimensions are reported separately from display pagination. The scan uses the existing physical envelope and authored OLET rules. Full solid contact remains a separate check. [Clearance traversal](../core/engineering/pipe-clearance-review.js) · [Connectivity](../core/engineering/diagnostic-topology.js) · [Worker protocol](../runtime/engineering/diagnostics-worker.js)

### 100,005-span packed-browser result

The same synthetic project and 1440 × 900 viewport ran against P1 and P2 on Windows, Chromium 148 and SwiftShader. The receipt records 30 wheel events per series. Fit-all submits about **96% fewer lines** and **98% fewer draw calls**. The P2 overview held 5,035,440 bytes in 16 spatial tiles. The independent close-view series kept detailed picking and showed some long frames under software rendering.

| Fit-all measure | P1 | P2 |
| --- | ---: | ---: |
| Submitted lines | 2,538,590 | 100,170 |
| Draw calls | 1,501 | 27 |
| Browser frame p95 in paired run | 2,749.9 ms | 16.8 ms |
| Frame publication CPU p95 | 92.0 ms | 10.6 ms |

The browser paused after covering 253 spans, closed and reopened at that position, then reviewed the rest in 6.13 s after Resume. Fit-all wheel p95 during the resumed scan was 16.7 ms. The review found the offscreen witness exactly once, with 1,000 mm axial and 60 mm radial envelope overlap in the analytic fixture. Moving one pipe removed the finding. The independent worker test reused 3,152 partition results after that move. Removing a bridge changed the browser report from 55 to 56 connected groups. Reload and IndexedDB recovery preserved both edits.

The earlier capped reference still stops at two million comparisons on the witness fixture. The resumed browser review covered every partition and the worker test matched pair results against independent two-pipe reference cases. Hardware WebGL, constrained-device capacity and the large UXML export memory budget remain separate qualification work.

Run `npm run test:smart2d` for the Node evidence and `npm run test:smart2d:p2:site` after packaging the site. The browser test accepts `--baseline-site <packed-p1-build>` for paired frame measurements and `--receipts <directory>` to save the result. The Pages gate uses the 10k browser smoke plus the 100k Node fixture. [P2 browser test](../tests/site/smart2d-p2-browser.mjs) · [P2 Node tests](../tests/smart2d-p2.test.mjs)

## 10. P3 production piping and reviewed issues

### Prepared fitting and batch edits

Open **Fitting → Connect branch → Insert automatic tee**, or choose **Automatic tee and branch** in the Tee placement tool. For an interior insertion, pick the span and set its station, branch DN, schedule, direction and pipe length from the new weld face. For a corner, pick the two opposed ends and the perpendicular branch end. The first run pick owns the tee. Explicit links retain the other lines. Plan picks that overlap in screen space require the line and elevation from the candidate list. A vertical interior pick requires a typed station.

The tee command uses the existing route splitter, station remapping and prepared revision guard. It checks three physical weld ends, pinned source lengths and nearby known pipe envelopes. The preview lists takeouts, matching faces, retained line IDs and affected attachments. A short run, occupied corner, unresolved weld dimensions, or attachment in the takeout blocks the whole edit. Apply records the tee and its source span, trimmed pipes, rehosted attachments and branch links in one undo step. [Production tee transaction](../core/engineering/production-tee.js)

**Change** resolves picked parts, line, class and the connected run up to a reducer through the same planner. Mixed run starts keep their own section for traversal. The preview counts changes, unchanged parts and affected routes and lists unresolved choices. A blocked geometry or sourced class conflict leaves the batch untouched. Supports following their host remain visible in the scope count. A tee branch flip rotates the checked connected branch through 180° and remaps the run roles. A concentric reducer can exchange roles where the mating weld sizes already fit, or exchange two known pipe sections on free legs with matching material evidence. Eccentric reducers and constrained continuations require a connected Change or reroute review. [Change planner](../core/engineering/part-change-plan.js) · [Fitting flip](../core/engineering/fitting-flip.js)

### Piping class and dimensional evidence

Use **Inspector → Advanced engineering properties → Project piping specifications** to save and assign a versioned class, then validate the assigned line. Class exchange JSON carries the defaults, exact catalogue selection rules and optional qualification. The CS150, CS300 and CS600 starters carry unqualified class names and line rating defaults. Projects supply the approval document and edition for permitted sections and service. Nominal size preferences still control stepping through the available catalogue, independently of the approved class lists.

Qualification schema version 1 uses `source.document` and `source.edition`. Each `sections` entry supplies `id`, `reference`, `component`, `size`, a `branchSize` for tees and reducers, and one or more allowed lists from `schedules`, `branchSchedules`, `materials` and `endForms`. Listed families use an exact allowed section list. A `service` entry supplies `id`, `reference`, `case: "OPERATING"`, `pressureBasis`, `minTemperatureC`, `maxTemperatureC`, `maxPressureKPa` and an optional material list. A matching material-specific band takes precedence over a general band. End and operating results show the relevant rule locator. Missing inputs, a mismatched pressure basis, conflicting limits, temperatures beyond the sourced bands, unpaired T2/T3 cases and hydrotest cases without a separate qualified basis remain unknown. The browser fixture uses synthetic qualification values. [Class rules and results](../core/engineering/piping-class-validation.js)

**Check → Review export → Reconcile missing pipe OD** groups affected spans by nominal section and known wall. It displays candidate count, exact source ID and dimensional effects. Deliberate selections enter the same geometry and weld compatibility review as other batch changes. The command keeps unmatched dimensions unknown and retains the source evidence for each accepted assignment. [OD reconciliation](../core/engineering/pipe-od-reconciliation.js)

### Material takeoff and local issue evidence

**MTO → Download occurrence MTO CSV** streams route, span, attachment, source row and revision identifiers through the inventory worker. It includes class sources and rule locators, host and split lineage, physical section and dry mass basis, and missing quantity evidence. Grouped results retain known-item counts for individual quantities. Support host geometry and support hardware remain separate, as do bolting and installation quantities. [Occurrence rows](../core/engineering/inventory-occurrences.js)

**Check → Review export** offers a draft report and a reviewed issue for engineering project files, UXML, PCF or DXF. A reviewed issue uses a completed Diagnostics pipe clearance scan of the same revision and requires a disposition for each listed exception group. The receipt contains check IDs, findings with modeled occurrence IDs, coverage and sampling limits, pinned class rules, quantity subtotals and format losses. It binds the actual engineering export and its occurrence MTO using names, byte counts and SHA-256 of their ordered 4 MiB SHA-256 block digests. Native Save and regular exports remain available during a draft. UXML, PCF and DXF report format-specific omissions. The analytic clearance screen covers modeled pipe envelopes. Solid fitting, insulation, equipment and support clearance require separate checks. [Issue receipt contract](../core/engineering/export-issue.js)

### Verification

The packed build ran under the `/cad-editor/` subpath in Chromium 148 with external requests blocked. The two source projects kept their original SHA-256 hashes. The replay staged the generated download Blobs byte-for-byte because Chromium canceled download-to-disk in this environment. It independently checked the issue digests and reopened the emitted native project files.

| Project | Source pipe spans | Reviewed pipe spans | Pipe overlaps | Occurrence MTO rows |
| --- | ---: | ---: | ---: | ---: |
| WT01 | 12 | 14 | 0 | 41 |
| Sketch | 35 | 37 | 3 | 100 |
| Plant witness | 100,005 | 100,007 | 1 | 139,209 |

WT01 retained its two existing branch links through the tee insertion and flip. The grouped OD review explicitly assigned three source rows to all eight missing spans. The sketch fixture blocked a colliding tee direction and a colliding flip, retained its unresolved short leg, and issued the branch in the clear direction. Both audited models emitted UXML with the expected authored relation IDs. WT01 also emitted reviewed PCF and DXF and a draft receipt before scanning clearance.

The 100k replay applied a tee, preserved both parts when a two-part Change was blocked, and committed an allowed batch in one revision. Clearance paused after 1,067 spans, restored that count after the panel reopened, and covered all 100,007 spans in about 2.49 s after Resume. It reported `witness-200/s` against `witness-240/s` once. The issue included a 9,008,318-byte native project and an 85,003,748-byte MTO CSV. The tee preview took about 1.26 s in this run, including its on-demand envelope check. The main-thread obstacle index is built on demand per model snapshot. Large UXML serialization and performance on lower-memory devices still need separate qualification.

Run `npm run test:smart2d` and `npm run test:smart2d:p3:site` after building the packed site in `reports/site`. The browser test accepts `--wt01`, `--sketch`, `--site` and `--receipts` paths. Use `--interchange` for the additional WT01 outputs. The Pages workflow runs the packed test at 10k spans. The production build uses the same client-side workers, local file downloads and project storage as earlier stages. [Packed browser journey](../tests/site/smart2d-p3-browser.mjs) · [P3 transaction tests](../tests/smart2d-p3.test.mjs)

## 11. P4 vessel assemblies and associative drafting

### Model and edit contracts

- **Vessel-local geometry.** A shell keeps its two tangent-plane endpoints, explicit OD and wall. It can carry an open end, flat plate or an ellipsoidal head with an authored depth and wall. The shell pins a clocking axis when first used by an assembly. The shell, head meridians and neck bore share a geometric model. The same tessellation serves Solid 3D, Draft 2D and mesh-enabled DXF. A supplied shell wall is required before closing a head. [Profiles and datums](../core/engineering/vessel-profile.js) · [Wall geometry](../geometry/vessel-wall-buffers.js)
- **Mounted equipment.** A centered axial nozzle references the vessel ID and the start or end head crown. A saddle owns a separate support ID and references the vessel tangent station, clocking, plate dimensions, wrap and source drawing or record. A head edit previews the connected pipe end and any re-stationed pipe attachments. The transaction rejects an offset, reversed, consumed or locked pipe and an overlapping saddle station. Explicit release is available when the pipe needs a separate reroute. Independent nozzles from the source model keep their existing geometry and records. [Mount and pipe edits](../core/engineering/vessel-mounts.js)
- **Driven dimensions.** Native guide records store route-node, fitting-port-role, equipment-datum or project-origin references. They carry the projection plane, units, text height and manual line and label offsets. A reducer replacement resolves the same fitting roles with their new coordinates. A split resolves the same retained route endpoint. Missing references show an amber unresolved dimension and can be relinked through the guide's existing ID. The view reuses owner-based guide projections and prioritizes selected or hovered text and unresolved dimensions in screen-space collision tests. Zoom and manual offsets expose overlapping labels. [Reference resolution](../core/engineering/associative-dimension.js) · [Label publication](../js/renderer/engineering-label-publication.js)
- **Deliverables.** Native projects retain live references and undo history. UXML carries the modeled shape and documentary reference IDs. DXF carries measured line and text geometry plus vessel and saddle meshes when the corresponding mesh options are enabled. Centerline DXF, PCF and LAFEA disclose omitted P4 geometry. The saddle schedule carries station and hardware source. Mass requires explicit density. Full vessel tonnage, structural design and pressure qualification remain independent engineering inputs. [P4 export review](../core/engineering/export-preflight-review.js) · [Export capabilities](../core/engineering/export-issue.js)

Use **Equipment → Equipment 3D modeller → Edit equipment** to add heads, axial nozzles and saddles. Open **Linear Dimension** or **Aligned Dimension** in Smart 2D, select the two references and preview before applying. Existing static dimension entry remains available in the same tool. Runtime settings can restore basic authoring while keeping saved vessel profiles and dimensions readable.

### Acceptance evidence

| Packed Chromium replay | P4 verification | Clearance coverage after edits |
| --- | --- | ---: |
| WT01 audit input | Added a witness vessel with flat and ellipsoidal heads. Verified both dimensions, mounted equipment, span split, save and reopen. | 14 spans, 0 overlaps |
| Sketch audit input | Added an end head, axial nozzle and saddle to V-101. Verified both dimensions and preserved the original nozzle geometry, the short-leg finding and the overlapping spans. | 37 spans, 3 overlaps |
| 100k clearance fixture | Ran the same authoring and native save and reopen workflow. Verified and located the planted `witness-200` / `witness-240` overlap after the edits. | 100,007 spans, 1 overlap |
| Controlled reducer witness | Changed face-to-face length from 200 to 250 mm. Undo and redo reproduced both values with the same fitting-port roles. Verified that a selected dimension label took priority and both labels displayed after changing the drawing offset. | Separate drafting check |

The vessel replays moved the end head from 250 to 350 mm of depth and updated the nozzle-to-terminal dimension from 1,600 to 1,500 mm. Each replay rejected a head move that would consume the adjoining pipe. The audit sources were checked byte-for-byte before and after. The saved V-101 wall had a closed, consistently oriented mesh with both existing radial openings and the new head bore.

The local P4 replays used the `/cad-editor/` subpath with external requests blocked. That packed editor used 17 initial files and 1,354,713 compressed bytes. Scale acceptance used the native project plus pre-export review. The two audit replays also inspected UXML and mesh-enabled DXF payloads. The local harness captured emitted download bytes when Chromium canceled its disk write. The later live audit replays wrote and reopened the native files and inspected both interchange formats. [Live results](#13-deployed-release-and-live-qualification)

Run `npm run test:smart2d` for the authority, geometry and exchange checks. Build the packed site, then run `npm run test:smart2d:p4:site` or `node tests/site/smart2d-p4-browser.mjs --site <packed-site> --count=100000`. Add `--wt01`, `--sketch` and `--receipts` with their paths for the audit replays and receipt. Pages CI runs the synthetic path at 10k. P4 uses the existing browser workers and native package, with no backend or additional runtime dependency. [Packed browser journey](../tests/site/smart2d-p4-browser.mjs) · [P4 transaction and geometry tests](../tests/smart2d-p4.test.mjs) · [Audit findings](SMART_2D_DRAFTING_AUDIT.md)

## 12. P5 indexed projects beyond the working set

### File, editing and recovery contracts

- **Indexed native project.** The binary `.solidplan` starts with a format signature and ends with a versioned directory and its checksum. The directory holds route IDs, names, bounds, table layouts and offsets. Nodes, spans and fittings have individual record tables. Each table is split into independently checked pages of at most 128 KiB, with gzip used where smaller. Identical payloads share physical storage. Open reads the directory and native format records. The preview loads the selected route's authored records through local file slices. Project fields, catalogue evidence, equipment, guides, connections and opaque source data remain in their native fields. [Package framing](../formats/engineering/indexed-project-package.js) · [Native record layout](../formats/engineering/indexed-project-layout.js)
- **Page-backed edits.** The indexed workspace builds its relationship index from checked connection and component records. It gathers the affected routes and fixed dependencies before running the existing line and network transactions. The first authoring profile covers connected-network translation, route-node movement and one or more lines' property changes. Preview reports the pinned revision, scope and changed pages. Apply publishes only changed page versions under one revision. An operation whose required scope exceeds the configured page working set returns a capacity result. The overview remains available. [Scoped edits](../runtime/engineering/indexed-project-edit.js) · [Relationship and page reader](../runtime/engineering/indexed-project-view.js)
- **Recoverable transactions.** Indexed data uses the existing browser recovery database with separate stores for the source file, page versions and current revision. One IndexedDB transaction writes the changed pages and advances the recoverable pointer. Undo and redo select immutable versions through the same revision check. The UI displays live, recoverable and explicitly saved revisions separately. A conflicting tab must reload or restore a recovery copy before applying new work. A storage-denied browser can browse the source and make a verified copy within its staging limits. [Recovery storage](../runtime/engineering/indexed-project-recovery.js)
- **Staged native save.** The writer assembles a pinned revision in browser-local storage, reopens its directory and checks every page before opening a selected destination. The filesystem writer commits on close. Browsers without direct file access can download the verified stage. If disk staging is unavailable, the fallback download holds only a bounded output. Saved indexed files retain the indexed undo and redo records. [Staging and delivery](../runtime/engineering/indexed-output-stage.js)
- **Streamed exports.** Portable model JSON rebuilds the full native model incrementally from page records, including fields outside the active route. Indexed undo and redo stay with the indexed package. The occurrence CSV uses the shared inventory projection and writes bounded batches. If one route or required equipment family exceeds the working set, CSV export reports the capacity limit. Model JSON and indexed Save can still stream such records as slices. The indexed workspace exposes these formats and keeps the existing resident interchange tools available for projects opened in the resident editor. [Streaming writers](../formats/engineering/indexed-project-exports.js)

Use **File → Indexed projects** to open an indexed copy, index the current resident model, or resume local recovery. The normal project Open action also recognizes the indexed signature. The indexed workspace provides a route directory, a plan preview and revision-pinned edit controls. The working set bounds estimated page and scope work. The directory and relationship indexes are accounted for separately. Browser process memory includes the editor shell, renderer, workers and storage plumbing. Creating the first indexed copy from a resident model uses that model's existing in-memory representation. Oversized legacy JSON still requires a separate streaming importer.

### Qualification

The Node tests compare page-backed motion and line changes with the resident authority on the same inputs. They verify the full JSON and CSV, check both original audit models on indexed conversion, reject a corrupted page and over-budget edit, and verify that an interrupted recovery write and a stale writer preserve the prior revision. The packed Chromium journey indexes a resident control, edits a connected pair across pages, interrupts a second staged save, resumes the acknowledged edit and exercises undo, redo and native reopen. It compares the existing file before and after the interrupted save and verifies that both streamed exports include the whole model.

| Packed Chromium 148 replay under `/cad-editor/` | Observed result |
| --- | --- |
| Indexed source and working set | 150,000 pipe spans across 300 routes. The input was 13,983,926 bytes on disk and 36,494,833 decoded bytes. The configured page working set stayed at 4 MiB across reopen. |
| Cross-page edit and history | The estimated edit peak was 2.08 MiB. The network move updated both linked routes. Undo and redo reproduced the original and translated endpoint positions. A subsequent two-line material edit retained its local occurrence override. |
| Interrupted save and recovery | Reload interrupted a staged save before destination publication. The previous file kept its exact SHA-256 digest. Recovery reopened revision 1, and the verified indexed file reopened at revision 4 with its undo records. |
| Streamed outputs | The indexed save was 13,991,126 bytes. The 36,508,418-byte model JSON contained all spans and native model fields. The 98,575,845-byte MTO CSV contained 150,001 occurrences. |
| Browser process sampling | Combined Chromium working-set samples were 444.3 MiB before open and reached 845.9 MiB during streamed MTO. The process samples include browser and renderer memory. |

The local P5 pack used 22 initial files and 1,359,036 compressed bytes. The subsequent Pages run validated the full artifact with the DWG codec and source bundle. [Live release record](#13-deployed-release-and-live-qualification)

Pass `SMART2D_WT01_FILE` and `SMART2D_SKETCH_FILE` to `npm run test:smart2d` for the two audit inputs. Build the static site, then run `npm run test:smart2d:p5:site` or `node tests/site/smart2d-p5-browser.mjs --site <packed-site> --count=150000 --sample-memory`. The Pages workflow runs the 20k browser gate. All project files and recovery pages stay in browser-local storage or the user's selected file. [Packed browser qualification](../tests/site/smart2d-p5-browser.mjs) · [Authority and format checks](../tests/smart2d-p5.test.mjs) · [Audit findings](SMART_2D_DRAFTING_AUDIT.md)

## 13. Deployed release and live qualification

On 26 December 2026 UTC, Pages deployed `7b732487ae0b4aeba3d28e38a74846a86fd4ce02` from `main`. It includes P0–P5 and the CI catalogue fixes. The build passed the full packaged-site validator, the AC1024 DWG browser check, the Smart 2D workflow suite and the general packed-browser regressions. The publish job succeeded. [Deployment run](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51912207949) · [Deployed commit](https://github.com/reallakshman19/2.5D_Editor/commit/7b732487ae0b4aeba3d28e38a74846a86fd4ce02) · [Live editor](https://reallakshman19.github.io/2.5D_Editor/)

The download of artifact `17897874839` matched the published ZIP SHA-256 `d79de2ca7b78dc1c959c71854117be15257f78412e640f9536667880147001e3`. The extracted site passed the full verifier with 22 startup files and about 1,323 KiB compressed at startup. All 89 served files matched the artifact, totalling 55,382,453 bytes. The eight DWG files included the codec JavaScript, WASM, source archive and licenses. [Artifact workflow](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51912207949) · [Artifact verifier](../tools/verify-pages-site.mjs)

| Live Chromium 148.0.7778.96 replay under `/2.5D_Editor/` | Verified outcome |
| --- | --- |
| DWG | The pinned AC1024 line drawing opened as editable geometry. The line endpoints matched the reference coordinates. |
| WT01 | The 12-span source replay reached 14 spans after the witness edit and split, with zero reported pipe overlaps. The mounted equipment, linear and elevation dimensions, and native reopen passed. UXML and mesh-enabled DXF were inspected. |
| Sketch | The 35-span source replay reached 37 spans and kept all three existing overlaps and the short-leg finding. The original nozzles stayed intact. The vessel edits and dimensions survived native reopen. UXML and mesh-enabled DXF were inspected. |
| 150k indexed fixture | The input was 13,983,926 bytes on disk and 36,494,833 bytes decoded. The configured page working set was 4 MiB, with estimated edit work peaking at 2.08 MiB. Interrupting a staged save preserved the prior destination byte-for-byte. Recovery resumed revision 1. Undo and redo produced revisions 2 and 3, and the saved revision 4 reopened. |
| 150k outputs | The 13,991,126-byte indexed file, 36,508,418-byte model JSON and 98,575,845-byte occurrence CSV matched the emitted hashes after download. The JSON contained all 150,000 spans. The CSV contained 150,001 occurrences. |
| 150k browser memory | The highest combined Chromium process working-set sample was 853.6 MiB during the MTO export. This includes browser and renderer memory beyond the indexed page working set. |

Both live audit replays updated the nozzle-to-terminal dimension from 1,600 to 1,500 mm and rejected a head move that would consume the adjoining pipe. Both audit input hashes were unchanged. The local qualification passed 35 Smart 2D tests with both audit inputs, including the earlier branch and catalogue cases. The [audit disposition](SMART_2D_DRAFTING_AUDIT.md#gap-findings-and-disposition) records which original requirements are closed.

To replay the live checks, pass the deployed base URL to `--deployed-url` in the P4 and P5 browser scripts. P4 accepts `--audits-only`, `--wt01`, `--sketch` and `--receipts`. P5 accepts `--count=150000`, `--working-mib=4`, `--sample-memory` and `--receipts`. For DWG, set `DWG_PAGES_URL` and point `DWG_PAGES_FIXTURE` to the pinned input, then run `npx playwright test --config tests/dwg/pages.config.js`. The live receipt files and audit models remain local. [P4 replay](../tests/site/smart2d-p4-browser.mjs) · [P5 replay](../tests/site/smart2d-p5-browser.mjs) · [DWG replay](../tests/dwg/pages-open.test.js)

## 14. Remaining work

| Workstream | Open work and closure evidence |
| --- | --- |
| Original audit geometry and data | Assign the shared Sketch run to its intended line before repairing the free tees, three overlaps and 400 mm leg against a 457 mm tangent. Replay clearance after designer-approved edits. WT01's eight missing ODs still need an explicit project decision using the demonstrated exact-row reconciliation. |
| Class and hardware data | Supply approved class sections, operating limits and source editions for project classes. Add sourced structural support selections, support and bolt quantity or mass evidence, and any missing catalogue schedules with exact source rows. Carry decisions into the occurrence MTO and reviewed issue. |
| Equipment and full clearance | Keep centered heads and authored saddles as the qualified profile. Add off-axis penetration design and structural or pressure assessment where required. Qualify whole-plant solid clearance for fittings, insulation, vessels and supports beyond the pipe-envelope review. |
| Indexed editing and delivery | Extend the page-backed authoring scope beyond translation, node moves, line properties and eligible tees. Qualify streaming legacy JSON import, page-spanning operations on very long connected scopes, and further interchange writers. Preserve explicit capacity results for operations whose dependencies exceed the configured working set. [Local indexed tee qualification](#17-page-backed-tee-authoring) |
| Capacity, reliability and productivity | Measure hardware WebGL and constrained-device profiles on permission-cleared industrial models. Qualify 250k spans, dense racks, long lines, heavy equipment and large exports separately. Extend failure-injection coverage for worker loss, storage limits and rendering context loss. Measure the proposed 50% click reduction with equivalent workflows before making a productivity claim. |

## 15. Ordinary pipe snap qualification

Pages published `e4a0fae2d24df07b1a7b51a64705bef4994e6388` on 26 December 2026 at 08:28 UTC. It includes the ordinary snap implementation from `b673ed2e587896ff2069764a2bb07e631463f4fb` and the fix that preserves the chosen elevation during catalogue refresh. The build and publish jobs succeeded, including the full packaged-site, DWG and Smart 2D workflow checks. [Deployed commit](https://github.com/reallakshman19/2.5D_Editor/commit/e4a0fae2d24df07b1a7b51a64705bef4994e6388) · [Pages run](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51921220762) · [Live editor](https://reallakshman19.github.io/2.5D_Editor/)

Artifact `17902036897` matched its published ZIP SHA-256 `76c55eab65e5438ef1d2a5cf979dad36fde06f8ede9b26940d157a930cb732fc`. The extracted site passed the full verifier with 22 startup files and about 1,323 KiB compressed. All 89 served files matched the artifact byte-for-byte, for 55,409,809 bytes, including the eight DWG files. The deployed editor opened the pinned AC1024 drawing as editable geometry and reproduced its reference endpoints. The served entry page and service worker still matched after the replays. [Pages verifier](../tools/verify-pages-site.mjs) · [DWG replay](../tests/dwg/pages-open.test.js)

In Model plan view, **Pipe** and **Pipe run** query the existing worker index for authored outlets and pipe terminals. A compatible existing pipe at an outlet can be linked in place. When drawing a pipe to or from a face, **Apply pipe connection** publishes the geometry and the connection record in one revision and one undo step. The preparation checks three-dimensional position, axis, nominal size, known end forms and occupancy. It prompts for stacked face choices and leaves **Geometry only** available. A new span with missing OD is disclosed in the review and excluded from clearance coverage. [Pipe snap preparation](../core/engineering/pipe-snap-connection.js) · [Browser qualification](../tests/site/smart2d-pipe-snap-journeys.mjs)

| Deployed Chromium 148.0.7778.96 replay under `/2.5D_Editor/` | Verified outcome |
| --- | --- |
| Stacked outlet fixture | Held the flange catalogue response until after selecting the intended elevation and verified the chosen face survived the toolbar refresh. Applied the new pipe and link in one revision. Undo and redo worked, a repeat snap to the occupied outlet was blocked, and geometry-only drawing added no link. |
| WT01 | Linked both original branch terminals and retained all 12 spans and three line numbers. Connected groups went from three to one and physical open ends from nine to five, with zero reported pipe overlaps. The native copy reopened and UXML carried both links. A separate browser recovery replay restored a newly snapped link with all 12 spans. |
| Sketch | Added one connected witness span to the 35-span source. The saved copy had 36 spans, three reported overlaps and one unresolved attachment. The original short-leg finding remained visible. The new span had unspecified OD. The native copy reopened and UXML carried the link. |
| 150k loaded model | Added one span and one connection in the ordinary editor. One undo removed both and redo restored both. The native download reopened with 150,001 spans and two links, including the fixture's existing link. |
| 150k indexed model | The Indexed projects replay opened the original 150,000-span fixture with a 4 MiB configured page working set. An interrupted staged save preserved the prior destination byte-for-byte. Recovery resumed revision 1, undo and redo advanced to revisions 2 and 3, and saved revision 4 reopened. |
| 150k indexed exports | The native, model JSON and occurrence MTO downloads matched their emitted hashes. The model JSON contained all 150,000 spans and the MTO contained 150,001 occurrences. |

Both audit source hashes matched before and after verification. The ordinary snap replays checked the emitted native and UXML bytes. The separate P4 replays reopened both copies after equipment, dimension and split edits, with 14 spans in WT01 and 37 in Sketch. Their UXML and mesh-enabled DXF exports were also checked. [Finding 4 closure](SMART_2D_DRAFTING_AUDIT.md#finding-4-closure) · [Drafting replay](../tests/site/smart2d-p4-browser.mjs) · [Indexed recovery replay](../tests/site/smart2d-p5-browser.mjs)

Run `node tests/site/smart2d-branches-browser.mjs --site <packed-site> --ordinary-only --wt01 <input> --sketch <input> --ordinary-spans 150000 --receipts <folder>` for the ordinary drafting replays. Use the P5 browser replay with `--count=150000 --working-mib=4` for the indexed recovery and export check. Both scripts accept `--deployed-url <Pages base URL>` for the same replays against a deployed build.

## 16. Bare-span snap-to-tee handoff

Pages published `73efa170da04620cecac6d67e7fed5c318fc1480` on 26 December 2026 UTC. The build passed the full packaged-site validator, the AC1024 DWG check, the Smart 2D suite and the packed-browser and offline update checks. The workflow completed successfully at 10:03:54 UTC. [Deployed commit](https://github.com/reallakshman19/2.5D_Editor/commit/73efa170da04620cecac6d67e7fed5c318fc1480) · [Pages run](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51931290056) · [Live editor](https://reallakshman19.github.io/2.5D_Editor/)

Artifact `17905916600` matched its published ZIP SHA-256 `2b67ca2ee2bbff5a1437f596c77da3773b98158bf30aad1e118efef75720ac65`. The extracted site passed the full verifier with 22 startup files and about 1,324 KiB compressed. All 89 served files matched the artifact byte-for-byte, totalling 55,412,598 bytes, including all eight DWG files. The deployed app opened the pinned AC1024 drawing as editable geometry with the reference line endpoints. The served entry page and service worker still matched after the replays. [Pages verifier](../tools/verify-pages-site.mjs) · [DWG replay](../tests/dwg/pages-open.test.js)

In the loaded editor's Model plan view, ordinary **Pipe** and **Pipe run** snaps check authored physical faces first and then use the existing spatial worker to look up bare spans. **Run owner and elevation** starts unselected, including when the worker returns a single run. **Open tee for selected run** carries the run identity and station into **Insert automatic tee**. **Place point only** continues coordinate drafting. An explicit station is required when choosing an end-on run in plan.

The existing tee preview checks the source fitting, takeouts, retained attachments and nearby pipe envelopes. It publishes the run split, tee, branch and link in the same undoable revision. [Bare-span discovery](../hud/bare-span-snap.js) · [Prepared tee operation](../core/engineering/production-tee.js)

| Live Chromium 148.0.7778.96 replay under `/2.5D_Editor/` | Verified outcome |
| --- | --- |
| WT01 | Reconciled eight missing ODs from exact catalogue rows in a working copy and applied the two original branch links. **Pipe** required a run owner and carried the snapped station into the tee form. The reviewed issue had zero overlaps. Browser recovery and native reopen retained 14 spans and three links. |
| Sketch | **Pipe run** handed off the selected source span and station. The preview blocked the obstructed branch direction and accepted the clear direction. Browser recovery and native reopen retained 37 spans and one new link. The review kept all three existing overlaps and the short leg. |
| 150k resident handoff fixture | Stacked two test runs in plan at different elevations and extended their test spans to make room for the tee takeouts. **Place point only** added a draft point. Explicitly selecting the intended run carried its 1,500 mm station into the tee form. Undo and redo covered the full edit. Browser recovery and native reopen retained 150,002 spans and both the original and new links. |
| 150k indexed recovery fixture | Opened the original indexed fixture with a 4 MiB configured page working set. Interrupting a staged save preserved the previous destination byte-for-byte. Recovery resumed revision 1, undo and redo advanced to revisions 2 and 3, and the saved revision 4 reopened. The native, model JSON and occurrence MTO downloads matched their emitted hashes. The JSON contained all 150,000 spans and the MTO contained 150,001 occurrences. |

Both audit source hashes matched before and after verification. The audit replays inspected connection records in the reviewed UXML. The browser replays blocked requests outside the deployed editor. The finding 4 disposition records the qualified authoring scope and the original Sketch repairs that still need a project decision. [Finding 4 closure](SMART_2D_DRAFTING_AUDIT.md#finding-4-closure) · [Remaining work](#14-remaining-work)

Run `node tests/site/smart2d-p3-browser.mjs --deployed-url <Pages base URL> --bare-span --recover-tee --wt01 <input> --sketch <input> --count=150000 --receipts <folder>` for the deployed handoff and resident recovery replays. Use `node tests/site/smart2d-p5-browser.mjs --deployed-url <Pages base URL> --count=150000 --working-mib=4 --receipts <folder>` for indexed recovery and export verification. For a packed site, use `--site <packed-site>` in place of `--deployed-url`. [Handoff replay](../tests/site/smart2d-p3-browser.mjs) · [Indexed recovery replay](../tests/site/smart2d-p5-browser.mjs)

## 17. Page-backed tee authoring

In **Indexed projects**, select a route and open **Insert automatic tee**. Pick a location in the indexed plan or enter the span ID for the selected route. Confirm the intended run and elevation even when the pick yields one candidate. The three-end placement also requires explicit picks for the opposing run and branch. Both workspaces use the same catalogue selection, takeout, attachment, weld fit and tee preview logic. [Shared preview](../js/edit/production-tee-preview.js) · [Indexed tee preparation](../runtime/engineering/indexed-project-tee.js)

The indexed worker screens the preview against straight pipe envelopes one route at a time. It stages replacement blocks for changed rows, reuses unchanged blocks, and appends the new link records. The recovery transaction publishes the changed pages and their directory entries at the same revision. The indexed native save carries the page and directory history needed to undo and redo the edit after reopening. The configured working set limits page work. A route or edit scope that exceeds it needs a larger budget or a smaller scope. [Page staging](../runtime/engineering/indexed-project-topology.js) · [Indexed history and recovery](../runtime/engineering/indexed-project-session.js)

The local Pages build passed the static verifier with 22 startup files, about 1,324 KiB compressed, and 55,424,797 bytes including the verified DWG bundle. Chromium 148 opened the AC1024 fixture as editable geometry and ran the indexed replay under `/cad-editor/`.

| Local qualification | Verified outcome |
| --- | --- |
| Selection, fit and clearance | The 150,000-span fixture offered two stacked runs. The replay selected `feed-A / span-100` at 1,500 mm. The preview blocked the obstructed direction and accepted the clear direction with three matching weld ends. |
| Cross-page apply | One revision changed 17 logical pages. Two hosted supports kept their physical stations while their anchors moved to the split legs across three replaced attachment pages. One untouched span block kept its page and checksum. The resulting project had 150,002 spans and 301 routes. |
| Recovery and reopen | The source totalled 36,585,043 decoded bytes. Under the configured 4 MiB page budget, estimated page work peaked at 2.09 MiB during the edit. An interrupted staged save preserved the prior file's SHA-256. Recovery resumed revision 1, then undo and redo advanced to revisions 2 and 3. The saved revision 3 reopened and its undo and redo also passed. |
| Exports and regressions | The native file, model JSON and occurrence CSV matched their captured hashes. The CSV contained 150,026 occurrences with the tee catalogue record. All 38 Smart 2D Node checks passed, including the indexed three-end corner transaction. Earlier packed replays on the candidate passed the loaded WT01, Sketch and 10k handoffs and the existing 20k indexed workflow. |

Run `node tests/site/smart2d-p5-browser.mjs --site <packed-site> --tee --count=150000 --working-mib=4 --receipts <folder>` to verify the indexed handoff, cross-page edit, interrupted save and recovery under the static site subpath. [Indexed browser replay](../tests/site/smart2d-p5-browser.mjs)

## Appendix · Reproduce the planted interference

Run this read-only PowerShell block from the repository root. The larger comparison allowance is only for obtaining the reference result on this fixture. Both runs use the same published diagnostic code. The known pair is independently specified by geometry.

```powershell
@'
import {mixedFullApplicationModel} from './tests/engineering-ir19-mixed-model.mjs';
import {EngineeringDiagnostics} from './core/engineering/network-diagnostics.js';
import os from 'node:os';
console.log(process.version,os.platform(),os.cpus()[0]?.model);
for (const count of [50000,100000]) {
  const {model:{routes,connections}} = mixedFullApplicationModel(count);
  for (const y of [200,240]) routes.push({
    id:'witness'+y, spec:{size:'100',odMm:100,wallThicknessMm:5},
    nodes:[{id:'a',x:1100000,y,z:0},{id:'b',x:1101000,y,z:0}],
    segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}], engineering:[]
  });
  const d = new EngineeringDiagnostics();
  for (const route of routes) d.updateRoute(route);
  d.updateConnections(connections);
  for (const maxComparisons of [2000000,30000000]) {
    const start = performance.now();
    const result = await d.result({maxComparisons});
    console.log({count,diagnosticsMs:performance.now()-start,
      comparisons:result.comparisons, partial:result.partial, groups:result.networkCount, overlaps:result.counts.PIPE_OVERLAP??0});
  }
}
'@ | node --input-type=module
```
