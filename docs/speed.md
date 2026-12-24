# Speed on large models

How the 3D Json Viewer stays quick, for whoever changes it next.

| What | How | Where |
| --- | --- | --- |
| Drawing | The parts of one region are drawn as one block, so a frame takes tens of draw calls instead of one per part. The parts themselves stay as objects in `rootGroup`, which is not in the scene. Picking, lists, GLB and Hide work on them. | `StageDrawBatches.js`, `StagePartMerge.js` |
| Frames | Changes ask the frame loop for a frame. It draws once per screen refresh at most, and not at all at rest. While the view moves on a machine that cannot follow, it leaves out the smallest shapes first, then lowers the resolution. At rest the full picture is back after 0.2 s. | `StageFrameLoop.js` |
| Picking | A tree of boxes finds the parts along the ray. | `StagePartTree.js` |
| Component tree | The rows are plain data. Only the rows in view, and some above and below, are made. | `JsonViewerTreeRows.js`, `JsonViewerRowWindow.js`, `JsonViewerHierarchyTree.js` |
| Showing again | When a file is added or closed, or the quality of a branch changes, only the parts that differ are made. The others keep their place in the blocks. | `StagePartReuse.js` |
| Opening | Supports look up their node and pipe by place and line, instead of being compared with every one. | `JsonViewerUxmlSupports.js` |

**Rules to keep it so**

- After changing the colour, `visible`, `userData.seeThrough` or `userData.marked` of a part, call `touchStagePreviewBatches`. After moving
  parts, call `moveStagePreviewBatches` and `forgetPartTree`.
- Ask for a frame with `rendererState.frames.request()`. `requestStagePreviewRender` draws at once and is only for reading the picture.
- Take the box of a part from `partBox` or `shownPartBox`; measuring it again goes through all its points.
- The tree element does not hold all rows. Use `listedHierarchyRows` or `hierarchyRowsFrom`.

**Moving the view.** A turn, a shift or a zoom goes by what is under the pointer when it starts: the view turns around it, a shift keeps
hold of it, and a zoom goes to it. Over open space, what else is in view sets the pace.

**Measured** on a processor without a graphics card, with the benchmark model five times side by side (42,445 shapes, 24,155 tree
items), before and after: one step of a drag 483 and 17 ms, a selection 1,691 and 19 ms, a tree search 466 and 8 ms, opening 36 and 15 s.

Checks: `tests/viewer3d-json-speed.test.mjs` and the case `speed` of `tests/uxml/browser-check.mjs`. They count draw calls, frames and rows rather
than time, so they do not depend on the machine.
