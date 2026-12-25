# RVM export and cable tray

## RVM and ATT

**Export → Export RVM** (Plant workspace) writes the finished solids of the model for Navisworks and other review
programs. It runs in the page; no server or second program is needed.

- One file with a top group for each discipline, or a ZIP with one RVM and ATT for each: Piping, Steel, Cable tray,
  Equipment, Supports, Civil and other (walls, slabs, placed objects). Overlays, such as the support symbols, have a
  box of their own.
- Straight pipes, true bends and reducers are the round shapes of the format, solid to the outside diameter. Everything
  else keeps its true shape as whole flat faces with their holes: an I-beam with its root fillets is 46 faces, not 172
  triangles.
- The file holds a bend as a true arc. How finely it is drawn is up to the review program. Where round shapes look
  angular in Navisworks, raise the Faceting Factor under Options > File Readers > RVM.
- A flange, valve or reducer without complete dimensions, for example from an imported file, has the body that Solid 3D
  shows for it. The GLB export does the same.
- Every name is used once in a file. A part without a tag or mark gets its kind, size and a number, such as
  `Ball valve DN65 1`. Such numbers follow the order in the model, so they can change after an edit. `SOURCE_UID`
  in the ATT file is the lasting identity.
- The ATT file holds the properties: size, class, section, mark, material, start, end, length, and for steel and
  tray the weight.
- An RVM file names colours by number. The disciplines use standard colours, so they look the same in every program;
  a named material gets the closest one.
- A part that cannot be written is named in the message after the export. Far from the origin (from about 16 km)
  positions are rounded, because the format stores 32-bit numbers; the message says by how much when it is more
  than 0.5 mm.

The writer is `formats/rvm`, and it runs in a worker:

| File | Job |
|---|---|
| `review-files.js` | the tree, the names, and which shape each part gets |
| `exact-shapes.js` | pipes, bends and reducers as round shapes, checked against the finished solid |
| `faces.js` | everything else as whole faces |
| `mark-shapes.js` | the marks of overlays, and fittings without complete dimensions |
| `rvm-file.js`, `att-file.js` | the bytes, laid out as AVEVA's own programs write them |
| `standard-colours.js` | what each colour number looks like |

A new kind of part needs nothing there: whatever has a finished solid is written. `tests/rvm-read-back.mjs` is a separate
reader, written from the file layout, that the tests use to compare every part.

## Corners without an elbow

In the model the pipes of a corner run on to the corner point. It becomes an elbow when one is placed. Until then the
views and the files for review show a bend there:

- **Where:** Draft 2D, Line diagram, Solid 3D, 3D Edit, GLB, RVM and DXF. The same goes for an elbow that was placed without
  dimensions, and for two pipes of separate runs that meet, such as pipes made from single lines of a drawing.
- **Radius:** the bend radius of the run if it has one, otherwise 1.5 times the nominal size. Two corners share a pipe
  that is too short for both.
- **Still sharp:** a point where three pipes meet or another fitting sits, a pipe that is too short to bend, and pipes
  of two sizes from separate runs.
- **Unchanged:** the model. Lengths, lists, checks, PCF and UXML go by the corner as before, so PCF has no elbow there
  and the checks still ask for one. In the ATT file the bend has a note, and its pipes have both lengths.
- **Placing the elbow:** click the bend, then Place elbow. It takes the one elbow of the catalogue that fits the size,
  schedule and angle of the run: long radius with ends for welding, unless the piping class or the project defaults
  name another type. If none fits, nothing is placed and the status line says what is missing.

The rule is `core/engineering/shown-corners.js`. The scene follows every change with it, and `shownParts` applies it to
the files.

**DXF:** elbows and these bends are true arcs, and the pipes end where the arcs start. An elbow has a point and a text at
its corner; a bend without an elbow has neither, and the message after the export counts such bends. The page asks for
the drawing `asShown`. Without that, `serializeEngineeringExport('dxf', …)` stays exact: the pipes run on to an open
corner, so solids keep the volumes of the model. Real elbows are arcs either way.

## Line number and label

A pipe of at least 1 m shows its line number, nominal size and schedule: "CW-001 · NPS 8 SCH 40" on the canvas, and the
same text beside the pipe in the DXF, up to 100 mm high, in rows with the texts of steel and tray that share its line in
plan. The size and the schedule come from the catalogue record or the properties of the pipe and change with them.

The line number belongs to the whole line. It is given in **To model**, *Line number (optional)*, for all pipes made
there, or later in the properties of a pipe or a fitting, for its line or for all selected lines. The fittings follow it,
it names the layer in the DXF and the group in the RVM tree, and undo takes it back. A pipe without one shows size and
schedule only. The command is `SET_LINE_NUMBER`; the rules are `core/engineering/line-number.js` and
`geometry/line-label-placement.js`.

## Auto tee

A tee belongs where the end of one run lies on another run that goes straight on. That run needs no point of its own
there. Select the run, the branch or nothing, then Convert, Auto tee; in 3D Edit it is one of the commands that Find
offers. It takes the one tee of the catalogue that fits both sizes and the schedule of the run, with ends for welding
unless the piping class or the project defaults (Tee end type) name another type.

The tee keeps the lengths of the catalogue. Nothing is placed where it does not fit, and the status line says why: a
branch that is not at 90°, a run that turns there, more than three pipes, a larger branch, a pipe that is too short, or
no match in the catalogue. The catalogue has no diameter for the branch: an equal tee takes that of its run, a reducing
tee that of the branch pipe, or of its nominal size.

`editor/tee-joint.js` finds the place and `core/engineering/tee-fit.js` checks it.

## Overlays

An overlay is a layer of marks that explain the model. A mark is not a part: it has no weight and no clash. Support
symbols are the first overlay: rest, guide, line stop, anchor, spring, and a sign where the direction is not known.

- **On screen:** a switch in the display menu, the same in Smart 2D Model and 3D Edit. The body of a support, such as a
  shoe, is a part and stays.
- **In the RVM file:** the group `Overlays/Support symbols/Rest` and so on, so one click in the review program hides
  them. The ATT file says what each one holds, in which direction, with its gap, load and stiffness. A support without a
  body of its own, such as a plain rest, shows only here. On an insulated line the marks stand outside the insulation.

To add an overlay for other objects, add one entry to `OVERLAYS` in `core/overlays/index.js`. It names the objects it
applies to and a function that turns one object into marks. The switches, the drawing on the canvas, the box in the
export window, and the group and properties in the files follow from that entry.

## Cable tray

Cable tray uses the member tools of steel: draw from point to point or upright, move, stretch, copy, cut back, and
**To model** from drawing lines. The line is the middle of the underside unless another point is chosen.

- Sizes are generic (`data/catalogue/tray-catalogue.js`): width 100 to 750 mm, side height 50 or 100 mm.
- Weight is worked out from a plain base and two sides at 7850 kg/m³. Perforation, lids, couplers and brackets are not
  included.
- The DXF export draws trays like steel, on a layer of their own: see [Steel members](STEEL_MEMBERS.md#dxf).
- Trays have their own table in the material list. They are never counted as steel, and are left out of the IFC and
  analysis exports. Steel and tray are not cut back to each other.
- Bends, tees and ladders are not modelled: at a corner the two straight trays meet on their centre lines.
