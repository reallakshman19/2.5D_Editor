# Explicit butt-weld valve ends
`PIPE_ATTACHMENT VALVE … END_TYPE=BW` preserves the end type through to the model and occurrence MTO. `ENDTYPE` and `BUTTWELD` are accepted aliases. Omit `FACING` or specify `N/A`; RF and RTJ are invalid for an explicitly butt-weld valve. Conflicting aliases are rejected before editing. Old macros with no end type still result in an unspecified end type.

In Component catalogue → Valve, choose **End type: BW**. The facing filter no longer applies, and an earlier RF/RTJ filter is cleared. An exact butt-weld valve search needs the explicit valve family, size and class, not a flange facing. Flanged RF and RTJ remain distinct. The flanged assembly planner does not appear on butt-weld rows.

## Work report
- Production oracle: PipeComponentData `85e2c1ae0c49703ebbe3e23ae42942852d24ba7d`. The NPS4 BW ball source has six classes; Class 150 has 305 mm and a 40 kg reference weight, but no certified bore. The affected NPS8 gate has no selectable BW record in this pin; suggest no flanged equivalent as a valid substitute. No change to catalogue data.
- Negative controls: missing valve class, absent 8-in BW gate, explicit wrong flanged ID, RF on a BW valve, conflicting macro aliases, RF/RTJ separation, and preservation of old unspecified macro inputs.
- Model check: the original valve concept spans remain 300 mm and 200 mm; a fresh explicit macro replay must preserve both endpoint sets and leave class, catalogue provenance and dry mass unassigned.
- Run `node --test tests/engineering-valve-buttweld.test.mjs tests/engineering-cat01-resolver.smoke.mjs tests/engineering-cat01-source.smoke.mjs tests/engineering-g02-restraints.smoke.mjs` with the pinned catalogue snapshot and standard runtime dependencies.
