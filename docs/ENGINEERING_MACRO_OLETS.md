# Native catalogue olets from macros

In Piping 2.5D, `PIPE_OLET` in Macro Terminal or the async script runner
uses the same hosted-olet preparation and commit path as Component Catalogue.
Use `ROUTE_INFO` to find the selected live route and host segment IDs.

Required options:

- `ROUTE`, `SEGMENT`, `ID`: live pipe route, pipe span and new occurrence ID.
- `RECORD`: exact pinned OLET catalogue record ID, not a display-name guess.
- `HOST_DN`: expected nominal size of the selected host in DN. It is an
  assertion about the selected pipe, not proof that the supplier permits it.
- `STATION`: millimetres from the host segment start; `DIR` is a perpendicular
  direction such as Z+ or Y-, or a comma-separated XYZ direction vector.
- `BODY_OD`, `BORE` and `RISE`: explicit authored saddle geometry in mm.
  Maximum catalogue OD, Hole, and fitted neck/bore are distinct quantities.
- Optional `BRANCH_RECORD` and `BRANCH_LENGTH`: exact pinned PIPE record and
  branch length beyond the outlet face in mm; enter both or neither.

Example for the tested concept only (replace the route and segment IDs):

```text
PIPE_OLET ROUTE=<route> SEGMENT=<span> ID=OLET-W01 RECORD=OLET|WELDOLET|NPS2|SCHSTD HOST_DN=200 STATION=1850 DIR=Z+ BODY_OD=75 BORE=52.48 RISE=38.1 BRANCH_RECORD=PIPE|NPS2|SCH40 BRANCH_LENGTH=1102.35
```

The macro leaves pinned source dimensions and catalogue weight intact as
source data. Explicit profile overrides are visible separately. It does not
set installed dry mass from the catalogue weight for an authored saddle.
Header compatibility, manufacturer contour, weld/socket/thread geometry and
pressure adequacy are not certified by placement.

An invalid or overlapping footprint, stale source lookup, duplicate
occurrence ID or mismatched branch size fails without editing the project.
Check the result in the occurrence MTO: genuine olets count as OLET and their
connected continuation as PIPE. A two-olet rebuild of the 8-inch concept
should have 8 PIPE and 2 OLET, not 10 PIPE and 0 OLET.
