# Steel members

A steel member is one route with two nodes and one `STEEL-MEMBER` segment. Create it with
`createSteelMemberRoute()` in `core/engineering/steel-member.js`. The record is stored in the route
`spec`, so project save and undo carry it.

| Field | Meaning |
| --- | --- |
| `STEEL-SECTION` | Exact catalogue designation, for example `UB 305x165x40` |
| `STEEL-CATALOGUE` | Catalogue and revision the section was assigned from |
| `STEEL-ROLL-DEG` | Rotation of the section about the member, in degrees |
| `STEEL-INSERTION-POINT` | Point of the section that lies on the member line |
| `STEEL-MARK` | Member mark (optional) |
| `material` | Steel grade |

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
