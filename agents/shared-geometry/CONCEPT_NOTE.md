# Common geometry editing — owner concept R02 (cold-safe)
Owner direction, 13 December 2026: focus further on 3D Edit to 2.5D/2D common layers so geometry can be edited seamlessly across views. Baseline: a7219e32d97538ee66a3b1af0a36417205f5460b. This note specifies requirements, not a producer diagnosis, solution or test result.

## Engineering intent
One original editable geometry per active domain; 2D plan/elevation, 2.5D isometric/stick and solid 3D are interchangeable representations. Preserve native CAD document semantics and engineering route/topology semantics without converting either into a lossy drawing or second mutable geometry store. Native DXF entities and engineering pipe/port/support identities must remain traceable.

## Common contracts
- Identity and selection: canonical source IDs, primary and multi-selection, current document custody, explicit choice of coincident occurrences.
- Interaction: same command intent for Move, Rotate, Copy, Delete, Stretch/endpoint, Reroute, Insert and attachment/profile operations; distinguish editable and read-only source data.
- Coordinate system: source XYZ in declared units; XY/XZ/YZ or explicit working plane; screen projection and snap resolve to source coordinates, never silently erase depth. Preserve 3.2 mm gasket separation and actual support station/offset semantics.
- Draft session: begin in any representation, preview in another, continue editing or cancel without mutation. Apply exactly once; stale source or changed ownership is reported rather than silently overwriting a newer revision.
- Transactions and publication: one committed change, one authoritative history entry; undo/redo in any view. Incremental source changes update visible views; inactive views reconcile without redundant full rebuilds.
- Persistence: original identities, topology, restraints, physical dimensions and source metadata survive project save/reopen and applicable DXF/UXML exchange; unsupported source meaning remains explicit.
- UI: common command meaning and feedback; camera, projection, presentation and overlays remain view-specific. No invented geometry, mocks, nonconfigurable fallbacks, artificial release gates or solver expansion.

## Owner-visible example
Select a pipe in plan; begin an explicit endpoint edit; switch to isometric to inspect connection; switch to solid 3D to inspect physical geometry; Apply once; undo in plan. Verify unchanged hidden coordinate, affected source IDs and actual committed XYZ. A cancelled preview leaves the model and history untouched.

## Work packages
CM01 shared source selection; CM02 transferable edit session; CM03 working plane and snap; CM04 command parity and topology; CM05 persistence and physical fidelity; CM06 incremental performance and review. These IDs match the owner roadmap. Each package requires actual relevant evidence, at least five critical and two general falsifiers, and no automatic merge. Reviewer derives expected values from original source, not producer tests.

R03 owner-contract refinement: preserve prepared Copy identity and explicit displacement, selected source features and physical fitting records through view changes. Off-plane source features must not be silently projected and identified as exact source ports. Draft transfer must preserve original coordinate values; a prepared preview is not a committed transaction. Native and engineering adapters must follow the same intent lifecycle while retaining their distinct authorities.

R04 owner-contract refinement: a user-defined plane passes through the selected source anchor, with an explicit normal and reference axis. Display effective source XYZ, snap along local plane directions, and never label an off-plane projection as an exact source feature. Support station/offset and authored profile dimensions must survive preview transfer without changing source ownership, restraint meaning, or physical ports.

R05 owner-contract refinement: native DXF WCS Move/Rotate/Copy/Delete and engineering catalogue placement/replacement shall transfer explicit intent, complete selected source identities and original revision, not a second document. Surviving source selections should persist across history. Exact feature selection must identify the original route and span, not merely equal projected coordinates. A source revision change invalidates the old preview; no silent application to a new selection.

R06 owner-contract refinement: topology and secondary network/attachment/restraint editing shall preserve explicit input, selection and repair intent across views, without performing a mutation merely by switching view. Graphical snapping shall acquire exact source feature identities via a configurable screen aperture, retain all plausible owners for explicit selection and preserve the selected working plane and original depth. UI interactions must not be interpreted as canvas picks. Views reuse source feature extraction and must not scan or rebuild inactive geometry on startup.

R07 owner-contract refinement: precision controls must not obstruct the drawing or graphical handles; a single live draft can be docked or temporarily suspended during source-feature acquisition and restored on completion or cancellation. Show exact physical features and preserve explicit selection, manual repair fields and pending preparation across view changes. Separate prepared intent from committing transactions; keep source and history unchanged on cancellation.

R08 owner-contract refinement: geometry selection is owned by the actual rendering canvas, never by an overlay, banner, or detached control. A cancelled acquisition returns the same draft and selected source owner. Preserve stable pending and prepared command identity during viewport transfer, particularly generated reroute occurrences; source mutation remains an explicit Apply.

R09 owner-contract refinement: pending preparation belongs to the source-bound editing intent, not a viewport or a worker result. Transfer stable occurrence identities and explicit values, never an active Apply. A cancelled preview must not change source geometry, selection or history. Completed graphical snap acquisition is distinct from committing edits and exporting their geometry.

R10 contract refinement: one active editable attachment/property control owns each shared draft. A transferred draft must not coexist with competing legacy inputs; after Apply or Cancel the normal inspector is restored. Pending preparations cannot publish into an Apply already in progress, and direct network operations follow the same transaction ownership. Keep the original engineering and native authorities, no new source store or automatic merge.

R11 contract refinement: explicit Find nearby pipe ends must identify every eligible source endpoint within the user-specified physical tolerance, including distinct coincident identities and depth-separated ports, independent of capped segment/pointer queries. No automatic link or gap collapse. Preserve engineering occurrences, connection records and standalone component properties through edited project exchange. Search may use lazy derived caches; never scan on startup or pointer motion.

R12 contract refinement: engineering and native transfers preserve the complete ordered source selection, not just primary. A same-primary selection change invalidates the old draft; capture must not rebind stale model, primary or revision. No source mutation on discard.

R13 contract refinement: distinguish genuine canvas context-menu clicks from camera gestures, including a right-button drag that returns to its origin. Existing editing overlays are not context menus. Export equipment using its explicitly selected source identity when moving from the equipment modeller to the native LAFEA export dialog; no synthetic toolbar click or silent selection substitution. Preserve source geometry and history during navigation and export.

R14 contract refinement: catalogue browsing is not authorization to retarget geometry. Every mutating catalogue action retains the source document/model and complete ordered selection on which its physical context was derived. Source change requires explicit reselection, with browsing still available; a view change closes obsolete catalogue dialogs. No new physical placement algorithm.

R15 contract: a context-menu replacement must open the existing replacement workflow, not browse; cancelling source-bound catalogue placement releases the complete draft owner. Native file deletion tests must distinguish single source A, single B, and ordered multi-source A+B with unaffected sentinel D.

R16 contract: replacement cancellation and Escape release the entire shared owner; native physical exchange must report actual source occurrence faces/thickness, support station/origin, explicit link incidence and unresolved mappings. Pointer latency must measure real input and authoritative observed selection rather than render-only CPU.

R17: all source-bound drafts retain the opening engine, immutable model and full authoritative ordered selection, not a local 3D mirror or later source state; model-wide TopoFix remains live. Cancel/Escape releases owner; native twelve-case exchange matrix proven on R15.

R18: actual 22 gasket and 139 support occurrences preserve source XYZ; resolve connection topology through actual segment/attachment/inline terminal ownership, not pipe-only assumptions. Hosted support station is a separate explicit test, not implied by standalone source supports. Pointer timing requires real DOM and renderer preflight and actual selection receipt.
