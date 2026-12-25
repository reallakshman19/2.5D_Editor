# NPS 8 butt-weld gate layout reference

Open the shared Component catalogue, choose **Valve → GATE → NPS 8 → BW**, and explicitly select a class. The six rows are labelled **Layout only**. The reference shows the weld-end length, original source row, and reference kg. To compare the length against a design, select an existing BW gate of the same size, whose class is either compatible or unspecified, and choose **Preview layout fit**. Select **Keep current weld ends** or **Keep valve centre**. There is no Apply or Insert on these rows.

## Decision
- Do not edit the shared upstream production valve pack or make incomplete rows valid automatically. The editor snapshot builds a separately identified reference sidecar from the existing pinned upstream sources. This preserves the 974 production valve rows, both production indexes and existing authoring/import behaviour.
- Do not hardcode the six lengths/masses or reuse flanged field fallbacks. Admission checks the exact metric and imperial NPS/DN row, the original BW gate identity, each uniquely named BW column, numeric presence, and agreement between unit versions. Duplicate identity or alternate disagreement fails generation. Class 400 is outside the six qualified source cases.
- Retain the source mass in a reference-only field; never expose it as the weight consumed by authoring. No bore, bevel, weld-end OD/wall, material, body shape, actuator dimensions or fabrication qualification is populated.
- Require a source row selection rather than guessing a class. Attach no catalogue identity, class or mass to the comparison command. The normal resolver and import enrichment never see the reference rows. Existing source selection and model revision boundaries also apply to the preview.

## Evidence and falsifiers
- The same revision generates all existing catalogue packs plus six class-coded references (150, 300, 600, 900, 1500, 2500).
- 8-inch Class 150 is 419 mm weld-end to weld-end; 122 kg is reference only. These are source values, not vendor approval. The 292 mm RF source remains a separate production record.
- Reject files lacking an explicit BW column, duplicate or wrong size rows, inconsistent mirrored mass/length, no catalogue insertion or replacement permission, RF/ball/size/class mismatches, and attempts to commit the snapshot's read-only comparison commands.
- Actual-header replay opens the original SOLIDPLAN and tests both preview modes. The existing project model and occurrence MTO must remain unchanged.
