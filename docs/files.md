# Several models at once

**Add model** in the toolbar shows another UXML (also `.uxml.gz` and `.uxmlz`), staged JSON or RVM file together with what is open, such as piping and steel.
Holding Shift while files are dropped on the viewer does the same. The buttons **Open** and dropping without Shift replace what is
open. Several files chosen or dropped together are opened together.

- An RVM takes its attribute text (.att or .txt) from the same choice. With several RVMs, each gets the text with its own name.
- Every file has a row of its own at the top of the component tree. The eye of that row hides the whole file, and the cross closes
  it. The first file stays: the others are placed in its unit, and the review belongs to it.
- Files in different units are put in the same scale. The status line says if a new file lies far from the others.
- Hide, Isolate, see-through, clipping, colours, Find, GLB and saved views work on all files. In Find, the attribute **File** goes
  by file.
- The Parts, Supports and Lines lists have a first column **File**. The same line number in two files gives two rows.
- Save UXML, UXML for CII, UXML QA, UXML Repair and the JSON exports are for one file: that of the selected item, or else the
  first.
- The review is kept for the first file. A view of a part in another file works again once that file is added, also in another
  session. Until then the status line says how many parts are missing.
- Undo starts anew when a file is added or closed.

**Limits.** The files must be drawn from the same origin; there is no moving or turning of a file. Values from the masters have to
be applied once more in E Work for a file that is added after the enrichment has been run.

## For whoever changes it

`stage/files/CombinedModel.js` makes one StageModel of all files, so the rest of the viewer sees one model. `model.files` says
which part came from which file. The first file keeps its ids; the ids of the others start with a mark made from the file name. A
shape of a file in another unit is made from the numbers of its own file and drawn at `primitive.fileScale`.
`stage/files/FileParts.js` gives what goes by file: the UXML documents, the parts, and `fileInHand`, the file that a button for
one file is about. When a file is added or closed, the parts of the others are not made again (`stage/render/StagePartReuse.js`):
next to a model of 42,445 shapes, adding a small file takes 0.7 instead of 4.4 seconds.

Checks: `tests/viewer3d-json-files.test.mjs` and the case `files` of `tests/uxml/browser-check.mjs`.
