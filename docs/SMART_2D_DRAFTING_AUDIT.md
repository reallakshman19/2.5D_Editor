# Smart 2D drafting gap analysis

See the [architectural upgrade plan](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md) for the staged design, large-model measurements, and acceptance tests for all 20 findings.

The audit used commit `580c7c6c`. This work starts from `origin/main` at `8ddb7686` and uses the two saved audit projects as read-only inputs. The code changes apply to Smart 2D and its shared model projections.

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

| Audit finding | Source and model finding | Implementation or remaining work |
| --- | --- | --- |
| Valve handles default upright | The graphic mapping had a default radial frame. The Inspector offered body dimensions, and the Draft 2D stem had its own perpendicular direction. | Hosted valves expose an axial operator angle and a selection-bar quarter turn. Draft 2D and Solid 3D use the same direction from the valve's end-to-end axis. The angle is stored with the occurrence and published in UXML. |
| Reducer and OLET hard to find | Reducer placement already existed. OLET required a pinned source row and an explicit radial host workflow. | Both appear in the Fitting menu. OLET opens the filtered catalogue, where the actual schedule or class discriminator distinguishes rows. |
| Separate tee branches appear disconnected | Both WT01 branch ends meet their intended tee faces exactly. The face nodes were outside the segment-only search. | Search includes vacant authored branch faces. Link checks branch direction, tolerance, nominal size, and occupancy while preserving the route identities. Diagnostics and UXML consume the saved links. |
| Auto-link on snap and corner tee insertion | A snap supplies a point. An authored tee needs an opposed through-run plus a valid branch and enough room for its takeouts. Existing Auto Tee handles eligible run-and-branch arrangements. | The explicit branch-link operation is available now. A single snap-driven preview still needs to combine port selection, through-run intent, catalogue fit, and atomic apply. The free tees in the sketch need an authored connection and clearance review. |
| Distance from a pipe end changes datum at fittings | The existing elbow-aware distance includes elbow takeout when it is available. A tee-bounded span commonly starts at the weld face. | Placement offers explicit start and end weld-face distances. Associative dimensions distinguish route datums from physical fitting face roles and follow those roles through reducer replacement. |
| Vertical pipe placement and plan visibility | A vertical run projects its centreline to one plan point. The run already had an XYZ draft. | Pipe run accepts typed XYZ points and has positive and negative Z steps. Draft 2D draws an end-on symbol that distinguishes the authored ascending and descending directions, including in its batched renderer. |
| Main Inspector line properties vary by selected span | The values were being stored on the selected record even when the designer expected line defaults. | Piping class, line rating, material, insulation, fluid, T1 and P1 apply to the line in one action. The form retains existing local overrides and lets local tags and notes be edited explicitly. Selected lines can be updated in the same transaction. |
| Advanced scope and property reset | Model publication rebuilds the Inspector. The old scope and field selection lived in the removed controls. | Advanced properties remember the last scope and field for the active engine and report the outcome of Apply. |
| Repetitive specification entry | The project already has a versioned specification registry, rule-based catalogue resolution, and defaults for new routes. | A saved line can seed the project defaults and the pipe tool's next size, schedule and rating. Process defaults include the declared pressure basis. Project-specific class libraries and pressure-temperature qualification still require source data and acceptance rules. |
| Project title and download names | The project format already stored a title, but the work bar displayed a static label and some export paths supplied fixed filenames. | Rename updates the resident project and recovery identity. Project downloads, UXML and UXMLZ derive safe filenames from the project title. Indexed projects use the saved title for staged saves and streamed exports and track the saved file revision separately from recovery. |
| Support tags and reduced-span sizing | A support has its own tag and a separate station on a pipe. The MTO carried host OD separately while reporting the header's nominal size. | Hosted and standalone supports can be renamed. Hosted support projections take size and schedule from their actual spans. Support OD, wall and hardware remain separate fields in the material report. |
| Intermediate size steps and schedule ordering | The complete catalogue includes the intermediate sizes. Which sizes to skip is a project choice. | All catalogue sizes remain available for direct selection. A project can declare its preferred DN step sequence. Numeric schedules sort numerically in Pipe and Change. |
| Converted elbow becomes unresolved after Change | The projected placement measured face-to-face chord against a centre-to-end tangent. A pinned butt-weld row can leave its own pressure rating empty. | Elbow placement checks both tangent legs and the installed turn. Unrated catalogue fittings can carry the line rating as labelled line context while keeping the pinned row intact. |
| Reducer leaves downstream fitting sizes stale | The earlier Inspector action applied a size property to pipe spans. A physical part change also needs exact coverage, fitting replacement and geometry reconciliation. | The downstream action previews a catalogue-backed Change of the run. It follows elbows and tee runs, stops at the next reducer, and preserves independently sized branch legs. An incompatible or ambiguous change stays in preview. |
| OLET branch flagged as a pipe overlap | The radial saddle had an authored host ID, station and outlet face. The broad-phase envelope only saw two pipes, including insulation. | An outward first span at its verified OLET face is classified as an authored transition. A reversed or unrelated branch remains in the interference checks. |
| Open-end totals and missing OD | Control nodes and physical pipe ends were counted through the same topology rule. Eight WT01 spans still lack an explicit OD in the saved input. | Open ends are now counted at physical ports. Spans with a different nominal section stop inheriting the header's OD and wall. Unknown OD stays visible. An exact catalogue pipe row can be applied to matching spans. |
| MTO warning totals | Bolt mass, function-only supports, a free tee, and an unresolved fitting are different evidence gaps. Some quantities cannot be obtained from the recorded data. | The support sizing and elbow status defects are corrected. Unknown mass and unverified hardware still need part-level source records. |
| Overview label culling | The 24 px screen-grid rule protects selected labels and bounds DOM publication. | Associative dimension labels use screen-space collision rectangles. Selected and hovered labels stay visible. Unresolved labels take priority over other dimensions, and manual offsets provide space for overlapping labels. |
| Vessel heads, supports, and axial nozzles | Shells and authored nozzles have explicit model records. The Sketch input contains three original nozzle records, with its axial nozzle independent of any head datum. | P4 adds authored flat and ellipsoidal heads, centered axial nozzles referenced to the crown and a separate saddle occurrence with station, clocking and hardware source. Bound pipe effects appear in the head preview. The original Sketch nozzle geometry and its short-leg finding are retained. |
| Multi-part editing and dimensioning | Change supports selected parts, line and class scopes with a preview. The saved draft guides originally carried fixed coordinates. | P3 extends batch Change. P4 dimensions follow weld ends, fitting roles and equipment datums. Broken references are visible and can be relinked. The native project preserves associations and interchange files carry the resolved geometry. |

