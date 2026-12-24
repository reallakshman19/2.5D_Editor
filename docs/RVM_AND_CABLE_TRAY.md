# RVM export and cable tray

## RVM and ATT

**Export → Export RVM** (Plant workspace) writes the finished solids of the model for Navisworks and other review
programs. It runs in the page; no server or second program is needed.

- One file with a top group for each discipline, or a ZIP with one RVM and ATT for each: Piping, Steel, Cable tray,
  Equipment, Supports, Civil and other (walls, slabs, placed objects).
- Straight pipes are solid cylinders of the outside diameter. Everything else is a closed mesh of its true shape.
- Every name is used once in a file. A part without a tag or mark gets its kind, size and a number, such as
  `Ball valve DN65 1`. Such numbers follow the order in the model, so they can change after an edit. `SOURCE_UID`
  in the ATT file is the lasting identity.
- The ATT file holds the properties: size, class, section, mark, material, start, end, length, and for steel and
  tray the weight.
- A part that cannot be written is named in the message after the export. Far from the origin (from about 10 km)
  positions are rounded, because the format stores 32-bit numbers; the message says by how much when it is more
  than 0.5 mm.

The bytes come from the writer of the 3DM project, copied unchanged into `vendor/3dm`. `SOURCE.json` there records the
commit and a hash for each file. To take a newer commit:

```bash
node tools/vendor-3dm-writer.mjs --source <3DM checkout>
```

`tests/rvm-read-back.mjs` is a separate reader, written from the file layout, that the tests use to compare every part.

## Cable tray

Cable tray uses the member tools of steel: draw from point to point or upright, move, stretch, copy, cut back, and
**To model** from drawing lines. The line is the middle of the underside unless another point is chosen.

- Sizes are generic (`data/catalogue/tray-catalogue.js`): width 100 to 750 mm, side height 50 or 100 mm.
- Weight is worked out from a plain base and two sides at 7850 kg/m³. Perforation, lids, couplers and brackets are not
  included.
- Trays have their own table in the material list. They are never counted as steel, and are left out of the IFC and
  analysis exports. Steel and tray are not cut back to each other.
- Bends, tees and ladders are not modelled: at a corner the two straight trays meet on their centre lines.
