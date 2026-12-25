# Steel members

A steel member is one route with two nodes and one `STEEL-MEMBER` segment, built by
`createSteelMemberRoute()` in `core/engineering/steel-member.js` and added, assigned and
edited with the `EDIT_STEEL_MEMBERS` command. The record is stored in the route
`spec`, so project save and undo carry it.

| Field | Meaning |
| --- | --- |
| `STEEL-SECTION` | Exact catalogue designation, for example `UB 305x165x40` |
| `STEEL-CATALOGUE` | Catalogue and revision the section was assigned from |
| `STEEL-ROLL-DEG` | Rotation of the section about the member, in degrees |
| `STEEL-INSERTION-POINT` | Point of the section that lies on the member line |
| `STEEL-MARK` | Member mark (optional) |
| `STEEL-CUT-START-MM`, `STEEL-CUT-END-MM` | Length cut off each end, measured along the member (optional) |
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
One conversion is one undo step in Piping Smart 2D, for at most 5000 members. The drawing is never changed. The
members are independent copies: later drawing changes do not update them.

## Assigning sections

Select a steel member in Piping Smart 2D and use **Steel section** in the inspector. The change can go to this member,
to the members selected together, or to all members with the same section. Only the values that were changed are
written, in one undo step.

## Moving and changing members

Select a steel member in 3D Edit, or in Piping Smart 2D, and use **Move**, **Edit endpoint** (Stretch), **Rotate**,
**Copy** or **Delete**. The panel also has **Set length** and **Cut back ends**. Drag the arrows, type the values, or pick the end or
middle of another member. The preview shows the real sections and names what would change; nothing is stored until
**Apply**, and each edit is one undo step.

An edit can apply to one member, the selected members, the members at the same level (for columns: the same bottom
and top levels), or the whole joined frame. These rules hold:

- **Joints are read from the geometry.** Two ends within 1 mm are one joint; an end on the line of another member is
  carried by that member. No joint is stored, so members drawn or converted separately join when they meet.
- **Joined ends follow; far ends stay.** Choose *Joined members: Stay put* to move the selection alone.
- **Column bases keep their level.** Raising a beam lengthens its columns.
- **Columns stay plumb.** Pulled sideways, a column moves in one piece, base included. With *Hold the base* it leans.
- **A beam on a column's side slides along it.** The column is not bent, split or moved. When the column or a carrying
  beam moves, the carried end follows.
- **Sections keep facing the same way** when a member is rotated or a plumb column starts to lean.
- Copies get new identities and, if wanted, new marks. A copy that would lie on an existing member is left out.

The panel warns when a level member starts to slope, a plumb column starts to lean, a joint opens, a member turns
end for end, or a delete leaves a free end. An edit that would pull one joint to two places, shorten a member below
1 mm or move a locked end is refused and changes nothing. Pipes and supports never move with steel.

## End cut-backs

A member always runs from joint to joint. A cut-back is the length by which the steel stops short of the joint, with
a square cut, so joints still hold when the steel is trimmed. Type the values under **Steel section**, or let
**Cut back ends** in the 3D panel work them out from the real sections:

- An end on the line of another member is cut to that member. Where ends meet, a plumb member runs through, a level
  member is cut to it, and a sloping member is cut to both.
- The cut is at first contact. A beam that fits between the flanges of a column runs up to its web.
- **Clearance** is added to each cut-back that was worked out.
- Where members of the same kind meet at a corner and none runs through, or members meet at less than 10 degrees,
  nothing is changed and the panel names them. Ends that meet nothing keep their own value.
- A cut-back that leaves less than 1 mm of steel is refused.

Cut-backs are values, not a live link: run **Cut back ends** again after changing a section, a roll or a level.
Notches, copes and mitred cuts are not modelled.

## Material take-off

**MTO** in Piping Smart 2D lists steel by section and grade, with the number of members, length between
ends, cut length and weight, and then every member with its mark, cut-backs and end points. Both lists download as CSV and are sheets in the Excel file.

- Weight is the catalogue kg/m times the cut length: the length between the member ends, less the end cut-backs.
  Plates, bolts, welds, holes, notches and wastage are not included.
- A section that is not in the catalogue has no weight. It is shown as unknown, and the total says how many
  members it covers.
- Steel is kept out of the piping table, its totals and its CSV files.

## UXML

**Export UXML** writes steel members with their ends, section, roll, insertion point, cut-backs, grade, mark and
line, and without a bore. Opening the file brings them back as editable steel members, so every steel tool and the take-off
work on them, and a later export keeps the component IDs from the file.

- Joints are read from the geometry, as in any other model. Steel is never tied to pipe.
- A section that is not in the catalogue stays on the member with a warning, and only the member line is drawn.
- A member without two separate ends is kept as a loose item, with a warning.
- Only components of type `STEEL-MEMBER` are read as steel. Steel written by another program under another type
  name is not recognised.

## DXF

**Export DXF** draws every member as one line between its two ends, with its mark and section beside it, on the layer
of its line: `STEEL`, `CABLE TRAY` or the name it was given. The texts lie in plan, up to 100 mm high; members above
each other get one row of text each. *Copy to steel members* reads the lines back with *Drawing is already 3D*.

With **DXF export steel and cable tray solids** set to 1 in the runtime settings, the lines become closed solids
(`MESH`) of the catalogue sections, with roll, insertion point and cut-backs. A member without a valid section stays a
line, and the export says why.

## IFC

**Export steel** in Piping Smart 2D, *IFC4 model*, writes the steel only, in millimetres and model coordinates.

- Plumb members are `IfcColumn`, level members `IfcBeam`, sloping members `IfcMember`, each with its type.
- Each has the catalogue profile by its dimensions, a solid that stops at the cut-backs, its line between the joints,
  grade, and length, area and catalogue weight as quantities. The property set `SteelMember` holds the rest.
- A member keeps the same IFC ID in every export. A member without a catalogue section is written as a line, and named.

## SteelSections analysis

**Export steel**, *SteelSections analysis*, writes a model for the SteelSections 3D Workbench (**Open model**).
It holds geometry, sections and orientation. The dialog lists what is assumed before the download:

- **No loads**, only self weight. **Every joint is rigid.** Set loads and pinned ends in SteelSections.
- Column bases are fixed or pinned as chosen, there is no default. A pinned base still holds twist about the column. Only
  a plumb member that stands on no other steel gets a support.
- A member is split where other steel joins it. Its buckling lengths stay the whole member length, because a joint is
  not proof of a brace.
- SteelSections checks one grade, S275 or S355. For a mixed frame the lowest is suggested.
- Members run from joint to joint. Cut-backs are not used, and a member that is not on its centre of area is named,
  because its offset is left out.
- Coordinates more than 500 m from the origin are moved near it. The file records the move.
- Members without a catalogue section stop the export.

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
- End cuts are square, and connection details are not included. A member drawn short of the member it meets (for
  example to the column face) is not joined to it: draw to the joint and use a cut-back.
- Steel is not drawn in the PCF export (its embedded editable project does keep it), and is left out of solid contact
  checks.
