# UXML in the 3D Json Viewer tab

The tab opens three kinds of file and turns each into one UXML document. **Save UXML**, **UXML for CII**,
**UXML QA**, **Route** and **Restraints** all use that document.

| You open | What is drawn | Where the UXML comes from |
| --- | --- | --- |
| `.uxml`, `.uxml.gz`, `.uxmlz` | shapes made from the UXML | the file itself |
| staged `.json` | shapes made from the UXML | the staged parts, after two corrections (below) |
| `.rvm` | the RVM's own shapes | the middle lines of the shapes in each pipe branch |

If no UXML can be made, the model is still shown, the UXML buttons are off, and Diagnostics gives the reason.

**Coordinates.** Always mm with Z up, stated in `header.axes` (`uxml-axes/1`, code in `vendor/uxml-axes`). Staged JSON
made from InputXML does not say which way is up, so no UXML is made from it.

**Corrections to staged JSON.** A generated pipe that lies exactly in a part of the same branch, such as an inline
instrument, is dropped. A pipe without a bore gets the bore of the part it touches (`BORE_SOURCE`).

**Repairs.** Joins, tee legs and olet legs on which two references in the source agree are applied on opening and
recorded in `header.topologyRepair` (`userApproved: false`, `statedBySource`). Gaps up to 7 mm and supports up to
0.5 mm beside a pipe are only listed in **UXML Repair**; each needs your choice. Repair works for a staged JSON
opened in this session.

**RVM.** An RVM holds shapes and names, no route. Pipes, elbows, tees, olets, valves, flanges and reducers are
recognised by the names AVEVA writes (`ELBOW 1 of BRANCH /...`). Ends closer than 0.5 mm become one point, because
RVM numbers are rounded; the largest such move is in `header.joinedEnds`. Four rules come from real E3D exports:

- An elbow written twice counts once.
- A gasket is an empty item. It is placed in the gap, at most 10 mm, between the two faces it lies between. At an open
  end there is no second face, so it is left out.
- A part named only by its tag, such as a valve, is `RIGID`, and only when an end meets another part. A tagged item that
  lies on a pipe, as support discs do, is not part of the route.
- Flanges, valves and gaskets get the diameter of the pipe they are joined to, not that of their rim.

Supports in an RVM state neither type nor point, so without the attribute text they are listed as left out. Tried on
two real E3D exports: all shapes drawn, main lines in one connected route.

**RVM with its attribute text (ATT).** Choose the `.rvm` and its `.att` or `.txt` together in **Open RVM**, or add the
text later with the same button. Items are matched by name. The text gives types, classes, references and all other
attributes, and the supports with their kind and gap. A kind that the text does not say in clear words is kept as
written, not guessed. Points in the text are in the axes of the owner, and the owners above the pipes are often left out,
so the shift to the RVM is measured from the parts. When less than 90 % of the parts agree, the points are not used and
Diagnostics says so (`ATTRIBUTE_POINTS_NOT_USED`). Tried on two real pairs: at least 99.6 % of the items matched, and all supports
of the smaller one lay within 0.01 mm of their pipe.

**Direction in an RVM.** A shape does not say which way its line flows. With the text, each part runs from its stated
`APOS` to its `LPOS`, and the pipes follow. Without the text the order of the parts in the branch decides.

**Values on each part.** `rawAttributes` holds what the source states for the part, its branch or its line: `MATERIAL`,
`PIPING-CLASS`, `INSULATION-SPEC` and `INSULATION-THICKNESS` (mm), and the design values under their own names and in their own
words (`DESTEMP`, `DESPRESS`, `TESTPRESS`, ...), because the source states no unit for them. A missing bore is taken from the
branch that leaves at a tee or olet, or from the part it touches; `meta.boreSource` says so. When two neighbours differ it stays
empty. Wall thickness and weight are never filled in.

**Supports.** The kind comes from the field for it, else from the type words and the description; the gap from its field or from
words such as `5mm GAP`. When field and description name different kinds, the field is kept and Diagnostics counts it.

**Unknown parts.** An item in a branch whose type is not known is kept as `RIGID` between its two ends, or counted when it has none.

**UXML for CII** saves the same route in the `piping-adapter/v1` form, which UXML to CII reads: every part has its own end
points, ports name the part they meet, and pipes run up to the corner of an elbow. That converter does not place rigid parts
or instruments and does not write eccentric reducers, and it asks for wall thickness, weights and material, which the source
files tried did not state for pipes. For 3DV and Iso Draw use **Save UXML**.

**Not in the UXML.** Items without two different end points, supports that touch no pipe, and restraint types the source
does not state (`UNKNOWN`). They are counted in Diagnostics and in UXML QA.

## Any version of UXML

The version of the schema does not stop a file. The viewer knows `uxml-topology-v1` and `v2.1`; of any other version, or a file without
one, it reads what looks the same. What it had to assume, convert or leave out is said on the screen, in the status line and in
Diagnostics (`UXML_READ_ANYWAY`). The code is `stage/uxml/UxmlReading.js`.

