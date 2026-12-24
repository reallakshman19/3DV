# Measuring

**Measure** in the toolbar, or the key `M`, gives the way between two clicks: the distance, its parts E, N and U, and the distance
in plan. A mark under the pointer says what a click would take:

| Mark | On | Point |
| --- | --- | --- |
| End | pipes, elbows, flanges, reducers and other round parts | the middle of the end face |
| Centre line | the same, away from the ends | the point on the centre line under the pointer |
| Corner of the bend | elbows, away from the ends | where the two straight lines meet, as in the drawing |
| Centre | balls | the middle |
| Corner, Edge | steel, boxes and other flat parts | the corner, or the point on the edge |
| Surface | anything else, and with Shift or Alt held | the point on the surface |

The result names the two parts. With both points on straight pipes it also gives the way between the pipes, drawn in light blue:

- Side by side: how far the two centre lines are apart, also where one pipe ends before the other begins.
- Not side by side: the shortest way between the two centre lines.
- The free space between the walls, with the outside diameters it was made from. It is left out where the shortest way starts at
  the open end of a pipe. Insulation is not counted.

Pipes are drawn at their outside diameter, so a point on the surface is on the wall. An RVM has the real diameters. For a staged
JSON or a UXML see [Diameters](uxml-in-the-json-tab.md#diameters): DN 100 is drawn 114.3 mm wide.

What is hidden or clipped away is not taken. Measuring does not change the selection. The next click starts a new measurement, and
Esc ends Measure.

Code: `stage/render/StageSnapPoints.js` finds the point, `StageLineDistance.js` the way between two pipes,
`StagePreviewMeasureTool.js` shows them. The mark is an element of the page, so following the pointer draws no frames. Checks:
`tests/viewer3d-json-measure.test.mjs` and the case `measure` of `tests/uxml/browser-check.mjs`.
