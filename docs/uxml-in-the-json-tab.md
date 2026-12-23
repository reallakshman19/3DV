# UXML in the 3D Json Viewer tab

The tab opens three kinds of file and turns each into one UXML document. **Save UXML**, **UXML QA**, **Route** and
**Restraints** all use that document.

| You open | What is drawn | Where the UXML comes from |
| --- | --- | --- |
| `.uxml` | shapes made from the UXML | the file itself |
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

Supports in an RVM state neither type nor point, so they are listed as left out. Tried on two real E3D exports: all
shapes drawn, main lines in one connected route.

**Not in the UXML.** Items without two different end points, supports that touch no pipe, and restraint types the source
does not state (`UNKNOWN`). They are counted in Diagnostics and in UXML QA.

Checks: `tests/uxml/` (see `docs/handover/PLAN.md`).