| In the file | What the viewer does |
| --- | --- |
| points as `[x, y, z]`, `"x y z"`, `position`, `pointMm`, or as plain attributes | reads them |
| segments that name nodes, ports or points instead of anchors | finds their ends (not in a v1 file) |
| parts without a segment | draws them straight between their two end points (not in a v1 file) |
| coordinates or pipe sizes in m, cm, inch or feet | converts them to mm |
| Y up | turns the model to Z up; the directions of supports stay as written |
| X up, left-handed, unknown unit, unknown or wrong axes, no axes in a file from an InputXML | reads the numbers as they are, as mm with Z up |
| entries that are not readable, segments without two ends | leaves them out and counts them |

**Save UXML** gives the text of such a file back as it was, so nothing is lost. **UXML for CII** is made from what was read, and lists the
assumptions in `header.readWith`. Check the model before you use sizes or coordinates of a file that was opened with warnings.

Only two things are refused: a text that is no UXML, and one that is cut short, because the part that is missing would not be seen.

## Packed UXML: `.uxml.gz` and `.uxmlz`

**Open UXML**, **Add model**, dropping files and the address (`?uxml=`) take both; **Save UXML.GZ** and **Save UXMLZ** write them. The
formats are those of the SteelSections converter. It unpacks and reads what is saved here, but its check for steel models refuses piping, packed
or not: the parts are no steel members.

| Form | What it is |
| --- | --- |
| `.uxml.gz`, also read as `.uxmlgz` | the UXML text as gzip |
| `.uxmlz` | a ZIP with `manifest.json` (`steel-sections/uxmlz-v1`) and the model as `model.uxml`, with its SHA-256 |

The text inside is the one Save UXML writes. The first bytes decide the form, not the name. A `.uxmlz` can hold drawings, quantities
and results as well. The viewer opens the model only, names the rest in Diagnostics, and does not put it in what it saves. A
package of another version, without a manifest, or changed after its manifest was made is opened with a warning. A file that is damaged,
cut short, locked, or longer than 512 MB unpacked is refused with the reason. SteelSections
opens models up to 64 MB; saving a longer one says so. The code is `stage/uxml/UxmlPackage.js`.

**Steel.** SteelSections writes steel as `uxml-topology-v2.1`, plain or packed. Members and cable trays are drawn as thin round bars along
their axis, with section, material, roll and mark in Properties. Connections, supports, grid and drawing sheets are not drawn. Save UXML
gives the text of such a file back unchanged (`stage/uxml/StructuralUxml.js`).

## Diameters

An RVM has shapes of its own. The shapes of a staged JSON or a UXML are made from its points and sizes, with the outside diameter
of each pipe:

1. the one the file states: `OUTSIDE_DIAMETER_MM` in a staged JSON, `diameter` of a segment in a UXML, or `odMm`, `branchOdMm`
   and `reducerSmallOdMm` of a pipe, elbow, tee or reducer;
2. else the one that belongs to the nominal size in ASME B36.10M: DN 100 is drawn 114.3 mm wide;
3. else the size as it stands, when it is no size of that table;
4. else 50 mm, for a part without any size.

A tee in the `piping-adapter/v1` form has a segment for its run only. Its branch is drawn from the points `CP` and `BP`, and left
out when the file does not state them.

Flanges, valves and gaskets are drawn in proportion to the pipe, not to a standard. What the viewer adds this way is for drawing
only: the UXML still says no outside diameter where the source states none. The table is in `stage/parser/PipeSizes.js`.

## Elbows of the piping form

A `piping-adapter/v1` file states an elbow by its two ends and its corner, without a segment, and its pipes run on to the corner.
The viewer draws and lists the elbow, and ends the pipes at it (`stage/uxml/PipingElbows.js`). The file keeps its own form: Save
UXML, UXML for CII and the drawn UXML route are as they were. A pipe that only stood for the way from an end to the corner is not
shown on its own.

## Parts named by an id code

Some programs give a part only an id code such as `route:0811cb79-...:seg:d1018202-...`. The viewer calls it by type, number and size
instead: *Pipe 2, DN 200*. The code stands in Properties as `UXML_NAME`, is the reference in the lists, and is found by Find. Lists, GLB
and the JSON downloads have the new names; the UXML keeps its own.

The numbers are counted anew each time, so another issue of the file may give them to other parts. Reviews are therefore saved with the
code and find the same part again. They show the name.

## Tools taken over from the two deleted tabs

- **Properties** show the size, centre and limits of the selection, and with two items the way and the clear gap between
  them. **Measure** gives E, N and U too, see [measure.md](measure.md). All in mm; E, N and U are the X, Y and Z of the model.
- **Right-click** an item for its menu: fit, show only this, hide, clip box, copy name or coordinates.
- **Keys**: press `?` for the list.
- **Views** from the four corners, and a **margin** on the clip box.
- **Color By** pipe size, piping class, design temperature or design pressure. The last two need enrichment (E Work).
- **GLB**, under More, saves the parts that are shown: metres, Y up, corner of the model at zero, names kept.
- **Find** also looks in the type, class and reference of an item, and by any attribute, see [find.md](find.md).

Checks: `tests/uxml/` (see `docs/handover/PLAN.md`).
