# Smart 2D drafting gap analysis

**P0–P5 release disposition · 26 December 2026 UTC.** The original audit used `580c7c6c`, and the upgrade started from `8ddb7686`. The audited release is `7b732487ae0b4aeba3d28e38a74846a86fd4ce02`. Both original models were read in place and kept their original checksums. [Deployed app](https://reallakshman19.github.io/2.5D_Editor/) · [Deployed commit](https://github.com/reallakshman19/2.5D_Editor/commit/7b732487ae0b4aeba3d28e38a74846a86fd4ce02) · [Successful Pages run](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51912207949)

The [architectural upgrade plan](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md) retains the design, regression anchors and acceptance tests. Its [deployed release record](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#13-deployed-release-and-live-qualification) binds the live checks to the Pages artifact and gives the replay commands.

## What the audit exposed

Smart 2D had enough geometry to draw the two plants. Several workflows lost information between the route editor and its downstream consumers. The endpoint picker collected pipe segment ends and missed unused fitting faces. The fitting projection used straight-span math for a curved fitting. Support reports took nominal size from the line header even when the support had a different host span. The main Inspector stored common line values as local component properties.

The implementation uses the existing route nodes, fitting occurrences, line specifications, catalogue pins, and connection records. It adds explicit engineering operations where the existing data already had the required authority. Line fields, local notes, support tags, and line renumbering go through an undoable transaction. A reducer resize uses the same catalogue and geometry planner as Change, starting at the authored small-end port. The viewport, inventory, and export use the same projected fitting data.

```mermaid
flowchart LR
  D[Drafting tools and Inspector] --> T[Prepared route and network transactions]
  C[Pinned catalogue] --> T
  T --> M[Routes, spans, fitting ports and explicit links]
  M --> P[Occurrence and port projections]
  P --> V[Draft 2D and Solid 3D]
  P --> I[MTO and engineering exports]
  P --> Q[Network diagnostics]
```

## Gap findings and disposition

**16 closed · 4 partial.** Closed means the original editor behavior is covered by the released workflow in its qualified scope. Partial means an original requirement still has outstanding work. Project-data exceptions and wider capacity or engineering qualification have their own entries below. Evidence includes live replays and the earlier Node and packed-browser qualification.

| # | Audit finding | Status | Disposition in the deployed release |
| ---: | --- | --- | --- |
| 1 | Valve handles default upright | Closed | Hosted valves expose axial operator angles and a quarter turn. Draft 2D and Solid 3D share the direction. The occurrence and UXML carry the angle. |
| 2 | Reducer and OLET hard to find | Closed | Both appear in the Fitting menu. OLET opens the filtered catalogue with authored schedule or class distinctions. Availability still follows the pinned source rows. |
| 3 | Separate tee branches appear disconnected | Closed | Indexed picks find vacant physical tee faces. The link checks direction, tolerance, size and occupancy and preserves line identities. The WT01 qualification preserved both links through native reopen and UXML. |
| 4 | Auto-link on snap and corner tee insertion | Partial | Connect branch previews and applies a checked link. Eligible interior and corner tees split, trim, rehost and link in one undoable operation. Ordinary pipe snaps still place geometry. The shared Sketch run needs an explicit owner before its free tees can be repaired. |
| 5 | Distance from a pipe end changes datum at fittings | Closed | Placement offers explicit start and end weld-face distances. Associative dimensions distinguish route datums from physical fitting faces and follow those faces through reducer replacement. |
| 6 | Vertical pipe placement and plan visibility | Closed | Pipe run accepts XYZ and positive or negative Z steps. Draft 2D draws ascending and descending end-on symbols. Indexed face choices identify stacked elevations, and associative dimensions measure elevation change. |
| 7 | Main Inspector line properties vary by selected span | Closed | Class, rating, material, insulation, fluid, T1 and P1 apply at line scope. The batch preserves local overrides and can update several selected lines atomically. |
| 8 | Advanced scope and property reset | Closed | The active Inspector remembers the scope and field through model publication and reports the result of Apply. |
| 9 | Repetitive specification entry and class qualification | Partial | Line presets and project defaults seed new work. Versioned class rules report source evidence and unknowns. CS150, CS300 and CS600 remain unqualified starters, pending approved section and pressure–temperature data. |
| 10 | Project title and download names | Closed | Resident rename updates project and recovery identity and supplies native, UXML and UXMLZ filenames. Indexed projects use the saved title for staged saves and streamed exports. The deployed recovery replay verified the destination and indexed reopen. |
| 11 | Support tags and reduced-span sizing | Partial | Support tags are editable, and host sizing follows the actual attached span. PS-4 and PS-5 report DN 250 on 273 mm OD hosts in the WT01 qualification. Saddle hardware can carry a source reference. A selectable, qualified supplier hardware library remains open. |
| 12 | Intermediate size steps and schedule ordering | Closed | Projects can specify a preferred DN sequence for stepping. Intermediate sizes remain selectable, and numeric schedules sort numerically in Pipe and Change. |
| 13 | Converted elbow becomes unresolved after Change | Closed | The placement check uses both tangent legs and the installed turn. The WT01 resized elbow projects DN 250 and `SPAN_MATCHED`. The 600 line rating is labelled as line context. |
| 14 | Reducer leaves downstream fitting sizes stale | Closed | The resident Change preview resolves exact catalogue parts along the downstream run through elbows and tee runs, stops at the next reducer, and preserves independently sized branches. Unresolved or incompatible changes are withheld. |
| 15 | OLET branch flagged as a pipe overlap | Closed | An outward span at its verified OLET face is treated as the authored transition. Reversed and unrelated spans remain in the interference checks. |
| 16 | Open-end totals and missing OD | Closed | The topology uses physical ports and exposes unresolved OD. The WT01 qualification assigned exact source rows to all eight affected spans in a working copy. The saved original still contains its eight OD gaps. |
| 17 | MTO warning totals | Partial | The occurrence CSV and reviewed issue separate missing dimensions, hardware and quantity evidence by occurrence and revision. Complete bolting and support mass totals still depend on supplier or authored data. |
| 18 | Overview label culling | Closed | Overview density control retains selected labels. Associative labels use screen collision rectangles, unresolved dimensions take priority, and manual offsets recover overlapping labels. |
| 19 | Vessel heads, supports and axial nozzles | Closed | The qualified P4 profile supports flat and ellipsoidal heads, centered axial nozzles and referenced saddles. The head preview reports the effect on a bound pipe. Both live audit replays exercised that profile and rejected a move that would consume the pipe. |
| 20 | Multi-part editing and dimensioning | Closed | Change supports picked, line, class and connected scopes with atomic apply. Linear and elevation dimensions follow stable references and can be relinked. Native saves retain the associations and interchange exports carry their resolved geometry. |

## Resident regression anchors

These are the baseline diagnostic and branch-link results from the local qualification. WT01's two links were applied to a working copy through the same network command the Inspector uses.

| Input and state | Connected groups | Open ends | Pipe spans | Missing OD | Pipe overlaps |
| --- | ---: | ---: | ---: | ---: | ---: |
| WT01 saved audit input on original diagnostics | 3 | 13 | 12 | 8 | 1 |
| WT01 on corrected diagnostics, before explicit links | 3 | 9 | 12 | 8 | 0 |
| WT01 with both tee branch links applied | 1 | 5 | 12 | 8 | 0 |
| Sketch saved audit input on original diagnostics | 7 | 38 | 35 | 0 | 3 |
| Sketch on corrected diagnostics | 7 | 16 | 35 | 0 | 3 |

WT01 keeps its three line numbers and 45.213 m pipe length. The UXML graph contains both authored link relations. The repaired elbow projects DN 250, line rating 600, and `SPAN_MATCHED`. PS-4 and PS-5 both report DN 250 on a 273 mm OD host. The sketch retains the short-leg warning and all three overlap findings.

## Live verification

The deployed Pages files matched the successful CI artifact byte-for-byte. The comparison covered 89 served files, including all eight DWG bundle files. The hosted editor opened the pinned AC1024 drawing as editable geometry. [Pages workflow and artifact](https://github.com/reallakshman19/2.5D_Editor/actions/runs/51912207949)

| Input replayed on the deployed app | Observed result |
| --- | --- |
| WT01 | 12 input pipe spans and 14 after the witness edit and split. Zero pipe overlaps reported. Vessel profiles, nozzle, saddle and associative dimensions survived native reopen. UXML and mesh-enabled DXF exports were inspected. |
| Sketch | 35 input pipe spans and 37 after the witness edit and split. The three existing overlaps and short-leg finding remained visible. The original nozzle geometry was retained. The edited native file reopened and UXML and mesh-enabled DXF were inspected. |
| 150k indexed fixture | Edited across pages with a configured 4 MiB page working set. An interrupted staged save preserved the prior file byte-for-byte. Recovery resumed revision 1, undo and redo advanced to revisions 2 and 3, and the saved revision 4 reopened. JSON covered all 150,000 spans and the MTO contained 150,001 occurrences. All three downloaded outputs matched their emitted bytes. |

The live model runs verify the P4 equipment and drafting replay and P5 indexed recovery. The earlier packed and Node results cover branch linking, resumable clearance, tee insertion, catalogue-backed Change, class checks and reviewed issues. [P0–P5 qualification](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#13-deployed-release-and-live-qualification)

## Ordinary pipe snaps in the local candidate

The follow-up for finding 4 adds connection previews to ordinary **Pipe** and **Pipe run** in Model plan view. A snap identifies an authored tee or OLET outlet or an open pipe terminal. Stacked faces require a choice, and incompatible or occupied ends give a reason. **Apply pipe connection** publishes the route and its connections together. **Geometry only** keeps the coordinate snap available. [Candidate qualification](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#15-ordinary-pipe-snap-qualification)

On WT01, ordinary snaps formed both original tee links and retained all 12 spans and three line numbers. On Sketch, a 36th span exercised the workflow on a working copy. Its three reported overlaps and unresolved short leg remained visible. Both edited copies reopened and their UXML carried the new links. The same workflow added one span and one route link to the loaded 150,000-span fixture, with undo, redo and native reopen verified.

## Remaining gaps

- **Routing and project geometry.** Use **Insert automatic tee** for bare-span and corner placement. Assign the shared run before repairing the free Sketch tees, resolve its three overlaps, and address the 400 mm leg against the 457 mm tangent. WT01 still needs an explicit project decision to apply the demonstrated OD reconciliation to its original eight missing values.
- **Catalogue and quantity evidence.** Findings 9, 11 and 17 still need approved class tables and operating cases, supplier support hardware and sourced bolt or hardware quantities. Preserve unknowns and their occurrence IDs until that evidence exists.
- **Equipment and clearance scope.** The vessel qualification covers flat and ellipsoidal heads with centered axial mounts and authored saddles. Off-axis penetrations, structural and pressure assessment, and whole-plant solid clearance for fittings and equipment remain separate work. The pipe-envelope review reports exclusions where required pipe dimensions are missing.
- **Indexed scope and larger plants.** P5 covers translation, node moves, line properties, native staged saves, streamed model JSON and occurrence CSV. Wider page-backed editing, streaming legacy import and other streamed interchange formats remain open. Hardware WebGL, constrained devices, representative industrial models, 250k capacity and the proposed drafting productivity gain still need qualification. [Remaining architecture and qualification work](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#14-remaining-work)
