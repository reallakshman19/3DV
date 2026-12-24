# Lists for Excel and see-through surroundings

## Lists

**Lists** in the toolbar (under **More** when the window is narrow) saves a CSV file of the open model:

| Button | One row for each | Holds |
| --- | --- | --- |
| Parts | pipe, fitting, valve, instrument and other part; supports have their own list | type, reference, line, branch, size, length, class, material, weight, centre |
| Supports | support | tag, type, description, restraints, gap, line, the part it stands on and its size, place |
| Lines | line | sizes, classes, metres of pipe, number of parts of each type, design conditions |

- **Only what is shown is listed.** Isolate a line, or draw the rest see-through, and the list is about that line. Hidden parts
  are not counted either. The status line says so. A clip box or plane does not change the lists.
- Sizes are DN. An outside diameter is turned into a DN where it is that of a standard pipe. Lengths and coordinates are in mm;
  E, N and U are the X, Y and Z of the model.
- Length is along the pipe: the arc for an elbow. A tee has two sizes and no length. *Straight pipe m* counts pipes only,
  *Length with fittings m* counts all parts but tees and olets.
- A cell is empty when neither the source nor the enrichment states the value. Rating, wall, weight and design conditions come
  from the masters in **E Work**: import them and run the enrichment first.
- The line number is the part of the branch name that is set in E Work, the same as in Color By. Lines without a number are told
  apart by their name. Parts on no line, such as steel, are only in the list of parts.
- Text that starts with `=`, `+`, `-` or `@`, such as an E3D reference, gets an apostrophe in front. Otherwise Excel would
  calculate with it: `=12/34` would become 0.35.

## See-through surroundings

Select what matters and press **See Thru** (key T, or *See through the rest* in the right-click menu). The selection stays solid,
everything else is drawn faintly. Press it again to end it, or select something else and press it to change what is solid.

- Clicks go through faint parts when something solid stands behind them. Box select takes solid parts only.
- It works with Color By, clipping, Undo and saved views, and shows in the pictures of a report. The Navisworks XML cannot hold it.
- The GLB file has the solid parts only.

Code: `stage/export/StageParts.js`, `StageLists.js`, `CsvText.js`, `stage/ui/JsonViewerListActions.js`, `stage/render/StagePreviewSeeThrough.js`.
Checks: `tests/viewer3d-json-lists.test.mjs` and the case `lists` of `tests/uxml/browser-check.mjs`.
