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

**Navisworks XML.** Under *Tag labels and Navisworks XML*. Tags only, each with text, severity, status, point, camera and
date. The format has one text for each tag, so saved views and further comments are only in the review file.

Code: `stage/review/` (items, file, report, storage) and `stage/ui/JsonViewerReview*.js`. File format: `3dv-review/v1`.
Checks: `tests/viewer3d-json-review.test.mjs`, and the cases `review` and `kept` of `tests/uxml/browser-check.mjs`.
