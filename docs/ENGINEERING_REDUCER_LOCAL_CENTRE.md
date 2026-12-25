# Local reducer centre fit

In Piping Smart 2D, select an existing concentric reducer and open **Replace
from catalogue**. Choose the exact concentric replacement. When the
source lacks compatible mating dimensions, explicitly select the matching
pipe-end values. Under **Replacement placement**, choose **Fix centre
locally; keep support and olet stations**. Preview must resolve before
the catalogue Apply button can be used.

This option keeps the midpoint and both external pipe ends. Only the two
reducer weld-face nodes move. The immediately adjacent straight pipes
change length; supports and hosted olets retain their original spatial
stations and remain attached via recalculated host fractions. Support
restraints and olet roots, outlets and continuation coordinates are not
rewritten. Both adjacent pipe sizes, schedules, ODs and walls must agree
with the selected catalogue mating ends. The exact source record and
original source values remain traceable. A source reference weight does
not become a measured dry mass for this operation.

A locked or linked face, shared port, externally owned component,
incompatible or non-collinear span, lost support station, invalid
saddle footprint, incompatible catalogue source or eccentric reducer
is refused without modifying the model/history. Preview and apply use
the same preparation. This is an opt-in geometry operation, not
fabrication, pipe-stress or manufacturer qualification. Other fit modes
and defaults are unchanged.

The 8-inch concept benchmark has a 300 mm placeholder about X=12,000 mm.
The pinned 152 mm part fits at X=11,924 and 12,076 mm. Only the two face
nodes may move. Four support locations and the two native olet stations,
roots, faces and branch-end coordinates are protected in the replay.
