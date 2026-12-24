# Saved views, tags and review reports

The **Review** tab on the right holds the items of a review. An item is a **saved view**, or a **tag**: a saved view with a
marker on the model. Each item has a number, a title, a picture, a status and comments.

| To do this | Use |
| --- | --- |
| Save what you see | **Save view**, or `K`. Then type a title |
| Mark a point | **Create tag**, click the point, click where the label shall stand, write the text |
| Go through the items | **Previous** and **Next**, or `,` and `.`, or click an item |
| Answer | Open an item: status, comment, title. **Take view again** replaces its view and picture |
| See only some | **Show**: open items, or one status. Previous, Next and Report then use only these |
| Hand out a report | **Report** saves one HTML page with pictures and comments. It loads nothing and can be printed |
| Work with others | **Save review file**, and **Open review file** at the other end |

**What a view brings back.** Camera, projection, clipping, hidden and isolated parts, selection, colours and explode. Undo
takes back the hiding and clipping, **Prev View** the camera.

**Status.** New, Active, Approved or Resolved, as in Navisworks. New and Active count as open. Each change is kept in the
history of the item with name and time. The name is the one under **Your name**. It is not checked.

**Where it is kept.** In this browser on this computer, for exactly the file that was opened (by its SHA-256). Nothing is
uploaded, and the model itself is not kept: open the file again and its review comes back. Clearing the site data of the
browser deletes it, so save a review file of anything that matters. The panel says so when the browser keeps nothing.

**The next revision.** For another file with the same name the panel offers the review of the earlier one. Parts are found by
their name, because the ids in a model only count its items. A part that is no longer there is dropped from the view and
counted in the status line; a tag stays at its coordinates and says that its part is not in this model.

**Working together.** Opening a review file adds its items to those you have. Comments of both sides are kept. For title,
severity and view the later change counts. An item that you deleted comes back when the other file still has it. The file can
also be dropped on the viewer, alone or together with the model.

## Navisworks XML

**Import Navisworks XML** and **Export Navisworks XML** in the same tab, or drop the `.xml` on the viewer. In Navisworks the
file is the XML of the saved viewpoints. Both ways the file is checked against the rules of `nw-exchange-12.0.xsd`. The status
line says whether it follows them, and Diagnostics lists the differences. A file that differs is still read.

| | Import | Export |
| --- | --- | --- |
| Tag | text, point, mark, and the part, found by the box in the file | same |
| Viewpoint without a tag | becomes a saved view, also from folders | saved views |
| Comments | all, with name and time | all |
| Status | the latest one that is not New | the present one, on each comment |
| Camera | perspective and parallel | same |
| Clipping | an upright clip box | box and plane, both as a box |
| Severity | from the colour of the mark: amber is Warning, dark red High, all others Info | the same colours |

- Navisworks makes every mark pure red, so pure red is read as Info.
- When a file comes back, items are known by their guid: only new comments and another status are added. Titles and views stay.
- Hidden parts, colours and explode are not in the format. Clip planes, turned clip boxes, drawings and animations are not taken
  over, and tilted views are set upright. The status line counts them, and also tags that lie beside the open model.
- An imported item gets its picture when you open it for the first time.
- Lengths follow the units in the file. A file without units is taken to be in those of the model.

How the marks (`pos1`, `pos2`), focus distance and sizes are written was worked out from a file that Navisworks saved, with
perspective views and no clipping. For parallel views and clip boxes only the schema was at hand.

Code: `stage/review/` (items, file, report, storage, Navisworks) and `stage/ui/JsonViewerReview*.js`, `JsonViewerNavisActions.js`. File format: `3dv-review/v1`.
Checks: `tests/viewer3d-json-review.test.mjs`, `tests/viewer3d-json-navis.test.mjs`, and the cases `review`, `kept` and `navis` of `tests/uxml/browser-check.mjs`.