## Replay results

The inputs were reopened with the current project reader. WT01 was then linked in memory through the same network command the Inspector uses. Both source project files were retained as supplied.

| Input and state | Connected groups | Open ends | Pipe spans | Missing OD | Pipe overlaps |
| --- | ---: | ---: | ---: | ---: | ---: |
| WT01 saved audit input on original diagnostics | 3 | 13 | 12 | 8 | 1 |
| WT01 on current diagnostics, before explicit links | 3 | 9 | 12 | 8 | 0 |
| WT01 with both tee branch links applied | 1 | 5 | 12 | 8 | 0 |
| Sketch saved audit input on original diagnostics | 7 | 38 | 35 | 0 | 3 |
| Sketch on current diagnostics | 7 | 16 | 35 | 0 | 3 |

WT01 keeps its three line numbers and 45.213 m pipe length. The UXML graph contains both authored link relations. The repaired elbow projects DN 250, line rating 600, and `SPAN_MATCHED`. PS-4 and PS-5 both report DN 250 on a 273 mm OD host. The sketch retains the short-leg warning and all three overlap findings.

## Implementation boundaries for the next development stage

**Routing and fittings.** A snap-driven routing operation can reuse branch-face discovery and the guarded link operation. A corner-tee operation should take three selected port directions and exact takeouts, preview affected supports and connected spans, and publish the fitting and its branch as one undoable transaction. The sketch's real overlapping spans need designer intent for which line owns the shared run.

**Specification and quantity evidence.** Use project-owned class definitions with source references for materials and limits. Derive a compatibility result for each supported size, schedule, end form and operating case. Keep missing OD, bolt mass and support hardware tied to the affected occurrence so the export can publish a traceable exception.

**Drafting and equipment.** P4 supplies authored vessel profiles, explicit mounted references and driven measurements. Supplier saddle schedules, off-axis head penetrations and pressure or structural assessment need separate engineering data and design rules.

## Verification scope

- The focused test run passed all 76 tests. It exercises exact tee discovery, link validation, topology export, undo, atomic line edits, support host sizing, matching valve direction, downstream catalogue changes, end-on pipe presentation, and intentional versus genuine OLET overlap.
- The Plant suite passed all 139 tests. The designer stress run completed its plant and frame workloads and 60 mixed edit attempts. It applied 42 edits and reported 18 infeasible edits without a test failure.
- The packed Chromium build passed project renaming, branch linking, line property editing, sticky advanced scope, valve operator editing, catalogue access from Fitting, and both Z steps. The browser-generated project, UXML and UXMLZ payloads were inspected in memory. Chromium's download-to-disk check was canceled in the test environment.
- The two audited native projects were replayed in memory. The candidate is a local engineering-editor change.

The P3 replay adds source-qualified tee insertion, batch Change, class validation and reviewed issues. It records the eight WT01 OD assignments, the retained sketch findings and the completed 100k clearance review. [P3 implementation and verification](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#10-p3-production-piping-and-reviewed-issues)

P4 replayed the equipment, dimensions and native reopen workflows on WT01, Sketch and the 100k planted-overlap fixture. It also qualified the datum roles through a reducer change and verified the label layout in the packed app. [P4 implementation and verification](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#11-p4-vessel-assemblies-and-associative-drafting)

P5 adds indexed project loading, page-backed route edits, recoverable revisions and staged whole-model output. The indexed conversion replays both audit sources. The packed qualification uses a separate larger-than-working-set fixture to exercise interrupted save recovery and whole-project export. [P5 implementation and verification](SMART_2D_ARCHITECTURAL_UPGRADE_PLAN.md#12-p5-indexed-projects-beyond-the-working-set)
