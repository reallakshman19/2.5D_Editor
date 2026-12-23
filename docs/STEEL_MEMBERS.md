# Steel members

A steel member is one route with two nodes and one `STEEL-MEMBER` segment, built by
`createSteelMemberRoute()` in `core/engineering/steel-member.js` and added or assigned with the
`EDIT_STEEL_MEMBERS` command. The record is stored in the route
`spec`, so project save and undo carry it.

| Field | Meaning |
| --- | --- |
| `STEEL-SECTION` | Exact catalogue designation, for example `UB 305x165x40` |
| `STEEL-CATALOGUE` | Catalogue and revision the section was assigned from |
| `STEEL-ROLL-DEG` | Rotation of the section about the member, in degrees |
| `STEEL-INSERTION-POINT` | Point of the section that lies on the member line |
| `STEEL-MARK` | Member mark (optional) |
| `material` | Steel grade |

## From a 2D drawing

Select objects in the 2D drawing and open **Copy to steel members** in the inspector.

- **The drawing shows** sets how the sheet maps to the model: a plan at one level, a frame elevation (with the
  model direction that points right on the sheet), or a drawing that already has 3D coordinates.
- **Drawing origin** is the drawing point that becomes X 0, Y 0; for an elevation its height is level 0.
- *Members* makes one member per straight line and per polyline leg, in the direction drawn.
- *Columns* (plan only) makes one plumb member per point, circle centre or block insertion point, bottom to top.
- A mark prefix such as `B` gives B1, B2 and so on, continuing from the marks already in the model.

Curved legs, other object types, paper-space objects, lines under 1 mm, lines that slope in a plan or elevation
sheet, duplicates and lines that already have a steel member are left out, and the panel says how many and why.
One conversion is one undo step in Piping 2.5D, for at most 5000 members. The drawing is never changed. The
members are independent copies: later drawing changes do not update them.

## Assigning sections

Select a steel member in Piping 2.5D and use **Steel section** in the inspector. The change can go to this member,
to the members selected together, or to all members with the same section. Only the values that were changed are
written, in one undo step.

## Direction rules

- Sections are described as seen looking from the start of the member to its end: right is right, up is up.
- `up` is as close to vertical as the member allows. A plumb member (within 1 in 1000) uses model north (+Y).
- Positive roll turns the section clockwise in that view.
- At zero roll a channel has its web on the left and an angle has its heel at bottom left. Swapping the two
  ends therefore changes the hand of a channel or an angle.
- Insertion points: `CENTROID` (default), or `TOP`, `MIDDLE`, `BOTTOM` with `-LEFT`, `-CENTRE`, `-RIGHT`,
  measured on the section's bounding box.

## Catalogue

`data/catalogue/steel-sections.generated.js` is generated from the SteelSections revision and file digests in
`steel-source-pin.js`. Do not edit it by hand. To take a new revision, update the pin, then run:

```bash
node tools/sync-steel-catalogue.mjs <SteelSections checkout>
```

Add `--check` to compare without writing. Lookup is exact and never picks a nearest section. A section that is
not in the catalogue is drawn as the member line only, with a warning. A member assigned from another catalogue
revision is drawn from the pinned one, with a warning.

## Limits

- Shapes use nominal published dimensions. PFC sections and most equal angles have no root radius in the source,
  so inside corners are square and drawn area is up to 4 % below the listed area. The UPN flange taper is not
  drawn. Use the listed kg/m for mass, never the drawn volume.
- Hollow sections use the EN 10210-2 calculation corners (1.5 t outside, 1.0 t inside).
- Members run to their nodes. End cut-backs, connections and steel rules for connected editing are not included.
- Steel is not drawn in PCF or DXF exports (their embedded editable project does keep it), is left out of solid contact checks, and shows no length or mass in the MTO.
