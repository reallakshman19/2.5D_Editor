# GLB-R04 — Hold disputed Class 600 RTJ weld-neck lengths

## Design decision
An exact source-column contradiction is not an ordinary missing dimension. A banner alone would still allow downstream use; silently replacing the value would invent assembly authority. Hold the axial dimension and placement for the affected record, retain original evidence and unrelated fields, and keep the existing model unchanged. Require an independently verified RTJ weld-neck dimension before considering promotion.

Source pin: PipeComponentData commit 85e2c1ae0c49703ebbe3e23ae42942852d24ba7d, docs/Pipedata/Database/Flan/Flg600.csv. The check binds exact source row, NPS, DN, OD, plate thickness and unique named columns; it does not use a size list or assign replacement geometry.

| NPS | Source row | Disputed record (mm) | CSV WN column (mm) | CSV RF / RTJ stud columns (mm) |
| --- | ---: | ---: | ---: | ---: |
| 2 | 10 | 110 | 73 | 110 / 110 |
| 4 | 14 | 145 | 102 | 145 / 145 |
| 6 | 16 | 170 | 117 | 170 / 170 |
| 8 | 17 | 190 | 133 | 190 / 195 |
| 10 | 18 | 215 | 152 | 215 / 215 |

Some losing raw RF records also show the bad values. Exact production canonicalization selects the separate verified RF peers at the five sizes. Only five RTJ records in the delivered snapshot have the hold. No upstream file or existing project was edited.

## Verification
- Generated baseline and draft from the actual pin: eight non-flange package hashes identical. All 898 flange records were identical after removing only the five new hold receipts.
- 186/186 local catalogue and assembly checks, including all five RTJ references and tested RF controls, explicit and automatic resolution, colliding project override IDs, occurrence and replacement refusal, assembly and joint refusal, and wrong/ambiguous source evidence. The focused regression is included in hosted runtime.
- Installed Windows Chrome 159, actual 8-inch model: inspected all five RTJ records through the replacement catalogue. Each disclosed both values and the exact source line and offered no Apply/Insert/Replace action. NPS 8 RF displayed 133 mm and still offered the normal replacement control. Project geometry and both history stacks were unchanged after all inspections. This does not qualify an RTJ manufacturing dimension or mating fit.
- Cold resolver falsifier: a copied RTJ ID formerly resolved to 190 mm from project storage before FLANGE had loaded. Reserved exact source IDs now require the shared family; after load, held RTJ stays held and the RF alias resolves to its pinned 133 mm rather than the project copy. Independently identified project records remain usable before and after load.
- No merge or deployment. Private model and browser snapshots are not part of the change.
