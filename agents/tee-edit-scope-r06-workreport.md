# R06 · Show the tee edit scope before Apply

Stacked on draft #97, not a release or rollout. The tee preview now shows tee and branch identities, signed angle, the actual rotation pivot and run axis, protected header ports, moved and fixed node counts, and affected spans/fittings. The engine derives this from the scoped before/after records; ghost IDs include unchanged records and are not used as move counts.

The attachment form transfers visible tee and angle together with the preview intent. Restore recalculates the prepared preview on the existing source custody gate and never commits alone. A missing or mismatched tee/angle refuses preview and Apply. Changed selection, input, or geometry revision invalidates the preview and Apply.

## Evidence

- Installed Windows Chrome 159, actual 8-inch demo source, private local preview. Unprepared 3D-to-viewer carried tee and signed angle with Apply hidden. Prepared Draft 2D-to-3D, 3D-to-Draft 2D, and Smart 2D-to-3D preserved the visible -35 degree inputs and regenerated the scope. Switches did not write model or history.
- Negative cases: a changed angle, different source selection, and a real geometry revision cleared stale scope and Apply; the invalid zero-degree command produced no history. A separate explicit +90 degree Apply changed four nodes with 14 fixed and 10 unrelated attachments untouched. Undo and redo restored the exact models.
- 14 local engineering tests, including source-bound scope, pivot, signed angle and fixed header, passed. The focused test now runs in hosted CI. Private project, screenshots and raw receipts are not in Git.
