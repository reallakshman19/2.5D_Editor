# Engineering macro dry mass and history

## Command reference

- Add an explicit dry mass during placement:
  `PIPE_ATTACHMENT VALVE ROUTE=<route> SEGMENT=<span> STATION=1800 LENGTH=300 ID=V-1 DRY_MASS_KG=123.45`.
- Edit a hosted occurrence:
  `PIPE_MASS ROUTE=<route> ID=V-1 DRY_MASS_KG=56.78`. Use `CLEAR`
  instead of a number to remove the explicit override; a derived mass may remain.
- Use `ENG_UNDO` and `ENG_REDO` for the **shared engineering project history**,
  including edits made from the UI. Each command takes one step. These commands
  are separate from native 2D CAD `UNDO` and `REDO`. Finish an active
  `ROUTE` draft before changing engineering history.

Mass is specified in kg and must be a finite, nonnegative decimal. `WEIGHT`
has no implied unit and is rejected. Unknown placement options are rejected
before placement, rather than producing a successful but incomplete fitting.
Pipe mass uses the same occurrence property and calculation path as the UI.
An explicit value is an input, not a vendor-verified or calculated mass.

## Verification and remaining scope

- Automated runtime tests check insert/edit/clear, project roundtrip and
  authoritative undo/redo, including native CAD history isolation and rejection
  of invalid or misnamed input without touching project state.
- The staged browser replay used an existing three-route 8-inch concept on a
  disposable copy: four measured dimensions; three endpoint moves; exported
  MTO masses of 123.45 and 56.78 kg; five undos to the exact model baseline;
  five redos to the exact edited model; five final undos back to baseline.
- Persistent piping macro dimensions, vertical-plane dimension authoring,
  hosted branch-outlet placement by macro, and whole-fitting/support moves
  are outside this change.
