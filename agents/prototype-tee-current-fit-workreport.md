# Designer prototype: current tee weld-fit review

Baseline: production eeed373; draft only.

The live Windows Chrome control (synthetic tee, real DN200 rows) showed that SCH40 to SCH20 (219.10 mm OD retained, 8.18 to 6.35 mm wall) could leave the historical span label and no tee-specific preflight notice. Source-backed 8-inch reducer workflow is a separate control.

Options: hard-block the pipe edit (rejects a legitimate modeling action); persist another state flag (easy to make stale through Undo, reload or another edit); or derive current weld-fit review independently from stored geometry. Selected the last option: same production three-face check, no rewrite of installed catalogue identity, mass, geometry, export schema or history. Review is advisory and shown on the relevant edit, the tee editor, and pre-export review. A matching modeled fit is not fabrication approval.

Verification target: positive/negative same-nominal controls; linked endpoints; matching and unresolved states; current fit on save/reopen and Undo/Redo; unchanged MTO engineering fields and supported export without changing solver defaults. Private fixtures and screenshots are not included.
\nLocal focused suite: 50 passed (tee weld fit, export review, actual-source catalogue placement).
