# Plan: make the 3D Json Viewer tab work on UXML, and repair RVM geometry

## Context

You asked that UXML becomes the only exchange format, that this tab stays while the other two retire, that it opens
UXML, staged JSON and RVM, and that the broken geometry from RVM files is explained and fixed.

**Why RVM geometry is broken.** Four separate faults, all reproduced with test files whose true sizes are known:

1. **Shapes missing.** The reader understands 6 of the 11 RVM shapes. Pyramids, rectangular bends, both dishes and
   lines are not drawn, and nothing says so.
2. **Shapes wrong.** Eccentric reducers are drawn straight, cut pipe ends square, and holes in plates are filled.
3. **The rest of the file lost.** At the first record it does not know (such as insulation), the reader stops. All that
   follows is missing, while the status says "generated successfully".
4. **No route.** PR #1's export looks for end points in attributes. An RVM has none, only shapes and names. So
   RVM → UXML fails with "No explicit piping route endpoints found".

**Why staged JSON is broken.** The program that writes it lays a second pipe through 53 inline instruments. The other
agent's report is right about this, and I reproduced it. It also leaves 866 of 982 pipes without a bore, although each
touches a part that states one. This tab draws 138 of 149 tee branches in the wrong direction.

**Result after this plan.** Each of the three file kinds becomes one UXML document, which feeds the view, the saved
file, the check and the repair. Steps 0 to 7 were run in a clone of the repo with the commands
written here. Not run: pushing, the import into PipeComponentData (Step 4) and the PR text (Step 7).

## Decisions you approve with this plan

1. **PR #1's commit is merged into our branch** (`claude/festive-brahmagupta-1slj1s`, draft PR #2). PR #1 itself is not
   merged or changed. If PR #2 is merged later, GitHub will show PR #1 as merged too.
2. **Repairs the source itself states are applied on opening:** 251 joins, tee legs and olet legs where two references
   agree. PR #1 left each to a tick box. Gaps and supports beside a pipe stay your choice.
3. **Staged JSON is corrected on opening:** generated pipes lying exactly in an instrument are dropped (53), and
   missing bores are taken from the touching part (866).
4. **The other two tabs are hidden, not deleted.** With them go PCF, STEP, raw Access/PDF/XML import and GLB export.
   XML code is listed in `docs/RETIRED.md` as to be retired; deleting it is a later step that needs your OK.
5. **Two browser tests of PR #1 are removed on our branch,** because they test the old one-by-one flow. Their scenarios
   move to `tests/uxml/browser-check.mjs`. Not carried over: clicking through PipeComponentData's own page (its import
   code is run instead) and fixed counts for the large model's review window.
6. **Staged JSON made from InputXML gets no UXML,** because it does not say which way is up. It is still shown, with
   the reason.
7. **Read access to `reallakshman19/PipeComponentData`** for this session, to run its real importer on our files.
8. **One exception in `tests/standalone-static.test.js`** for the UXML kit's own test file.

**About the generator:** `converters/rmss-attribute-parser.js` gets the fix, but nothing in 3DV calls that file. If your
staged JSON is written by a copy in another repo, that copy needs the same fix. Until then decision 3 covers it.

## Rules for the agent that executes this

- Do the steps in order. Do not skip a check. Do not improve or reformat the code in Appendix B.
- **Stop and ask the user** when: a check gives another result than "Expect"; `apply-plan.mjs` prints `NOTHING WRITTEN`;
  PR #1's head is not `2c8e163…`; a file with Y up turns up; or a restraint type is not in the kit's table.
- Never: merge a PR, push to another branch, force-push, delete or skip a test that is not named here, add a
  dependency, or edit the files in `vendor/uxml-axes/` and `vendor/graphic-mapping/`.
- Never put names, tags, references or coordinates from `data/tmp-verify-managed-stage.json` in code, commits, PR text
  or messages. `staged-overlay.png` shows such names: never commit it.
- Do not touch the Master Index workbook (the user said it is not needed).
- Start every command with `. /tmp/claude-0/s/101735719164/scratchpad/env.sh`, because the shell forgets variables.

## Step 0. Save the checkpoint and the evidence

First write the file with the settings. Put the two attribution lines your session gives for commits in `trailer.txt`
(use the Write tool; do not invent them).

```bash
S=/tmp/claude-0/s/101735719164/scratchpad; mkdir -p $S; cat > $S/env.sh <<'END'
export S=/tmp/claude-0/s/101735719164/scratchpad NODE_NO_WARNINGS=1 D=data/tmp-verify-managed-stage.json
export THREE_PACKAGE_ROOT=$S/vendor/package BRANCH=claude/festive-brahmagupta-1slj1s
export PR1=2c8e1632cde04d0e95fa228bfd4a0edc1bace531 BASE=1063589c0050a3949da47e9707b347489e4ce749
cd /home/user/3DV
apply(){ node tests/uxml/apply-plan.mjs docs/handover/PLAN.md . "$@"; }
save(){ [ -s $S/trailer.txt ] || { echo "write $S/trailer.txt first"; return 1; }; git add -A && { echo "$1"; echo; cat $S/trailer.txt; } | git commit -q -F - && git push -u origin $BRANCH; }
END
ls $S/zk/src/graphic-mapping $S/zs/uxml-schema $S/vendor/package/build/three.module.js | tail -12
```

If the kits are gone (new container), ask the user to attach `graphic-mapping-protocol-kit.zip` and `uxml-schema.zip`
again and unpack them to `$S/zk` and `$S/zs`. If three.js is gone:
`cd $S && mkdir -p vendor && cd vendor && npm pack three@0.160.1 && tar xzf three-0.160.1.tgz`.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; git status --short; git log --oneline -1 | cat
mkdir -p docs/handover/evidence tests/uxml vendor/uxml-axes vendor/graphic-mapping
cp /root/.claude/plans/dreamy-tinkering-puzzle-of-e8e64dc1-6986-5cd8-8bec-76ae6a4b368f.md docs/handover/PLAN.md
node -e 'const m=require("fs").readFileSync("docs/handover/PLAN.md","utf8").match(/```js\n\/\/ TOOL: apply-plan\.mjs\n([\s\S]*?)\n```/);require("fs").writeFileSync("tests/uxml/apply-plan.mjs",m[1]+"\n")'
apply make-rvm.mjs shape-check.mjs bench-rvm.mjs staged-roundtrip.mjs uxml-cases.mjs import-check.mjs generator-replay.mjs browser-check.mjs retire-list.mjs three-path.mjs repo-tests.mjs privacy-check.mjs overlay.mjs tests/standalone-static.test.js
node tests/uxml/make-rvm.mjs tests/uxml
cp $S/zs/uxml-schema/{uxml-axes.mjs,uxml-axes.test.mjs,uxml-axes.cases.json,uxml-axes-1.schema.json} vendor/uxml-axes/
cp $S/zk/src/graphic-mapping/*.js vendor/graphic-mapping/
for f in bench-rvm staged-roundtrip uxml-cases shape-check generator-replay repo-tests; do [ -f $S/final/$f.txt ] && cp $S/final/$f.txt docs/handover/evidence/rehearsal-$f.txt; done
[ -f $S/u/all.png ] && cp $S/u/all.png docs/handover/evidence/before-all-shapes.png && cp $S/u/insu.png docs/handover/evidence/before-extra-record.png
cat > docs/handover/README.md <<'END'
# Handover: UXML in the 3D Json Viewer tab

- [PLAN.md](PLAN.md): the plan. Appendix A is the handover: findings, results, rules, open points. Appendix B is the code.
- [evidence/](evidence/): output of the checks. `rehearsal-*` was made before the plan was approved, `after-*` after it was carried out.
- `tests/uxml/`: the checks themselves. Each file says at its top what it does and which arguments it takes.
END
(cd vendor/uxml-axes && sha256sum *) ; (cd vendor/graphic-mapping && sha256sum * | cut -c1-8 | tr '\n' ' '); echo
node tests/uxml/privacy-check.mjs $D docs/handover tests/uxml
(cd vendor/uxml-axes && node --test uxml-axes.test.mjs | grep -E "(pass|fail) [0-9]"); node tests/uxml/repo-tests.mjs
```

**Expect:** the first line empty and head `7dd507d`; 14 × `written`; the four `uxml-axes` sums and eight prefixes of A7;
`PASS … files hold no names`; `pass 9`, `fail 0`; `67 test files, 8 fail` with the 8 names of A6.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; save "Save the UXML plan, handover, kits and checks"
```

## Step 1. Bring in PR #1

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; git fetch -q origin dot/3dv-json-viewer-uxml-export; git rev-parse FETCH_HEAD
```

**Expect:** `2c8e1632cde04d0e95fa228bfd4a0edc1bace531`. Anything else: stop and ask.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; git merge --no-commit --no-ff $PR1
git checkout HEAD -- stage/ui/JsonViewerShell.js stage/ui/JsonViewerInteractionController.js tabs/viewer3d-json-tab-renderer.js tabs/viewer3d-json-tab-tools.css
git diff $BASE $PR1 -- tabs/viewer3d-json-tab-tools.css | grep '^+' | grep -v '^+++' | cut -c2- >> tabs/viewer3d-json-tab-tools.css
echo "unmerged: $(git diff --name-only --diff-filter=U | wc -l)"; git diff --cached --stat | tail -1; grep -c "json-viewer-uxml" tabs/viewer3d-json-tab-tools.css
```

**Expect:** git reports conflicts in `JsonViewerShell.js` and `viewer3d-json-tab-tools.css`, then `unmerged: 0` and a count
above 0. Our four files are kept on purpose: Step 5 adds PR #1's buttons in our layout. From here until Step 5
`tests/viewer3d-json-tab-shell.test.js` fails; that is expected.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; save "Merge the UXML export of PR #1 into this branch"
```

## Step 2. Draw every RVM shape, and never stop at an unknown record

New `stage/render/StageNativeShapes.js` builds the missing and the wrong shapes. The decoder
(`RvmPrimitiveParamsDecoder.js`) gets codes 1, 3, 5, 6 and 10. The reader (`RvmWideRecordReader.js`) steps over unknown
records by their own stated length and counts them. Three tests used code 1 as an example of "not supported"; they now use
code 12, and check that a pyramid is read.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh
apply stage/render/StageNativeShapes.js stage/parser/RvmPrimitiveParamsDecoder.js stage/parser/RvmStageModelEmitter.js stage/contracts/StageConstants.js stage/contracts/StageRenderRecipes.js stage/render/StageRenderPlan.js stage/render/StagePreviewGeometry.js stage/parser/RvmWideRecordReader.js tests/rvm-primitive-payload-decoder.test.js tests/rvm-facet-group-payload-decoder.test.js tests/viewer3d-json-rvm-evidence-ui-summary.test.js
node --import ./tests/uxml/three-path.mjs tests/uxml/shape-check.mjs "$PWD" "$PWD/tests/uxml"; node tests/uxml/repo-tests.mjs
```

**Expect:** 11 × `written`; 14 shape lines and 2 file lines, all `PASS`, `stepped over {"INSU":1}`, `all passed`;
then `68 test files, 9 fail`: the 8 of A6 plus the shell test.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; save "Draw all RVM shapes and step over unknown records"
```

## Step 3. One UXML document for RVM, staged JSON and UXML

New folder `stage/uxml/`: `UxmlFile.js` reads and writes the file, `UxmlDocument.js` builds and checks the document on
top of PR #1's `buildJsonViewerUxml`, `RvmRoute.js` finds the route in RVM shapes, `StagedRoute.js` corrects staged JSON,
`UxmlToStagedTree.js` turns a document back into shapes, and `UxmlPipeline.js` ties them together.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh
apply stage/uxml/RvmRoute.js stage/uxml/UxmlFile.js stage/uxml/UxmlDocument.js stage/uxml/StagedRoute.js stage/uxml/UxmlToStagedTree.js stage/uxml/UxmlPipeline.js stage/export/JsonViewerUxmlGeometry.js stage/export/JsonViewerUxmlExport.js stage/parser/AttManagedHierarchyToStageModel.js
node tests/uxml/bench-rvm.mjs "$PWD" $D > $S/a1.txt 2>&1 & node tests/uxml/staged-roundtrip.mjs "$PWD" $D > $S/a2.txt 2>&1 & wait; cat $S/a1.txt $S/a2.txt
node tests/uxml/uxml-cases.mjs "$PWD" $D tests/uxml/known.rvm
```

**Expect:** 9 × `written`. RVM: only columns with "right" or "no ends, as in the source", `worst end error mm 0.1820`,
`segments: 3509`, `groups: 18`, `noOd: 0`. Staged JSON: `stated repairs 251 groups 25 segments 4064 supports 739`,
`same text when written again true check notes 0`, `nodes 4831 4831 primitives 8341 8489`, and only the four `TEE`/`OLET`
differences. Cases: 16 × `PASS`, `all passed`. Times differ per machine.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; save "Build one UXML document from RVM, staged JSON and UXML"
```

## Step 4. Fix the generator, and try the real importer

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; apply converters/rmss-attribute-parser.js; node tests/uxml/generator-replay.mjs "$PWD" $D
```

**Expect:** benchmark `generatedPipes: 982, throughParts: 53`; generator now `929` and `0`; `pipes gone 53 pipes new 0 same
pipes as the rule in 3DV true`.

Then call the tool `mcp__claude-code-remote__add_repo` with owner `reallakshman19`, repo `PipeComponentData`, access `read`.
Clone as it tells you, into `$S/pcd`, and:

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; git -C $S/pcd fetch -q origin 0c8286503a6556103a548d23ead3539733cdd904; git -C $S/pcd checkout -q 0c8286503a6556103a548d23ead3539733cdd904
node tests/uxml/import-check.mjs "$PWD" $D tests/uxml/known.rvm $S/pcd | tee docs/handover/evidence/after-import-check.txt
PIPECOMPONENTDATA_CHECKOUT=$S/pcd node --test tests/viewer3d-json-uxml-export.test.mjs | grep -E "^not ok|(pass|fail|skipped) [0-9]"
```

**Expect:** two `PASS` lines (4064 and 9 segments, 0 points lost), then `pass 28`, `fail 0`. **This is the one check that
could not be rehearsed.** If a line says `FAIL`: do not change the file format and do not add a second one. Keep the
output, go on with Step 5, and put the failure first in the PR text and in your closing message, as a question. If access is
refused, say that the import is untested here; the CI run of Step 7 also does it.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; node tests/uxml/privacy-check.mjs $D docs/handover && save "Stop the staged JSON generator from laying pipes through parts"
```

## Step 5. The tab: open, save, check, repair, route and restraints

"Open Stage JSON" becomes **Open UXML / Staged JSON**. A new **UXML** group holds **Save UXML**, **UXML QA**,
**UXML Repair**, **Route** and **Restraints**. The tab opens first; the other two are hidden. The other tools of the tab
are not touched, because they still work on the same stage model.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh
apply stage/worker/StageWorkerRuntime.js stage/ui/JsonViewerUxmlActions.js stage/ui/JsonViewerUxmlRepairDialog.js stage/render/StageUxmlOverlay.js stage/ui/JsonViewerInteractionController.js stage/ui/JsonViewerShell.js tabs/viewer3d-json-tab-renderer.js core/app-standalone-runtime.js config/tab-visibility.json tests/viewer3d-json-tab-shell.test.js
node tests/uxml/browser-check.mjs . $D tests/uxml/known.rvm $S/pics; node tests/uxml/repo-tests.mjs
```

**Expect:** 10 × `written`; 19 × `PASS`, no `FAIL`, `all passed` (about 35 seconds); then `68 test files, 8 fail`, the 8 of A6.
Look at `$S/pics/rvm-route.png` (Read tool): the pink line must run through the middle of the pipe, the bend and the tee.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; cp $S/pics/rvm-route.png docs/handover/evidence/after-rvm-route.png; save "Open, save, check and repair UXML in the 3D Json Viewer tab"
```

## Step 6. Tests in CI, documents and the retirement list

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh
git rm -q tests/viewer3d-json-uxml-browser.mjs tests/viewer3d-json-uxml-large-review-browser.mjs
apply package.json .github/workflows/uxml-export-check.yml docs/uxml-in-the-json-tab.md docs/3d-json-viewer-uxml-export.md README.md
node tests/uxml/retire-list.mjs . > docs/RETIRED.md; sed -n '/^| All/,/^| XML/p' docs/RETIRED.md; npm test 2>&1 | grep -E "passed|Error|(pass|fail|skipped) [0-9]"
node tests/uxml/privacy-check.mjs $D docs/uxml-in-the-json-tab.md docs/RETIRED.md docs/handover
```

**Expect:** 5 × `written`; `XML code … 155 files`; `Standalone static validation passed`, `pass 23`, `fail 0`, `skipped 5` (they
need PipeComponentData); `PASS`.

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; save "Run the UXML checks in CI and list what is to be retired"
```

If the push is refused because of the workflow file: `git checkout HEAD~1 -- .github/workflows/uxml-export-check.yml`, amend
this one unpushed commit, push, and tell the user that the CI file still runs PR #1's removed tests and needs their hand.

## Step 7. Final verification and PR text

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; E=docs/handover/evidence
node tests/uxml/bench-rvm.mjs "$PWD" $D > $E/after-bench-rvm.txt 2>&1 & node tests/uxml/staged-roundtrip.mjs "$PWD" $D > $E/after-staged-roundtrip.txt 2>&1 & node tests/uxml/uxml-cases.mjs "$PWD" $D tests/uxml/known.rvm > $E/after-uxml-cases.txt 2>&1 & wait
node --import ./tests/uxml/three-path.mjs tests/uxml/shape-check.mjs "$PWD" "$PWD/tests/uxml" > $E/after-shape-check.txt 2>&1; node tests/uxml/generator-replay.mjs "$PWD" $D > $E/after-generator-replay.txt 2>&1; node tests/uxml/repo-tests.mjs > $E/after-repo-tests.txt
node tests/uxml/browser-check.mjs . $D tests/uxml/known.rvm $S/pics > $E/after-browser-check.txt 2>&1
grep -h -E "FAIL|FAILED|all passed|groups|fail$" $E/after-*.txt | cut -c1-160; node tests/uxml/privacy-check.mjs $D docs/handover
```

**Expect:** the numbers of Steps 2 to 5 again, no `FAIL` line, `PASS`. Then `save "Save the results of the UXML checks"`.

Update the text of draft PR #2 (keep it a draft, keep its existing text and its closing lines):

```bash
. /tmp/claude-0/s/101735719164/scratchpad/env.sh; gh api repos/reallakshman19/3dv/pulls/2 --jq .body > $S/pr.md; tail -5 $S/pr.md
```

Insert the text below above the closing lines with the Edit tool, correct any number that came out differently, then run
`gh api -X PATCH repos/reallakshman19/3dv/pulls/2 -F body=@$S/pr.md --jq .html_url`.

> **UXML in the 3D Json Viewer tab.** The tab now opens UXML, staged JSON and RVM, and works from one UXML document. It
> draws all 11 RVM shapes, steps over unknown records, and finds the pipe route in RVM shapes. Staged JSON no longer gets
> pipes through instruments. The other two tabs are hidden; XML code is listed in `docs/RETIRED.md`. Includes the commit of
> PR #1. Not proven: a real plant RVM. Eight older tests still fail as before. Plan, findings and results: `docs/handover/`.

Check CI once with `gh api repos/reallakshman19/3dv/commits/$(git rev-parse HEAD)/check-runs --jq '.check_runs[]|.name+" "+(.conclusion//.status)'`.
Do not wait in a loop. Tell the user what is done, what failed, and what is open (A8), and ask whether to watch the PR.

## Not part of this plan

Deleting XML code or the two tabs. Moving the 8 XML-folder files this tab still uses. Closing the 4 small gaps. Supports
from an RVM. The offset olets and overlapping flanges that are already wrong in the source (A5).

# Appendix A: Handover

Checkpoint of 2026-12-23. Everything needed to go on without the earlier conversation.

## A1. State

- Repo `reallakshman19/3dv`, branch `claude/festive-brahmagupta-1slj1s`, head `7dd507d`, clean. Draft PR #2 is open from it;
  it holds earlier work on this tab (audit fixes, camera tools, selection, colours and data). Do not open another PR.
- PR #1 (`dot/3dv-json-viewer-uxml-export`, head `2c8e163`) was written by another agent. Never push to it.
- Nothing of this plan is in the repo yet. The whole plan was run once in a scratch clone.

## A2. What the user asked, in their words

- "XML will be retired. (make is to be retired in repo). we will work on UXML only further. Even staggedJson should work
  via UXML. Also check for the reason for broken geomertry export from RVM file (i.e, RVM-> UXML) … This tab will remain
  other tabs will retire. This should support UXML, staggedjson,RVM"
- "don't look after converer, see the raw geometry generated"
- "This plan will be executed by low thinking agent and hence make it elaborate. share you memory dump as checkpoint in a
  file, save all the evidences. include these as appendix A: handover"
- They passed on another agent's report on the generator (A5), and earlier said "No need to update master index".
- Standing rule: "Ask before merging, deploying, releasing, sending anything externally, or changing solver defaults."

## A3. Rules from the two kits

- **uxml-axes:** copy the four files unedited. Points are `{x,y,z}` in mm, Z up, with the block `header.axes`. Restraint rows:
  REST global Z one-way; GUIDE pipe lateral; LINESTOP pipe axial; ANCHOR global; SPRING global Z; anything else is kept as
  `UNKNOWN`. Only a host the source states is `EXACT_SOURCE`; others are `TOPOLOGY_INFERRED`. A file without the axes block is
  read as Z up with a warning. Stop and ask if saved files with Y up exist, a source does not say which way is up, or a
  restraint type is not in the table.
- "Public test models only: WT01, BM2, EF-05, RMS-BLOW-1 and GOLDEN-30." Keep client names out of code, commits, messages.
- **graphic-mapping:** use `compileSupportGraphicIR` and `buildThreeObjectsFromGraphicIR`. Do not use `model-bridge.js` for
  staged JSON: it treats everything that is not UXML as Y up. The kit's test needs three.js and is not copied; it passed
  with the vendored files.

## A4. Findings before the change

| Nr | Checked | Result |
| --- | --- | --- |
| E1 | 14 test shapes of known size | 5 kinds not drawn (pyramid, rectangular bend, two dishes, line); eccentric reducer straight; cut end square; plate with hole 2000 cm² instead of 1200 |
| E2 | same file with one unknown record | reader stops there, all later shapes lost, status still "generated successfully" |
| E3 | RVM → UXML with PR #1 | "Stage needs explicit source.axes.up"; with an axis given "No explicit piping route endpoints found" |
| E4 | end points taken from RVM shapes | possible: 0.0001 mm off near the origin, joints up to 0.374 mm apart at plant coordinates (RVM numbers are 32-bit) |
| E5 | staged benchmark, 276 branches | 151 tees and 65 olets, each named by the branch that leaves it; tab drew the tee leg right in 11 of 149; 368 elbows up to 18.5 mm off the true arc; 131 items without length; 866 of 982 pipes without bore |
| E6 | PR #1 export of it | 4,095 points, 3,912 segments, 236 separate groups, no OD, no restraint; 661 faults against the axes contract |
| E7 | PR #1 repair rules on it | can be applied: joins 46/46, tee legs 148/149, olet legs 47/65 and 10 more that keep a support, supports 39/47, gaps 0/4 |
| E8 | code in the repo | this tab uses 125 files after the change; 196 only by the other two tabs; 436 reached by no tab; 155 XML files, 8 of them used by this tab |

## A5. The other agent's report, checked

The report and its replay script came as a zip from the user (sha256 `e9af9fb6…`). It quotes real names, so it is not saved
in the repo. I ran the generator myself on text rebuilt from the benchmark; the original attribute file does not exist here.

| Claim | My check |
| --- | --- |
| Generator lays pipes through 53 inline instruments | **Confirmed.** Fixed in Step 4; 53 pipes gone, none new, no part moved |
| Gaps up to 1 mm are skipped without a word (`PIPE_ROUTE_GAP_MM`) | **Confirmed in the code.** Not "repaired": the points really differ. The tab now lists them: 4 pairs, 0.001, 0.179, 3.000 and 3.205 mm |
| Branches are routed one by one, so tee and olet connections are lost | **Confirmed.** Solved in the UXML from the references, not in the generator |
| 5 olets sit 1,500 mm off, 2 flange pairs 62.5 mm apart, already in the source | 5 olets over 1 m off confirmed; flanges not checked by me. Cause unknown; needs the plant model |
| Same data in another repo's file | Not checked |

The generator option `routeThroughInstEnabled` also removes the 53, but would route every instrument, gauges at a pipe end
too. The fix instead drops only a generated pipe whose two ends equal those of a real part (0.01 mm).

## A6. Results of the new code (rehearsal)

| Check | Result |
| --- | --- |
| Shapes | 14 of 14 right in size and surface; with an unknown record nothing lost |
| RVM made from the benchmark (3,908 shapes) | every end, tee and olet right, worst 0.182 mm; 3,509 segments, 18 groups, all with OD; 66 items have no length in the source either |
| Staged JSON | 251 stated repairs, 236 → 25 groups, 4,064 segments, 739 supports; saved, opened and saved again gives the same text |
| Restraints | REST 563, GUIDE 126, LINESTOP 45, not stated 389; 696 drawn |
| Generator | 982 → 929 pipes, 53 → 0 through parts |
| Browser | 19 of 19; benchmark shown in 6.5 to 9 s including the density dialog |
| Repo tests | 8 fail before and after, no other: `stage-code4-elbow-source-guards`, `viewer-enriched-selection-contract`, `viewer3d-json-preview-controls`, `viewer3d-json-preview-picking`, `viewer3d-json-render-plan-shell`, `viewer3d-json-rvm-dry-run`, `viewer3d-json-rvm-ui-source-guards`, `viewer3d-json-stage-preview-renderer` |

Of the 25 groups, 3 tee legs and 8 olet legs cannot be recovered from what the source states.

## A7. Kit file sums (sha256)

`uxml-axes.mjs` 37aafc84…, `uxml-axes.cases.json` b3401ce1…, `uxml-axes.test.mjs` a6744844…, `uxml-axes-1.schema.json` 7059c2d8….
Graphic mapping in alphabetical order: 1d5633c8 d54041ed 970a83f8 b8a4f4d7 e9887982 5d7bd2e3 2a9c3b9f bf28a3a4.

## A8. Open points to tell the user

1. **No real `.rvm` was available.** Shape layouts, names such as `ELBOW 1 of BRANCH …` and insulation records are tested on
   files made here. Ask for one real file that may be shared.
2. The import into PipeComponentData is unproven until Step 4 or CI has run.
3. Which copy of the generator writes the user's staged JSON is unknown; 3DV does not call its own.
4. The offset olets and flange overlaps need the plant model.
5. An RVM states no support type and no restraint; those must come from another file.
6. `branch-process-resolver.js` gives 0 for wall and corrosion when no pipe class matches. Seen, not changed.

## A9. Facts worth knowing

- An RVM made by AVEVA has matrices scaled by 0.001, so the reader gives metres; the route code converts to mm.
- Parameters per code: 1 bottom x, y, top x, y, offset x, y, height; 3 inner, outer radius, height, angle; 5 and 6 radius,
  height; 7 bottom, top radius, height, offset x, y, four end angles; 10 start, end; 11 polygons with holes.
- Staged JSON tees can be entered by their branch. The centre is the point all three legs share, never the middle of
  APOS and LPOS.
- The document keeps its own source record (`sources[0].items`), so a repair rebuilds from the source, never from the view.
- Workers have no DOMParser, so `UxmlFile.js` has its own reader.
- `core/app-standalone-runtime.js` must keep the ids of all three tabs, or the static test fails.
- Unzipped or downloaded material stays in `$S`; the repo has no `node_modules` and no `.gitignore`.

## A10. Mistakes already made, not to repeat

- Matching branches by "name ends in /B1" also catches parts named after their branch. Typed names decide first.
- Rebuilding UXML from the drawn model instead of its source record gave 79 groups instead of 25.
- Matching every support against every anchor took minutes; use sets.
- Marking automatic repairs `userApproved: true` was wrong; the header now says `false` and `statedBySource`.

## A11. PR #1's browser scenarios and where they are now

| PR #1 | `tests/uxml/browser-check.mjs` |
| --- | --- |
| buttons off without a model; export and QA downloads | staged and repair cases |
| axis question for InputXML-made staged JSON | shown without UXML, with the reason |
| exact join, overlap tick box | applied on opening, one check |
| gap: 7 mm default and limit, 5 mm excludes, more refused, own choice, reset | same, one check each for choice and reset |
| support location, 0.5 mm limit, reference markers | same |
| tee and olet tick boxes | shown as ticked and fixed |
| group review window, blocked olet, nothing changed | same |
| importer code | `tests/uxml/import-check.mjs` |
| protected overlap with an attachment | the pipe is dropped on opening |

# Appendix B: Code

Do not copy these blocks by hand. `apply-plan.mjs` writes them, and writes nothing if one does not fit.

<!--CODE-START-->
```js
// FILE: stage/render/StageNativeShapes.js
import * as THREE from 'three';

// Shapes built in the primitive's own frame from its decoded sizes. The caller places them with the native matrix.
const SIDES = 24;
const ring = (fn, count = SIDES) => Array.from({ length: count }, (_, i) => new THREE.Vector3(...fn((2 * Math.PI * i) / count)));

export function nativeShapeObject(code, params, matrix, color) {
  if (Number(code) === 10) {
    const points = [new THREE.Vector3(params.startX, 0, 0), new THREE.Vector3(params.endX, 0, 0)];
    const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color }));
    line.applyMatrix4(matrix);
    return line;
  }
  const geometry = nativeShapeGeometry(Number(code), params);
  if (!geometry) return null;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }));
  mesh.applyMatrix4(matrix);
  return mesh;
}

export function nativeShapeGeometry(code, p) {
  if (code === 1) return pyramid(p);
  if (code === 3) return rectangularTorus(p);
  if (code === 5) return ellipticalDish(p);
  if (code === 6) return sphericalDish(p);
  if (code === 7) return snoutGeometry(p);
  return null;
}

// Offset is the shift of the top centre against the bottom centre, half of it on each side of the origin.
// Shears are the angles, in radians, by which the end faces are tilted.
export function snoutGeometry(p) {
  const face = (radius, z, side, shearX, shearY) => ring((t) => {
    const x = radius * Math.cos(t), y = radius * Math.sin(t);
    return [x + (side * (p.offsetX || 0)) / 2, y + (side * (p.offsetY || 0)) / 2, z + x * Math.tan(shearX || 0) + y * Math.tan(shearY || 0)];
  });
  return loft([face(p.radiusBottom, -p.height / 2, -1, p.bottomShearX, p.bottomShearY), face(p.radiusTop, p.height / 2, 1, p.topShearX, p.topShearY)]);
}

function pyramid(p) {
  const face = (sx, sy, side) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => new THREE.Vector3((i * sx + side * p.offsetX) / 2, (j * sy + side * p.offsetY) / 2, (side * p.height) / 2));
  return loft([face(p.bottomX, p.bottomY, -1), face(p.topX, p.topY, 1)]);
}

function rectangularTorus(p) {
  const steps = Math.max(2, Math.ceil((SIDES * Math.abs(p.angleRad)) / (2 * Math.PI)));
  const section = (t) => [[p.innerRadius, -1], [p.outerRadius, -1], [p.outerRadius, 1], [p.innerRadius, 1]].map(([r, side]) => new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), (side * p.height) / 2));
  return loft(Array.from({ length: steps + 1 }, (_, i) => section((p.angleRad * i) / steps)));
}

function ellipticalDish(p) {
  return loft(latitudes(0).map((a) => ring((t) => [p.baseRadius * Math.cos(a) * Math.cos(t), p.baseRadius * Math.cos(a) * Math.sin(t), p.height * Math.sin(a)])));
}

function sphericalDish(p) {
  const radius = (p.baseRadius ** 2 + p.height ** 2) / (2 * p.height), centre = p.height - radius;
  return loft(latitudes(Math.asin(-centre / radius)).map((a) => ring((t) => [radius * Math.cos(a) * Math.cos(t), radius * Math.cos(a) * Math.sin(t), centre + radius * Math.sin(a)])));
}

function latitudes(from, steps = 10) {
  return Array.from({ length: steps + 1 }, (_, i) => from + ((Math.PI / 2 - from) * i) / steps);
}

// Joins rings of the same number of points and closes both ends.
function loft(rings) {
  const n = rings[0].length, last = (rings.length - 1) * n, index = [];
  for (let r = 0; r + 1 < rings.length; r += 1) for (let i = 0; i < n; i += 1) {
    const a = r * n + i, b = r * n + ((i + 1) % n);
    index.push(a, b, b + n, a, b + n, a + n);
  }
  for (let i = 1; i + 1 < n; i += 1) index.push(0, i + 1, i, last, last + i, last + i + 1);
  const shared = new THREE.BufferGeometry().setFromPoints(rings.flat());
  shared.setIndex(index);
  const geometry = shared.toNonIndexed();
  shared.dispose();
  geometry.computeVertexNormals();
  return geometry;
}

// Every polygon is one outline plus holes. The outline is the contour with the largest area.
export function facetGeometry(facetGroup) {
  if (!facetGroup?.vertices?.length || !facetGroup?.faces?.length) return null;
  const polygons = new Map();
  for (const face of facetGroup.faces) {
    if (!polygons.has(face.polygonIndex)) polygons.set(face.polygonIndex, []);
    polygons.get(face.polygonIndex).push(openContour(face.vertexIndices, facetGroup.vertices));
  }
  const positions = [], normals = [];
  for (const contours of polygons.values()) for (const vertex of triangulate(contours.filter((c) => c.length >= 3), facetGroup.vertices)) {
    positions.push(...facetGroup.vertices[vertex]);
    normals.push(...(facetGroup.normals?.[vertex] || [0, 0, 1]));
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

function openContour(indices, vertices) {
  const first = vertices[indices[0]], last = vertices[indices[indices.length - 1]];
  return indices.length > 3 && first.every((value, i) => value === last[i]) ? indices.slice(0, -1) : indices;
}

function triangulate(contours, vertices) {
  if (!contours.length) return [];
  const normals = contours.map((contour) => areaVector(contour, vertices)), sizes = normals.map((n) => n.length());
  const outer = sizes.indexOf(Math.max(...sizes)), normal = normals[outer].normalize();
  const u = new THREE.Vector3(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0).cross(normal).normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);
  const flat = (contour) => contour.map((i) => { const p = new THREE.Vector3(...vertices[i]); return new THREE.Vector2(p.dot(u), p.dot(v)); });
  const ordered = [contours[outer], ...contours.filter((_, i) => i !== outer)], all = ordered.flat();
  return THREE.ShapeUtils.triangulateShape(flat(ordered[0]), ordered.slice(1).map(flat)).flat().map((i) => all[i]);
}

function areaVector(contour, vertices) {
  const sum = new THREE.Vector3(), origin = new THREE.Vector3(...vertices[contour[0]]);
  for (let i = 1; i + 1 < contour.length; i += 1) sum.add(new THREE.Vector3(...vertices[contour[i]]).sub(origin).cross(new THREE.Vector3(...vertices[contour[i + 1]]).sub(origin)));
  return sum;
}
```

```js
// FILE: stage/uxml/RvmRoute.js
import { TYPE_MAP } from '../export/JsonViewerUxmlGeometry.js';

// Turns an RVM StageModel (shapes and container names, no attributes) into a source model with route end points.
// Every point comes from a shape's matrix and sizes. A box around a shape is never used as an end point.
const TYPED_NAME = /^\s*([A-Za-z]+)\s+\d+\s+of\s+(.+?)\s*$/;
const TYPE_WORDS = Object.freeze({ TUBING: 'TUBI', INSTRUMENT: 'INST', ATTACHMENT: 'ATTA', FBLIND: 'FBLI' });
const PARALLEL = Math.cos((0.5 * Math.PI) / 180);
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / size(a));
const text = (p) => JSON.stringify({ x: p[0], y: p[1], z: p[2] });

export function buildRvmRouteSource(model) {
  const toMm = { m: 1000, mm: 1 }[model?.source?.units];
  if (!toMm) throw new Error(`RVM units are not known: ${model?.source?.units}`);
  const nodes = model.hierarchy.nodes, children = new Map(), shapes = new Map(), notExported = [];
  for (const node of nodes) push(children, node.parentId, node);
  for (const primitive of model.primitives) push(shapes, primitive.nodeId, primitive);
  const branchNames = new Set(nodes.map((node) => TYPED_NAME.exec(node.name)?.[2]).filter((owner) => /^BRANCH\b/i.test(owner || '')).flatMap((owner) => [owner, owner.replace(/^BRANCH\s+/i, '')]));
  const isBranch = (node) => { const typed = TYPED_NAME.exec(node.name); return typed ? /^BRANCH$/i.test(typed[1]) : branchNames.has(node.name.trim()) || /\/B\d+$/.test(node.name); };
  const items = [], branches = nodes.filter(isBranch), used = new Set();
  for (const branch of branches) {
    for (const shape of shapes.get(branch.id) || []) {
      used.add(shape.id);
      const piece = pieceOf(shape, toMm);
      if (piece?.line) items.push({ id: `${shape.id}:route`, branch, name: `PIPE ${items.length + 1} of ${branch.name}`, word: 'PIPE', type: 'PIPE', shapeIds: [shape.id], pieces: [piece], tube: true });
      else notExported.push({ nodeId: branch.id, name: branch.name, reason: `a ${shape.nativeKind} directly in the branch is not a straight pipe` });
    }
    for (const node of children.get(branch.id) || []) {
      const all = below(node, children).flatMap((n) => shapes.get(n.id) || []);
      all.forEach((shape) => used.add(shape.id));
      const word = (TYPED_NAME.exec(node.name)?.[1] || '').toUpperCase(), type = TYPE_WORDS[word] || word;
      items.push({ id: node.id, branch, name: node.name, word, type: TYPE_MAP[type] ? type : 'RIGID', typeKnown: Boolean(TYPE_MAP[type]), shapeIds: all.map((s) => s.id), pieces: all.map((s) => pieceOf(s, toMm)).filter(Boolean) });
    }
  }
  const tolerance = joinTolerance(items), ends = endIndex(items, tolerance.mm);
  for (const item of items) locate(item, items, ends);
  splitPipesAtOlets(items);
  const joins = joinEnds(items, tolerance.mm);
  const routed = [];
  for (const item of items) {
    if (item.problem || item.note) notExported.push({ nodeId: item.id, name: item.name, reason: item.problem || item.note });
    routed.push(sourceNode(item));
  }
  const loose = model.primitives.filter((primitive) => !used.has(primitive.id)).length;
  if (loose) notExported.push({ nodeId: model.hierarchy.rootId, name: '', count: loose, reason: 'shapes outside any pipe branch, such as steel or equipment' });
  const itemIds = new Set(items.map((item) => item.id));
  const tree = nodes.filter((node) => !itemIds.has(node.id)).map((node) => (isBranch(node) ? { ...node, kind: 'BRANCH', attributes: branchAttributes(node, items) } : { ...node, kind: node.kind || 'GROUP', attributes: node.attributes || {} }));
  return {
    model: { schema: model.schema, source: { ...model.source, units: 'mm', axes: { up: '+Z' }, joinCoincidentEnds: true }, hierarchy: { rootId: model.hierarchy.rootId, nodes: [...tree, ...routed] }, primitives: [], components: [], diagnostics: model.diagnostics },
    notExported, joins: { ...joins, toleranceMm: tolerance.mm, numberStepMm: tolerance.stepMm },
  };
}

function push(map, key, value) { if (!map.has(key)) map.set(key, []); map.get(key).push(value); }
function below(node, children) { return [node, ...(children.get(node.id) || []).flatMap((child) => below(child, children))]; }

// The straight line or the arc along the middle of one shape, in mm.
function pieceOf(primitive, toMm) {
  const m = primitive?.transform?.matrix3x4, p = primitive?.nativeParams || {}, code = Number(primitive?.nativeCode);
  if (!primitive.geometryDecoded || ![4, 7, 8].includes(code)) return null;
  const [x, y, z] = [0, 3, 6].map((i) => unit(m.slice(i, i + 3))), centre = m.slice(9, 12).map((v) => v * toMm);
  if (code === 4) {
    const radius = p.offset * toMm, a = p.angleRad;
    const at = (t) => add(add(centre, x, radius * Math.cos(t)), y, radius * Math.sin(t));
    const start = at(0), reach = radius * Math.tan(a / 2);
    return { line: false, a: start, b: at(a), corner: a < Math.PI - 1e-3 ? add(start, y, reach) : null, ra: p.radius * toMm, rb: p.radius * toMm, bendRadius: radius };
  }
  const shift = code === 7 ? add(x.map((v) => (v * p.offsetX) / 2), y, p.offsetY / 2) : [0, 0, 0];
  const half = add(z.map((v) => (v * p.height) / 2), shift).map((v) => v * toMm);
  const ra = (code === 8 ? p.radius : p.radiusBottom) * toMm, rb = (code === 8 ? p.radius : p.radiusTop) * toMm;
  return size(half) > 1e-3 ? { line: true, a: sub(centre, half), b: add(centre, half), ra, rb } : null;
}

// RVM numbers are 32-bit. Far from the origin their step grows, so the tolerance follows it.
function joinTolerance(items) {
  const largest = items.reduce((max, item) => item.pieces.reduce((m, piece) => Math.max(m, ...piece.a.map(Math.abs), ...piece.b.map(Math.abs)), max), 1);
  const stepMm = 2 ** (Math.floor(Math.log2(largest / 1000)) - 23) * 1000;
  return { stepMm, mm: Math.max(0.5, 4 * stepMm) };
}

function endIndex(items, tolerance) {
  const grid = new Map(), cell = (p) => p.map((v) => Math.floor(v / tolerance));
  for (const item of items) for (const piece of item.pieces) for (const point of [piece.a, piece.b]) push(grid, cell(point).join(), { point, item });
  return (point, own) => {
    const [i, j, k] = cell(point);
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (let c = k - 1; c <= k + 1; c += 1) for (const other of grid.get([a, b, c].join()) || []) if (other.item !== own && size(sub(other.point, point)) <= tolerance) return true;
    return false;
  };
}

// Straight pieces on one common line are one run, from its first to its last end.
function runsOf(item, touches) {
  const runs = [];
  for (const piece of item.pieces.filter((p) => p.line)) {
    const direction = unit(sub(piece.b, piece.a));
    const run = runs.find((r) => Math.abs(dot(r.direction, direction)) > PARALLEL && size(offLine(sub(piece.a, r.origin), r.direction)) < 1);
    if (run) run.pieces.push(piece); else runs.push({ direction, origin: piece.a, pieces: [piece] });
  }
  for (const run of runs) {
    const ends = run.pieces.flatMap((p) => [{ point: p.a, radius: p.ra }, { point: p.b, radius: p.rb }]).sort((p, q) => dot(sub(p.point, run.origin), run.direction) - dot(sub(q.point, run.origin), run.direction));
    run.start = ends[0]; run.end = ends.at(-1);
    run.touching = Number(touches(run.start.point, item)) + Number(touches(run.end.point, item));
    run.length = size(sub(run.end.point, run.start.point));
  }
  return runs.sort((p, q) => q.touching - p.touching || q.length - p.length);
}
function offLine(v, direction) { return add(v, direction, -dot(v, direction)); }

function locate(item, items, touches) {
  if (TYPE_MAP[item.type] === 'SUPPORT') { item.problem = 'a support in an RVM does not state its type or its point'; return; }
  const arcs = item.pieces.filter((piece) => !piece.line);
  if (TYPE_MAP[item.type] === 'ELBOW' && arcs.length === 1) {
    Object.assign(item, { start: arcs[0].a, end: arcs[0].b, centre: arcs[0].corner, od: 2 * arcs[0].ra });
    if (item.pieces.length > 1) item.note = `${item.pieces.length - 1} straight piece(s) beside its arc`;
    return;
  }
  const runs = runsOf(item, touches);
  if (!runs.length) { item.problem = 'its shapes have no straight middle line'; return; }
  if (TYPE_MAP[item.type] === 'OLET') { locateOlet(item, items, runs); return; }
  const run = runs[0];
  Object.assign(item, { start: run.start.point, end: run.end.point, od: 2 * run.start.radius, outletOd: 2 * run.end.radius });
  if (TYPE_MAP[item.type] !== 'TEE') return;
  const leg = runs.find((other) => other !== run && Math.abs(dot(other.direction, run.direction)) < PARALLEL);
  if (!leg) { item.note = 'no branch leg among its shapes'; return; }
  item.centre = closestOnLine(run, leg);
  const far = [leg.start, leg.end].sort((p, q) => size(sub(q.point, item.centre)) - size(sub(p.point, item.centre)))[0];
  Object.assign(item, { branchEnd: far.point, branchOd: 2 * far.radius });
}

function locateOlet(item, items, runs) {
  const leg = runs[0], candidates = [];
  for (const pipe of items) if (pipe.tube && pipe.branch === item.branch) {
    const piece = pipe.pieces[0], along = unit(sub(piece.b, piece.a));
    if (Math.abs(dot(along, leg.direction)) > PARALLEL) continue;
    const point = closestOnLine({ origin: piece.a, direction: along }, leg), station = dot(sub(point, piece.a), along);
    const miss = size(offLine(sub(point, leg.origin), leg.direction));
    if (miss < 1 && station > -1 && station < size(sub(piece.b, piece.a)) + 1) candidates.push({ point, od: 2 * piece.ra, reach: Math.min(size(sub(point, leg.start.point)), size(sub(point, leg.end.point))) });
  }
  const host = candidates.sort((p, q) => p.reach - q.reach)[0];
  if (!host || host.reach > host.od) { item.problem = 'no pipe of its own branch lies under it'; return; }
  const far = [leg.start, leg.end].sort((p, q) => size(sub(q.point, host.point)) - size(sub(p.point, host.point)))[0];
  Object.assign(item, { start: host.point, end: host.point, centre: host.point, branchEnd: far.point, branchOd: 2 * far.radius, od: host.od });
}

// Point on the first line that is nearest to the second line.
function closestOnLine(first, second) {
  const w = sub(first.origin, second.origin), b = dot(first.direction, second.direction), d = dot(first.direction, w), e = dot(second.direction, w);
  return add(first.origin, first.direction, (b * e - d) / (1 - b * b));
}

function splitPipesAtOlets(items) {
  for (const olet of items.filter((item) => TYPE_MAP[item.type] === 'OLET' && item.centre)) {
    const pipe = items.find((item) => item.tube && item.branch === olet.branch && inside(olet.centre, item));
    if (!pipe) continue;
    items.push({ ...pipe, id: `${pipe.id}+${olet.id}`, start: olet.centre, name: `${pipe.name} (after ${olet.name})` });
    pipe.end = olet.centre;
  }
}
function inside(point, pipe) {
  const along = sub(pipe.end, pipe.start), length = size(along), station = dot(sub(point, pipe.start), along) / length;
  return station > 1 && station < length - 1 && size(offLine(sub(point, pipe.start), unit(along))) < 1;
}

// Ends within the tolerance get one common point. The largest move is reported.
function joinEnds(items, tolerance) {
  const grid = new Map(), cell = (p) => p.map((v) => Math.floor(v / tolerance));
  let joined = 0, largestGapMm = 0;
  const settle = (point) => {
    const [i, j, k] = cell(point);
    let best = null;
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (let c = k - 1; c <= k + 1; c += 1) for (const other of grid.get([a, b, c].join()) || []) {
      const gap = size(sub(other, point));
      if (gap <= tolerance && (!best || gap < best.gap)) best = { point: other, gap };
    }
    if (!best) { push(grid, cell(point).join(), point); return point; }
    joined += 1; largestGapMm = Math.max(largestGapMm, best.gap);
    return best.point;
  };
  for (const item of items) for (const key of ['centre', 'start', 'end', 'branchEnd']) if (item[key] && !(key === 'centre' && TYPE_MAP[item.type] === 'ELBOW')) item[key] = settle(item[key]);
  return { joined, largestGapMm };
}

const mm = (value) => Math.round(value * 1000) / 1000;
function sourceNode(item) {
  const attributes = { TYPE: item.type, SOURCE_TYPE_WORD: item.word, SOURCE_SHAPE_IDS: item.shapeIds.join(' ') };
  if (item.typeKnown === false) attributes.TYPE_NOT_STATED = 'true';
  if (item.note) attributes.ROUTE_NOTE = item.note;
  if (item.start) { attributes.APOS = text(item.start); attributes.LPOS = text(item.end); attributes.OUTSIDE_DIAMETER_MM = mm(item.od); }
  if (item.centre) attributes.POS = text(item.centre);
  if (item.branchEnd) { attributes.BPOS = text(item.branchEnd); attributes.BRANCH_OD_MM = mm(item.branchOd); }
  if (TYPE_MAP[item.type] === 'REDUCER' && item.outletOd) attributes.OUTLET_OD_MM = mm(item.outletOd);
  return { id: item.id, parentId: item.branch.id, name: item.name, path: `${item.branch.path}/${item.name}`, kind: item.type, componentIds: [], primitiveIds: item.shapeIds, attributes, diagnostics: [] };
}
function branchAttributes(branch, items) {
  const name = branch.name.replace(/^BRANCH\s+(?=\/)/i, '');
  return { TYPE: 'BRANCH', NAME: name, ITEMS: String(items.filter((item) => item.branch === branch).length) };
}
```

```js
// FILE: stage/uxml/UxmlFile.js
// Reads and writes the uxml-topology-v1 text form. Works in a worker: no DOMParser. Unknown sections are kept.
export const UXML_SECTIONS = Object.freeze([['sources', 'Sources'], ['mappings', 'Mappings'], ['pipelines', 'Pipelines'], ['components', 'Components'], ['anchors', 'Anchors'], ['ports', 'Ports'], ['segments', 'Segments'], ['supports', 'Supports'], ['topologyHints', 'TopologyHints'], ['rayEvidence', 'RayEvidence'], ['lossContract', 'LossContract'], ['diagnostics', 'Diagnostics']]);
const SINGLES = Object.freeze([['header', 'Header'], ['units', 'Units'], ['adapter', 'Adapter']]);
const KEY_OF = new Map([...UXML_SECTIONS, ...SINGLES].map(([key, tag]) => [tag, key]));
const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };

export class UxmlFileError extends Error {
  constructor(code, detail) { super(`${code}: ${detail}`); this.name = 'UxmlFileError'; this.code = code; }
}

export function isUxmlText(text) { return /^\uFEFF?\s*</.test(String(text || '').slice(0, 200)); }

export function serializeUxml(doc) {
  const item = (tag, value, pad) => `${pad}<${tag} data="${encode(JSON.stringify(value))}"/>`;
  const section = (tag, values) => [`  <${tag}>`, ...(values || []).map((value) => item('Item', value, '    ')), `  </${tag}>`];
  return ['<?xml version="1.0" encoding="UTF-8"?>', `<UXML schemaVersion="uxml-topology-v1" profile="${encode(doc.profile || 'UXML-TOPOLOGY-FULL')}">`,
    ...SINGLES.filter(([key]) => doc[key]).map(([key, tag]) => item(tag, doc[key], '  ')),
    ...UXML_SECTIONS.flatMap(([key, tag]) => section(tag, doc[key])),
    ...Object.entries(doc.otherSections || {}).flatMap(([tag, value]) => (Array.isArray(value) ? section(tag, value) : [item(tag, value, '  ')])), '</UXML>'].join('\n');
}

export function parseUxml(source) {
  const text = String(source || ''), doc = { schemaVersion: '', profile: '', otherSections: {} };
  for (const [key] of UXML_SECTIONS) doc[key] = [];
  let depth = 0, open = '';
  for (const tag of tags(text)) {
    if (tag.close) { depth -= 1; if (depth === 1) open = ''; continue; }
    if (depth === 0) {
      if (tag.name !== 'UXML') throw new UxmlFileError('UXML_NOT_A_UXML_FILE', `the file starts with <${tag.name}>`);
      doc.schemaVersion = tag.attributes.schemaVersion || ''; doc.profile = tag.attributes.profile || '';
      if (doc.schemaVersion !== 'uxml-topology-v1') throw new UxmlFileError('UXML_VERSION_NOT_SUPPORTED', doc.schemaVersion || 'no schemaVersion');
    } else if (depth === 1 && 'data' in tag.attributes) {
      const key = KEY_OF.get(tag.name);
      if (key) doc[key] = data(tag); else doc.otherSections[tag.name] = data(tag);
    } else if (depth === 1) {
      open = tag.name;
      if (!KEY_OF.has(open)) doc.otherSections[open] ||= [];
    } else if (depth === 2 && 'data' in tag.attributes) (doc[KEY_OF.get(open)] || doc.otherSections[open]).push(data(tag));
    if (!tag.single) depth += 1; else if (depth === 1) open = '';
  }
  if (depth !== 0 || !doc.schemaVersion) throw new UxmlFileError('UXML_FILE_CUT_SHORT', 'the closing </UXML> is missing');
  return doc;
}

function data(tag) {
  try { return JSON.parse(tag.attributes.data); } catch (error) { throw new UxmlFileError('UXML_DATA_NOT_JSON', `<${tag.name}>: ${error.message}`); }
}
function encode(value) { return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function decode(value) {
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all));
}

function* tags(text) {
  const name = /[\w.:-]+/y, gap = /\s*/y;
  const skip = (from, end) => { const to = text.indexOf(end, from); if (to < 0) throw new UxmlFileError('UXML_FILE_CUT_SHORT', `no ${end} after character ${from}`); return to + end.length; };
  const word = (at) => { name.lastIndex = at; return name.exec(text)?.[0] || ''; };
  const space = (at) => { gap.lastIndex = at; gap.exec(text); return gap.lastIndex; };
  for (let i = text.indexOf('<'); i >= 0; i = text.indexOf('<', i)) {
    if (text.startsWith('<!--', i)) { i = skip(i, '-->'); continue; }
    if (text[i + 1] === '?' || text[i + 1] === '!') { i = skip(i, '>'); continue; }
    const close = text[i + 1] === '/', label = word(i + (close ? 2 : 1)), attributes = {};
    if (!label) throw new UxmlFileError('UXML_NOT_XML', `character ${i}`);
    let j = space(i + (close ? 2 : 1) + label.length);
    while (text[j] !== '>' && text[j] !== '/') {
      const key = word(j), quote = text[space(space(j + key.length) + 1)], from = space(space(j + key.length) + 1) + 1;
      if (!key || (quote !== '"' && quote !== "'")) throw new UxmlFileError('UXML_NOT_XML', `character ${j}`);
      j = skip(from, quote);
      attributes[key] = decode(text.slice(from, j - 1));
      j = space(j);
    }
    const single = text[j] === '/';
    i = skip(j, '>');
    yield { name: label, close, single, attributes };
  }
}
```

```js
// FILE: stage/uxml/UxmlDocument.js
import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { TYPE_MAP, distance, sourcePoint, text, upper } from '../export/JsonViewerUxmlGeometry.js';
import { problems, readAxes } from '../../vendor/uxml-axes/uxml-axes.mjs';

// Repairs that two source references agree on. All others need the user's choice in the UXML Repair dialog.
export const STATED_REPAIRS = Object.freeze(['exactJoins', 'teePorts', 'oletJunctions', 'supportPreservingOlets']);
const ROWS = Object.freeze({
  REST: () => ({ kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true }),
  GUIDE: () => ({ kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }),
  LINESTOP: () => ({ kind: 'LINESTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false }),
  ANCHOR: () => ({ kind: 'ANCHOR', frame: 'GLOBAL', direction: null, unilateral: false }),
  SPRING: () => ({ kind: 'SPRING', frame: 'GLOBAL', direction: 'Z', unilateral: false }),
});
const NOT_UNDERSTOOD = () => ({ kind: 'UNKNOWN', frame: 'GLOBAL', direction: null, unilateral: false });
const point = (p) => ({ x: p[0], y: p[1], z: p[2] });

// source: a StageModel whose nodes carry kind, APOS, LPOS, POS and BPOS. Returns the UXML document and what was left out.
export function buildUxmlDocument(source, fileName, options = {}) {
  const exportOptions = { withoutText: true, arcToleranceMm: options.arcToleranceMm, toleranceMm: options.toleranceMm, supportToleranceMm: options.supportToleranceMm };
  const plan = buildJsonViewerUxml(source, fileName, { ...exportOptions, previewRepair: true }).repairPlan;
  const stated = STATED_REPAIRS.flatMap((group) => plan[group]).filter((row) => !row.blocked).map((row) => row.id);
  const result = buildJsonViewerUxml(source, fileName, { ...exportOptions, repairSelection: [...new Set([...stated, ...(options.repairSelection || [])])] });
  const doc = toFileDocument(result.graph, source, options);
  const faults = problems(doc);
  if (faults.length) throw new Error(`The UXML breaks the axes contract: ${faults.slice(0, 5).join('; ')}`);
  return { doc, fileName: result.fileName, audit: result.audit, summary: result.summary, statedRepairs: stated.length };
}

function toFileDocument(graph, source, options) {
  const doc = structuredClone(graph), anchors = new Map(graph.anchors.map((a) => [a.id, a])), incident = new Map();
  const nodes = new Map(source.hierarchy.nodes.map((n) => [n.id, n])), components = new Map(doc.components.map((c) => [c.id, c]));
  for (const segment of doc.segments) {
    const a = anchors.get(segment.startAnchorId), b = anchors.get(segment.endAnchorId), component = components.get(segment.componentId);
    segment.length = distance(a.point, b.point); segment.lengthUnit = 'MM'; segment.bore = segment.meta.sourceNominalBoreMm ?? null;
    Object.assign(component, { name: segment.meta.sourceName, bore: segment.bore, segmentIds: [segment.id], anchorIds: [a.id, b.id], portIds: [] });
    for (const id of [a.id, b.id]) incident.set(id, [...(incident.get(id) || []), segment]);
  }
  for (const port of doc.ports) { port.point = point(anchors.get(port.anchorId).point); components.get(port.componentId).portIds.push(port.id); }
  for (const anchor of doc.anchors) anchor.point = point(anchor.point);
  doc.supports = [...graph.supports.map((s) => supportRecord(s.id, s.supportAnchorId, anchors.get(s.supportAnchorId).meta.sourceSupportRows, incident.get(s.supportAnchorId), anchors)), ...looseSupports(doc, graph, nodes)];
  Object.assign(doc.sources[0], { model: source.source, rootId: source.hierarchy.rootId, items: source.hierarchy.nodes.map(sourceItem) });
  doc.otherSections = {};
  Object.assign(doc.header, { source: `3DV: ${source.source.kind}`, purpose: 'Pipe route, sizes and supports from the source file. Not checked for engineering use.' });
  if (doc.header.topologyRepair) Object.assign(doc.header.topologyRepair, { userApproved: Boolean(options.repairSelection), statedBySource: STATED_REPAIRS });
  if (options.joins) doc.header.joinedEnds = options.joins;
  for (const left of options.notExported || []) doc.lossContract.push({ id: `NOT_EXPORTED:${doc.lossContract.length + 1}`, severity: 'WARNING', code: 'NOT_EXPORTED', sourceId: left.nodeId, message: `${left.name || 'Shapes'}: ${left.reason}`, details: { count: left.count || 1 } });
  return doc;
}

function supportRecord(id, anchorId, rows = [], hosts = [], anchors) {
  const pipes = hosts.filter((s) => s.type === 'PIPE'), along = (s) => { const a = anchors.get(s.startAnchorId).point, b = anchors.get(s.endAnchorId).point; return b.map((v, i) => (v - a[i]) / distance(a, b)); };
  const straight = pipes.length > 0 && pipes.every((s) => Math.abs(along(s).reduce((sum, v, i) => sum + v * along(pipes[0])[i], 0)) > 0.999998);
  const hostCandidates = [...pipes, ...hosts.filter((s) => s.type !== 'PIPE')].map((s, index) => ({
    componentId: s.componentId, stationMm: s.startAnchorId === anchorId ? 0 : distance(anchors.get(s.startAnchorId).point, anchors.get(s.endAnchorId).point),
    confidence: straight && index === 0 ? 'EXACT_SOURCE' : 'TOPOLOGY_INFERRED',
  }));
  return { id, componentId: `3DV_SUP:${id}`, supportAnchorId: anchorId, hostCandidates, restraint: contractRows(rows, straight), meta: { sourceRows: rows } };
}

// One row per different stated type. A type that is missing or not in the contract is kept as "not understood".
function contractRows(rows, hostKnown) {
  const list = [];
  for (const row of rows) {
    const kind = upper(row.kind).replace(/^(STOP|LINE STOP)$/, 'LINESTOP'), make = ROWS[kind];
    const usable = make && (hostKnown || make().frame === 'GLOBAL');
    const made = { ...(usable ? make() : NOT_UNDERSTOOD()), gap: row.gapMm ?? null, ...(usable ? {} : { sourceKind: text(row.kind) }) };
    if (!list.some((other) => JSON.stringify(other) === JSON.stringify(made))) list.push(made);
  }
  list.sort((a, b) => (a.kind === 'UNKNOWN') - (b.kind === 'UNKNOWN'));
  const [first = { ...NOT_UNDERSTOOD(), gap: null }, ...others] = list;
  return { ...first, additionalRestraints: others };
}

// Supports that touch no exported pipe keep their place in the file, without a host.
function looseSupports(doc, graph, nodes) {
  const hosted = new Set(graph.supports.map((s) => s.supportAnchorId)), placed = new Set(graph.anchors.filter((a) => hosted.has(a.id)).flatMap((a) => (a.meta.sourceSupportRows || []).map((row) => row.sourceNodeId)));
  return graph.diagnostics.filter((d) => d.code === 'SUPPORT_HOST_UNRESOLVED' && nodes.has(d.sourceNodeId)).flatMap((d) => {
    const a = nodes.get(d.sourceNodeId).attributes || {}, at = ['SUPPORT_COORD', 'SUPPORTCOORD', 'POS'].map((key) => sourcePoint(a[key])).find(Boolean);
    if (!at || placed.has(d.sourceNodeId)) return [];
    placed.add(d.sourceNodeId);
    const id = `SUP:LOOSE:${d.sourceNodeId}`, anchorId = `LOOSE:${d.sourceNodeId}`;
    doc.anchors.push({ id: anchorId, componentId: `3DV_SUP:${id}`, role: 'SUPPORT_POINT', point: point(at), meta: { sourceStageNodeIds: [d.sourceNodeId] } });
    return [supportRecord(id, anchorId, [{ sourceNodeId: d.sourceNodeId, name: d.sourceName, kind: text(a.SUPPORT_KIND || a.SUPPORT_TYPE), direction: text(a.SUPPORT_DIRECTION), gapMm: null }], [], new Map())];
  });
}

function sourceItem(node) {
  const { id, parentId, name, kind, attributes, enrichedAttributes, sourceId, diagnostics } = node;
  return { id, parentId, name, type: kind, attributes: attributes || {}, ...(enrichedAttributes ? { enrichedAttributes } : {}), ...(sourceId ? { sourceId } : {}), ...(diagnostics?.length ? { diagnostics } : {}) };
}

// The source model a document was made from, for UXML Repair. Null when another app made the file.
export function sourceModelOf(doc) {
  const [source] = doc.sources;
  if (!source?.items || !source.model) return null;
  const nodes = source.items.map(({ type, ...item }) => ({ ...item, kind: type, componentIds: [], primitiveIds: [] }));
  return { schema: 'RvmStageModel.v1', source: source.model, hierarchy: { rootId: source.rootId, nodes }, primitives: [], components: [], diagnostics: { messages: [] } };
}

// Checks a document that came from a file. Header faults throw with the contract's own code.
export function checkUxmlDocument(doc) {
  const axes = readAxes(doc), notes = axes.warning ? [axes.warning] : [];
  if (!doc.segments.length && !doc.supports.length) notes.push('UXML_HAS_NO_ROUTE: the file holds no segments and no supports');
  return { axes, notes: [...notes, ...(axes.stated ? problems(doc) : []).map((p) => `NOT_UNDERSTOOD: ${p}`)] };
}
```

```js
// FILE: stage/uxml/StagedRoute.js
// Corrects two faults of the program that writes staged JSON. It makes a pipe between every two neighbouring parts, but
// (1) skips inline instruments, so it also lays a pipe through them, and (2) often gives the pipe no bore.
const at = (v) => (v && typeof v === 'object' ? [v.x, v.y, v.z].map(Number) : null);
const same = (a, b) => a && b && Math.hypot(...a.map((v, i) => v - b[i])) < 1;
const bore = (v) => { const n = Number.parseFloat(String(v ?? '')); return n > 0 ? v : null; };

const generated = (item) => String(item.attributes?.AUTO_GENERATED_PIPE) === 'true';
// A generated pipe with the same two ends as a real part of its branch is that part drawn twice.
export function isPipeThroughPart(pipe, items) {
  const a = at(pipe.attributes?.APOS), b = at(pipe.attributes?.LPOS), equal = (p, q) => p && q && Math.hypot(...p.map((v, i) => v - q[i])) < 0.01;
  return generated(pipe) && items.some((item) => {
    if (item.type === 'SUPPORT' || generated(item)) return false;
    const c = at(item.attributes?.APOS), d = at(item.attributes?.LPOS);
    return (equal(a, c) && equal(b, d)) || (equal(a, d) && equal(b, c));
  });
}

export function completeStagedTree(tree) {
  return tree.map((whole) => {
    const doubled = new Set((whole.children || []).filter((item) => item.type === 'PIPE' && isPipeThroughPart(item, whole.children)));
    const branch = doubled.size ? { ...whole, children: whole.children.filter((item) => !doubled.has(item)), attributes: { ...whole.attributes, PIPES_THROUGH_PARTS_REMOVED: String(doubled.size) } } : whole;
    const parts = (branch.children || []).filter((item) => item.type !== 'SUPPORT'), sizes = new Map(parts.map((item) => [item, [bore(item.attributes?.ABORE), bore(item.attributes?.LBORE ?? item.attributes?.ABORE)]]));
    const missing = () => parts.filter((item) => item.type === 'PIPE' && !sizes.get(item)[0]);
    for (let left = missing().length + 1; missing().length && missing().length < left;) {
      left = missing().length;
      parts.forEach((item, index) => {
        if (sizes.get(item)[0] || item.type !== 'PIPE') return;
        const before = parts[index - 1], after = parts[index + 1], a = at(item.attributes?.APOS), b = at(item.attributes?.LPOS);
        const found = (before && same(at(before.attributes?.LPOS), a) && sizes.get(before)[1]) || (after && same(at(after.attributes?.APOS), b) && sizes.get(after)[0]);
        if (found) sizes.set(item, [found, found]);
      });
    }
    return { ...branch, children: (branch.children || []).map((item) => (item.type === 'PIPE' && !bore(item.attributes?.ABORE) && sizes.get(item)?.[0] ? { ...item, attributes: { ...item.attributes, ABORE: sizes.get(item)[0], BORE_SOURCE: 'from the part it touches' } } : item)) };
  });
}
```

```js
// FILE: stage/uxml/UxmlToStagedTree.js
import { certainHost } from '../../vendor/uxml-axes/uxml-axes.mjs';
import { TYPE_MAP, distance, sourcePoint } from '../export/JsonViewerUxmlGeometry.js';

// Rebuilds the staged tree from a UXML document, so the existing shape builder can draw it.
// Points always come from the anchors. The source items give names, order and other attributes only.
const TYPES = Object.freeze({ PIPE: 'PIPE', ELBOW: 'ELBO', TEE: 'TEE', FLANGE: 'FLAN', VALVE: 'VALV', GASKET: 'GASK', REDUCER: 'REDU', OLET: 'OLET', RIGID: 'RIGID', SUPPORT: 'SUPPORT' });
const POINT_KEYS = ['APOS', 'LPOS', 'POS', 'BPOS'], KNOWN_KINDS = ['REST', 'GUIDE', 'LINESTOP', 'ANCHOR', 'SPRING'];

export function stagedTreeFromUxml(doc) {
  const items = doc.sources.flatMap((source) => source.items || []);
  const points = routePoints(doc), used = new Set();
  const roots = items.length ? treeOfItems(items.filter(stillThere(doc, points)), points, used, supportKinds(doc)) : [];
  const added = doc.segments.filter((s) => !used.has(ownerOf(s)));
  return [...roots, ...treeOfSegments(doc, added, points), ...(items.length ? [] : supportsOf(doc))];
}

// Puts what the user enriched in the tab into the document before it is saved.
export function keepEnrichment(doc, model) {
  const byId = new Map(model.hierarchy.nodes.map((node) => [node.id, node])), points = routePoints(doc);
  doc.sources.flatMap((source) => source.items || []).filter(stillThere(doc, points)).forEach((item, index) => {
    const same = model.hierarchy.nodes[index], node = same?.name === item.name ? same : byId.get(item.id);
    if (node?.name === item.name && node.enrichedAttributes) item.enrichedAttributes = node.enrichedAttributes;
  });
  return doc;
}

function ownerOf(segment) { return segment.meta?.sourceStageNodeId || segment.componentId || segment.id; }

// Ports of each part, from its segments: a tee is the segments around one centre, anything else is a chain with two free ends.
function routePoints(doc) {
  const anchor = new Map(doc.anchors.map((a) => [a.id, a.point])), portAnchor = new Map(doc.ports.map((p) => [p.id, p.anchorId])), parts = new Map(), sizeAt = new Map(), owners = new Map();
  for (const s of doc.segments) {
    const a = s.startAnchorId ?? portAnchor.get(s.startPortId), b = s.endAnchorId ?? portAnchor.get(s.endPortId), owner = ownerOf(s);
    if (!anchor.get(a) || !anchor.get(b)) continue;
    if (!parts.has(owner)) parts.set(owner, []);
    parts.get(owner).push({ s, a, b, leg: s.meta?.teePortRole === 'BP' || /_BRANCH_LEG$/.test(s.type || '') });
    for (const id of [a, b]) sizeAt.set(id, [...(sizeAt.get(id) || []), { owner, bore: s.bore ?? null, od: s.diameter ?? null }]);
  }
  for (const [owner, list] of parts) {
    const first = list[0], sizeOf = (id, own) => (own?.bore ?? own?.diameter) ? { bore: own.bore ?? null, od: own.diameter ?? null } : sizeAt.get(id).find((x) => x.owner !== owner && (x.bore ?? x.od)) || {};
    const row = { size: { bore: first.s.bore ?? null, od: first.s.diameter ?? null } };
    if (/OLET$/.test(first.s.type || '') && list.length === 1) { row.POS = anchor.get(first.a); row.BPOS = anchor.get(first.b); row.legSize = sizeOf(first.b, first.s); }
    else {
      const centre = /^TEE/.test(first.s.type || '') && list.length > 1 ? [first.a, first.b].find((id) => list.every((x) => x.a === id || x.b === id)) : null;
      if (centre) {
        const ordered = first.s.meta?.sourceStageNodeId ? list : [...list].sort((x, y) => x.leg - y.leg), ports = ordered.map((x) => (x.a === centre ? x.b : x.a));
        row.POS = anchor.get(centre);
        ['APOS', 'LPOS', 'BPOS'].forEach((key, i) => { if (ports[i]) row[key] = anchor.get(ports[i]); });
        if (ports[2]) row.legSize = sizeOf(ports[2], ordered[2].s);
      } else {
        const uses = new Map(); for (const x of list) for (const id of [x.a, x.b]) uses.set(id, (uses.get(id) || 0) + 1);
        const start = list.find((x) => uses.get(x.a) === 1) || first, end = list.find((x) => uses.get(x.b) === 1) || list.at(-1);
        row.APOS = anchor.get(start.a); row.LPOS = anchor.get(end.b);
      }
    }
    const corner = first.s.meta?.sourceCornerMm;
    if (corner && row.APOS) { const c = { x: corner[0], y: corner[1], z: corner[2] }; if (Math.abs(gap(c, row.APOS) - gap(c, row.LPOS)) < 2) row.POS = c; }
    owners.set(owner, row);
  }
  return owners;
}
// A bore is written as a bore, an outside diameter as an outside diameter. Never one as the other.
function putSizes(attributes, row) {
  if (row.size?.bore && !Number.parseFloat(attributes.ABORE)) attributes.ABORE = `${row.size.bore}mm`;
  if (!row.size?.bore && row.size?.od) attributes.OUTSIDE_DIAMETER_MM ??= row.size.od;
  if (row.legSize?.bore) attributes.BBORE ??= `${row.legSize.bore}mm`; else if (row.legSize?.od) attributes.BRANCH_OD_MM ??= row.legSize.od;
}
function gap(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

// A part with two end points, or a support with a point, that is no longer in the route was deleted by another app.
function stillThere(doc, points) {
  const supports = new Set(doc.supports.flatMap((s) => (s.meta?.sourceRows || []).map((row) => row.sourceNodeId)));
  return (item) => {
    const type = TYPE_MAP[String(item.type || '').toUpperCase()], a = item.attributes || {};
    if (type === 'SUPPORT') return !sourcePoint(a.POS) || supports.has(item.id);
    const start = sourcePoint(a.APOS), end = sourcePoint(a.LPOS);
    return !type || points.has(item.id) || !start || !end || distance(start, end) <= 0.001;
  };
}
// The type now in the file, for supports whose own source type is no longer among its rows.
function supportKinds(doc) {
  const kinds = new Map();
  for (const s of doc.supports) {
    const now = [s.restraint, ...(s.restraint?.additionalRestraints || [])].map((row) => row?.kind).filter((kind) => kind && kind !== 'UNKNOWN');
    for (const row of s.meta?.sourceRows || []) if (now.length && KNOWN_KINDS.includes(String(row.kind).toUpperCase()) && !now.includes(String(row.kind).toUpperCase())) kinds.set(row.sourceNodeId, now[0]);
  }
  return kinds;
}

function treeOfItems(items, points, used, kinds) {
  const made = new Map(items.map((item) => {
    const attributes = Object.fromEntries(Object.entries(item.attributes || {}).filter(([key]) => key !== 'bore').map(([key, value]) => [key, unpack(value)])), row = points.get(item.id);
    if (kinds.has(item.id)) attributes.SUPPORT_KIND = kinds.get(item.id);
    if (row) { used.add(item.id); for (const key of POINT_KEYS) if (row[key]) attributes[key] = row[key]; putSizes(attributes, row); }
    return [item.id, { id: item.sourceId || '', name: item.name, type: item.type, ...(item.attributes?.bore !== undefined ? { bore: item.attributes.bore } : {}), attributes, ...(item.enrichedAttributes ? { enrichedAttributes: item.enrichedAttributes } : {}), ...(item.diagnostics ? { diagnostics: item.diagnostics } : {}), children: [] }];
  }));
  const roots = [];
  for (const item of items) (made.get(item.parentId)?.children || roots).push(made.get(item.id));
  return roots;
}
function unpack(value) {
  if (typeof value !== 'string' || !/^[{[]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

// Parts without a source item: made by another app, or added there.
function treeOfSegments(doc, segments, points) {
  const components = new Map(doc.components.map((c) => [c.id, c])), branches = new Map(), seen = new Set();
  for (const s of segments) {
    const owner = ownerOf(s); if (seen.has(owner)) continue; seen.add(owner);
    const row = points.get(owner), component = components.get(s.componentId) || {}, line = component.pipelineRef || s.meta?.sourceLineRef || 'No line name';
    if (!row) continue;
    const word = String(component.normalizedType || component.type || s.type || '').toUpperCase(), type = TYPES[word] || TYPES[word.split(/[-_]/)[0]] || (/OLET/.test(word) ? 'OLET' : /BEND/.test(word) ? 'ELBO' : 'RIGID');
    const attributes = { ...(component.rawAttributes || {}), TYPE: type, UXML_COMPONENT_ID: s.componentId };
    for (const key of POINT_KEYS) if (row[key]) attributes[key] = row[key];
    putSizes(attributes, row);
    if (!branches.has(line)) branches.set(line, { name: line, type: 'BRANCH', attributes: { NAME: line }, children: [] });
    branches.get(line).children.push({ name: component.name || `${type} ${s.componentId}`, type, attributes });
  }
  return [...branches.values()];
}

function supportsOf(doc) {
  const anchor = new Map(doc.anchors.map((a) => [a.id, a.point]));
  const children = doc.supports.flatMap((s) => { const at = anchor.get(s.supportAnchorId) || s.point; if (!at) return []; let host = null; try { host = certainHost(s); } catch { host = null; } return [{ name: s.name || s.id, type: 'SUPPORT', attributes: { TYPE: 'ATTA', POS: at, SUPPORT_KIND: s.restraint?.kind || '', ...(host ? { HOST: host.componentId } : {}) } }]; });
  return children.length ? [{ name: 'Supports', type: 'BRANCH', attributes: {}, children }] : [];
}
```

```js
// FILE: stage/ui/JsonViewerUxmlActions.js
import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { serializeUxml } from '../uxml/UxmlFile.js';
import { buildUxmlDocument, sourceModelOf } from '../uxml/UxmlDocument.js';
import { keepEnrichment } from '../uxml/UxmlToStagedTree.js';
import { showToast } from '../../core/toast.js';

// Save UXML and UXML QA. Both use the document made when the file was opened; neither changes it.
export function runJsonViewerUxmlAction(state, mode, download, updateStatus) {
  try {
    const doc = keepEnrichment(state.uxml, state.model), stem = (state.sourceFileName || '3dv-model').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_.-]+/g, '-') || '3dv-model';
    const c = doc.header.connectivity, repairs = doc.header.topologyRepair?.actions?.length || 0;
    const counts = `${doc.segments.length} segments, ${doc.supports.length} supports${c ? `, ${c.connectedGroups} connected groups` : ''}, ${repairs} repairs applied`;
    if (mode === 'audit') {
      const name = `${stem}-connectivity.json`;
      download(name, JSON.stringify({ schema: '3dv-uxml-connectivity-review/v1', source: state.sourceFileName, engineeringQualified: false, summary: c || null, counts, ...sourceReview(state, doc), joinedEnds: doc.header.joinedEnds || null, notes: state.uxmlNotes, leftOut: doc.lossContract, diagnostics: doc.diagnostics }, null, 2), 'application/json');
      state.statusText = `Validated UXML: ${c?.status || 'no connection data in the file'}. ${counts}. Downloaded ${name}`;
    } else {
      download(`${stem}.uxml`, serializeUxml(doc), 'application/xml');
      state.statusText = `Exported ${stem}.uxml: ${counts}`;
    }
    showToast(state.statusText, state.uxmlNotes.length ? 'warn' : 'success', 8000);
  } catch (error) {
    state.statusText = `UXML ${mode === 'audit' ? 'validation' : 'export'} failed: ${error?.message || error}`;
    showToast(state.statusText, 'error', 10000);
  }
  updateStatus();
}

// The full review of connections and groups needs the staged source. Other files get the figures they carry themselves.
function sourceReview(state, doc) {
  const source = repairSource(state);
  if (!source) return {};
  const ids = (doc.header.topologyRepair?.actions || []).map((action) => action.id), { toleranceMm, supportToleranceMm } = state.uxmlRepair || {};
  const result = buildJsonViewerUxml(source, state.sourceFileName, { withoutText: true, repairSelection: ids, toleranceMm, supportToleranceMm, reviewTopology: true });
  return { ...result.audit, groupReview: result.groupReview };
}

export function repairSource(state) { return state.uxmlKind === 'staged-json' && state.uxml ? sourceModelOf(state.uxml) : null; }

export function rebuildUxml(state, source, selection) {
  const made = buildUxmlDocument(source, state.sourceFileName, selection);
  state.uxml = made.doc;
  return made;
}
```

```js
// FILE: stage/render/StageUxmlOverlay.js
import * as THREE from 'three';
import { buildThreeObjectsFromGraphicIR } from '../../vendor/graphic-mapping/three-adapter.js';
import { compileSupportGraphicIR } from '../../vendor/graphic-mapping/supports.js';

// Draws the UXML document over the model: its route as lines, its restraints as symbols. Helpers only, never picked.
const FAMILY = Object.freeze({ REST: 'REST', GUIDE: 'GUIDE', LINESTOP: 'LINE_STOP', ANCHOR: 'ANCHOR', SPRING: 'SPRING_CAN', RESTRAINT: 'AXIS_RESTRAINT' });
const Z_UP = [0, 0, 1], ROUTE_COLOR = 0xff3df2;

export function showStageUxmlOverlay(rendererState, doc, { route = false, restraints = false } = {}) {
  clearStageUxmlOverlay(rendererState);
  if (!rendererState?.scene || !doc || (!route && !restraints)) return { lines: 0, symbols: 0, notDrawn: 0 };
  const group = new THREE.Group(), scale = { mm: 1, m: 0.001 }[rendererState.lastModel?.source?.units] ?? 1, anchors = new Map(doc.anchors.map((a) => [a.id, a.point]));
  group.name = 'STAGE_UXML_OVERLAY'; group.userData = { ignoreBounds: true, stageUxmlHelper: true };
  const counts = { lines: 0, symbols: 0, notDrawn: 0 };
  if (route) group.add(routeLines(doc, anchors, counts));
  if (restraints) group.add(...restraintMeshes(doc, anchors, counts));
  group.scale.setScalar(scale);
  rendererState.uxmlGroup = group; rendererState.scene.add(group);
  return counts;
}

export function clearStageUxmlOverlay(rendererState) {
  const group = rendererState?.uxmlGroup;
  if (!group) return;
  group.removeFromParent();
  group.traverse((object) => { object.geometry?.dispose(); object.material?.dispose(); });
  rendererState.uxmlGroup = null;
}

function routeLines(doc, anchors, counts) {
  const positions = [];
  for (const s of doc.segments) {
    const points = pathOf(s, anchors.get(s.startAnchorId), anchors.get(s.endAnchorId));
    for (let i = 0; i + 1 < points.length; i += 1) positions.push(...points[i], ...points[i + 1]);
    if (points.length) counts.lines += 1;
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ROUTE_COLOR, depthTest: false }));
  // Large plant coordinates lose detail in 32-bit buffers, so the lines are stored around their first point.
  const origin = positions.slice(0, 3);
  lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions.map((v, i) => v - origin[i % 3]), 3));
  lines.position.set(...(origin.length ? origin : [0, 0, 0])); lines.renderOrder = 5;
  return lines;
}

function pathOf(segment, a, b) {
  if (!a || !b) return [];
  const start = [a.x, a.y, a.z], end = [b.x, b.y, b.z], arc = segment.meta?.arc;
  if (!arc?.centerMm || !arc.normal || !arc.sweepRad) return [start, end];
  const centre = new THREE.Vector3(...arc.centerMm), normal = new THREE.Vector3(...arc.normal).normalize(), from = new THREE.Vector3(...start).sub(centre), steps = 12;
  return [start, ...Array.from({ length: steps - 1 }, (_, i) => from.clone().applyAxisAngle(normal, (arc.sweepRad * (i + 1)) / steps).add(centre).toArray()), end];
}

function restraintMeshes(doc, anchors, counts) {
  const byComponent = new Map(doc.segments.map((s) => [s.componentId, s])), drawn = [];
  for (const support of doc.supports) {
    const at = anchors.get(support.supportAnchorId), hosts = support.hostCandidates || [], host = byComponent.get((hosts.find((h) => h.confidence !== 'TOPOLOGY_INFERRED') || hosts[0])?.componentId);
    const a = anchors.get(host?.startAnchorId), b = anchors.get(host?.endAnchorId);
    [support.restraint, ...(support.restraint?.additionalRestraints || [])].forEach((row, slotIndex) => {
      const family = FAMILY[row?.kind];
      if (!at || !family || !a || !b) { counts.notDrawn += 1; return; }
      const direction = String(row.direction || ''), record = { id: support.id, family, gapMm: row.gap ?? undefined, ...(family === 'AXIS_RESTRAINT' ? { axis: direction.replace(/^[+-]/, ''), sign: /^[+-]/.exec(direction)?.[0] || '' } : {}) };
      drawn.push(compileSupportGraphicIR(record, { point: [at.x, at.y, at.z], tangent: [b.x - a.x, b.y - a.y, b.z - a.z], odMm: host.diameter || host.bore || 100, worldUp: Z_UP, slotIndex }));
      counts.symbols += 1;
    });
  }
  return mergeByColor(drawn);
}

// One mesh per colour and symbol block: thousands of single meshes would slow the view down.
function mergeByColor(items) {
  const meshes = [];
  const origin = items[0]?.centerMm || [0, 0, 0], byColor = new Map(), matrix = new THREE.Matrix4(), toOrigin = new THREE.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]);
  const root = buildThreeObjectsFromGraphicIR(THREE, items, { sceneScale: 1 });
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh) return;
    const part = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
    part.applyMatrix4(matrix.multiplyMatrices(toOrigin, object.matrixWorld));
    const color = object.material.color.getHex();
    if (!byColor.has(color)) byColor.set(color, []);
    byColor.get(color).push(part);
  });
  for (const [color, parts] of byColor) {
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const all = new Float32Array(parts.reduce((n, part) => n + part.attributes[name].array.length, 0));
      let offset = 0; for (const part of parts) { all.set(part.attributes[name].array, offset); offset += part.attributes[name].array.length; }
      geometry.setAttribute(name, new THREE.BufferAttribute(all, 3));
    }
    parts.forEach((part) => part.dispose());
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide }));
    mesh.position.set(...origin); meshes.push(mesh);
  }
  root.traverse((object) => object.geometry?.dispose());
  return meshes;
}
```

```js
// FILE: stage/uxml/UxmlPipeline.js
import { buildStageModelFromAttManagedHierarchy } from '../parser/AttManagedHierarchyToStageModel.js';
import { buildUxmlDocument, checkUxmlDocument } from './UxmlDocument.js';
import { parseUxml } from './UxmlFile.js';
import { buildRvmRouteSource } from './RvmRoute.js';
import { completeStagedTree } from './StagedRoute.js';
import { stagedTreeFromUxml } from './UxmlToStagedTree.js';

// Each function returns the StageModel to show, the UXML document behind it, and notes for the Diagnostics panel.
// A model without a pipe route is still shown. Its uxml is null and the note says why.
export function openStagedTree(tree, context) {
  const source = buildStageModelFromAttManagedHierarchy(completeStagedTree(tree), context);
  const made = attempt(() => buildUxmlDocument(source, context.fileName));
  if (!made.doc) return { stageModel: source, uxml: null, uxmlNotes: made.notes };
  return { stageModel: buildStageModelFromAttManagedHierarchy(stagedTreeFromUxml(made.doc), context), uxml: made.doc, uxmlNotes: leftOut(made.doc) };
}

export function openUxmlText(text, context) {
  const uxml = parseUxml(text), { notes } = checkUxmlDocument(uxml);
  return { stageModel: buildStageModelFromAttManagedHierarchy(stagedTreeFromUxml(uxml), context), uxml, uxmlNotes: [...notes.map((message) => note('UXML_CHECK', message)), ...leftOut(uxml)] };
}

export function uxmlFromRvm(stageModel, fileName) {
  const made = attempt(() => {
    const route = buildRvmRouteSource(stageModel);
    return buildUxmlDocument(route.model, fileName, { notExported: route.notExported, joins: route.joins, arcToleranceMm: 4 * route.joins.toleranceMm });
  });
  return { uxml: made.doc || null, uxmlNotes: made.doc ? leftOut(made.doc) : made.notes };
}

function attempt(build) {
  try { return build(); } catch (error) { return { notes: [note('UXML_NOT_MADE', error?.message || String(error))] }; }
}
function note(code, message) { return { severity: 'warning', code, message }; }

// One line per reason, with the number of items.
const LEFT_OUT = Object.freeze({ MISSING_OR_ZERO_ROUTE_PORTS: 'parts without two different end points', TEE_BRANCH_PORT_UNVERIFIED: 'tees whose branch end the source does not state', SUPPORT_HOST_UNRESOLVED: 'supports that touch no pipe in the UXML', NEAR_UNJOINED_ENDPOINTS: 'pairs of ends that are less than 7 mm apart but not the same point, left unjoined' });
function leftOut(doc) {
  const counts = new Map();
  for (const d of doc.diagnostics) if (LEFT_OUT[d.code]) counts.set(LEFT_OUT[d.code], (counts.get(LEFT_OUT[d.code]) || 0) + 1);
  for (const row of doc.lossContract) if (row.code === 'NOT_EXPORTED') { const reason = row.message.slice(row.message.indexOf(': ') + 2); counts.set(reason, (counts.get(reason) || 0) + (row.details?.count || 1)); }
  return [...counts].map(([reason, count]) => note('UXML_LEFT_OUT', `${count}: ${reason}`));
}
```

```js
// FILE: docs/uxml-in-the-json-tab.md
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
RVM numbers are rounded; the largest such move is in `header.joinedEnds`. Supports in an RVM state neither type nor
point, so they are listed as left out. Not yet tried on a real plant file.

**Not in the UXML.** Items without two different end points, supports that touch no pipe, and restraint types the source
does not state (`UNKNOWN`). They are counted in Diagnostics and in UXML QA.

Checks: `tests/uxml/` (see `docs/handover/PLAN.md`).
```

```edit
// EDIT: stage/parser/RvmPrimitiveParamsDecoder.js
<<<<
export const RVM_PRIMITIVE_PARAM_SUPPORTED_CODES = Object.freeze([2, 4, 7, 8, 9, 11]);
====
export const RVM_PRIMITIVE_PARAM_SUPPORTED_CODES = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

// Codes whose values are read in order: [name, scale it takes]. An angle takes none.
const PLAIN_PARAMS = Object.freeze({
  1: [['bottomX', 'x'], ['bottomY', 'y'], ['topX', 'x'], ['topY', 'y'], ['offsetX', 'x'], ['offsetY', 'y'], ['height', 'z']],
  3: [['innerRadius', 'avg'], ['outerRadius', 'avg'], ['height', 'z'], ['angleRad', null]],
  5: [['baseRadius', 'avg'], ['height', 'z']],
  6: [['baseRadius', 'avg'], ['height', 'z']],
  10: [['startX', 'x'], ['endX', 'x']],
});
>>>>
<<<<
  if (nativeCode === 11) return { decoded: false, reason: 'code11-routed-to-facet-group-decoder' };
====
  if (nativeCode === 11) return { decoded: false, reason: 'code11-routed-to-facet-group-decoder' };
  if (PLAIN_PARAMS[nativeCode]) return decodePlainParams(nativeCode, values, scale);
>>>>
<<<<
function finite(value) {
====
function decodePlainParams(code, values, scale) {
  const names = PLAIN_PARAMS[code];
  const numbers = names.map((_, index) => finite(values[index]));
  if (!numbers.every(Number.isFinite)) return { decoded: false, reason: `code${code}-requires-${names.length}-values` };
  return { decoded: true, ...Object.fromEntries(names.map(([name, axis], index) => [name, numbers[index] * (axis ? scale[axis] : 1)])) };
}

function finite(value) {
>>>>
```

```edit
// EDIT: stage/parser/RvmStageModelEmitter.js
<<<<
function renderKindFor(code) { return ({ 2: 'BOX',
====
function renderKindFor(code) { return ({ 1: 'NATIVE_SHAPE', 3: 'NATIVE_SHAPE', 5: 'NATIVE_SHAPE', 6: 'NATIVE_SHAPE', 10: 'NATIVE_SHAPE', 2: 'BOX',
>>>>
```

```edit
// EDIT: stage/contracts/StageConstants.js
<<<<
  'FACET_GROUP',
  'MESH_CHUNK',
====
  'FACET_GROUP',
  'NATIVE_SHAPE',
  'MESH_CHUNK',
>>>>
```

```edit
// EDIT: stage/contracts/StageRenderRecipes.js
<<<<
  primitiveRecipe('primitive-mesh-chunk-native', 'MESH_CHUNK', 'any', true, false, 'mesh-chunk'),
====
  primitiveRecipe('primitive-native-shape', 'NATIVE_SHAPE', 'any', true, false, 'procedural'),
  primitiveRecipe('primitive-mesh-chunk-native', 'MESH_CHUNK', 'any', true, false, 'mesh-chunk'),
>>>>
<<<<
  MESH_CHUNK: recipeById('primitive-mesh-chunk-native'),
====
  NATIVE_SHAPE: recipeById('primitive-native-shape'),
  MESH_CHUNK: recipeById('primitive-mesh-chunk-native'),
>>>>
```

```edit
// EDIT: stage/render/StageRenderPlan.js
<<<<
const NATIVE_GEOMETRY_RENDER_KINDS = Object.freeze(['CYLINDER', 'BOX', 'SPHERE']);
====
const NATIVE_GEOMETRY_RENDER_KINDS = Object.freeze(['CYLINDER', 'BOX', 'SPHERE', 'NATIVE_SHAPE']);
>>>>
```

```edit
// EDIT: stage/render/StagePreviewGeometry.js
<<<<
import * as THREE from 'three';
====
import * as THREE from 'three';
import { facetGeometry, nativeShapeObject, snoutGeometry } from './StageNativeShapes.js';
>>>>
<<<<
  if (entry.renderKind === 'ELBOW') return elbowObject(entry, primitive);
====
  if (entry.renderKind === 'ELBOW') return elbowObject(entry, primitive);
  if (entry.renderKind === 'NATIVE_SHAPE') return nativeShapeObject(primitive?.native?.code, primitive?.nativeParams || {}, placementMatrix(primitive), COLORS.native);
>>>>
<<<<
  if (isIdentity) return null;
====
  if (isIdentity && !(primitive?.native?.code > 0)) return null;
>>>>
<<<<
    const geometry = new THREE.CylinderGeometry(Math.max(radiusTop, 0.0001), Math.max(radiusBottom, 0.0001), height, 24, 1);
    geometry.rotateX(Math.PI / 2);
    return placedMesh(geometry, placement, COLORS.native);
====
    return placedMesh(snoutGeometry(params), placement, COLORS.native);
>>>>
<<<<
  const geometry = facetGroupGeometry(facetGroup, transform3x4);
  if (!geometry) return facetProxy(entry.bboxWorld);
  const mesh = new THREE.Mesh(geometry, material(COLORS.box));
  return mesh;
====
  const geometry = facetGeometry(facetGroup);
  if (!geometry) return facetProxy(entry.bboxWorld);
  if (isMatrix3x4(transform3x4)) geometry.applyMatrix4(matrix4FromCppMat3x4(transform3x4));
  const mesh = new THREE.Mesh(geometry, material(COLORS.box));
  mesh.material.side = THREE.DoubleSide; // Facets in an RVM may be wound either way.
  return mesh;
>>>>
```

```edit
// EDIT: stage/parser/RvmWideRecordReader.js
<<<<
    records: { total: 0, byTag: emptyTagCounts() },
    hierarchy: { balanced: false,
====
    records: { total: 0, byTag: emptyTagCounts() },
    skippedRecords: {},
    hierarchy: { balanced: false,
>>>>
<<<<
    if (!record.ok) return stop(report, record.code, record.message, 'error');
====
    if (!record.ok) {
      const next = skippedRecordEnd(view, offset, report);
      if (!next) return stop(report, record.code, record.message, 'error');
      state.seen.add(offset); state.index += 1; offset = next;
      continue;
    }
>>>>
<<<<
    finishHierarchy(report);
  } catch
====
    finishHierarchy(report);
    for (const [tag, count] of Object.entries(report.skippedRecords)) report.warnings.push(diag('RVM_WIDE_READER_RECORD_SKIPPED', `${count} ${tag} record(s) of an unknown type were stepped over`, 'warning'));
  } catch
>>>>
<<<<
function applyRecord(view, report, state, record) {
====
// A record type this reader does not know (for example INSU) is stepped over by its own stated end, and counted.
function skippedRecordEnd(view, offset, report) {
  const tag = readWideTag(view, offset);
  const next = tag && offset + 20 <= view.byteLength ? view.getUint32(offset + 16, false) : 0;
  if (next <= offset || !readWideTag(view, next)) return 0;
  report.skippedRecords[tag] = (report.skippedRecords[tag] || 0) + 1;
  return next;
}

function applyRecord(view, report, state, record) {
>>>>
```

```edit
// EDIT: stage/export/JsonViewerUxmlGeometry.js
<<<<
export function circularElbow(start,corner,end) {
====
export function circularElbow(start,corner,end,tolerance=0.01) {
>>>>
<<<<
Math.abs(l1-l2)>Math.max(0.01,
====
Math.abs(l1-l2)>Math.max(tolerance,
>>>>
<<<<
Math.abs(distance(center,end)-radius)>0.02) return null;
====
Math.abs(distance(center,end)-radius)>2*tolerance) return null;
>>>>
```

```edit
// EDIT: stage/export/JsonViewerUxmlExport.js
<<<<
    if(type!=='SUPPORT'&&(!start||!end||distance(start,end)<=0.001)){
====
    // An olet has no length along its own pipe. Its route is the leg from the pipe to the branch.
    if(type==='OLET'&&pos&&bp&&distance(pos,bp)>0.001){rec.start=pos;rec.end=bp;rec.attributes={...a,OUTSIDE_DIAMETER_MM:a.BRANCH_OD_MM,WALL_THICKNESS_MM:a.BRANCH_WALL_MM,ABORE:a.BBORE};records.push(rec);continue;}
    if(type!=='SUPPORT'&&(!start||!end||distance(start,end)<=0.001)){
>>>>
<<<<
    const key=rec.lineKey+'|'+pt
====
    const key=(model.source?.joinCoincidentEnds?'':rec.lineKey)+'|'+pt
>>>>
<<<<
meta.sourceOutletBoreMm=outlet.nominalBore;
====
meta.sourceOutletBoreMm=outlet.nominalBore;if(outlet.diameter)meta.outletOdMm=outlet.diameter;
>>>>
<<<<
      const arc=circularElbow(rec.start,rec.pos,rec.end);
====
      const arc=circularElbow(rec.start,rec.pos,rec.end,options.arcToleranceMm);
>>>>
<<<<
text:serializeJsonViewerUxml(graph),fileName
====
text:options.withoutText?'':serializeJsonViewerUxml(graph),fileName
>>>>
```

```edit
// EDIT: stage/parser/AttManagedHierarchyToStageModel.js
<<<<
  const arriveRadius = boreRadiusMm(rawAttrs.ABORE) ?? boreRadiusMm(rawAttrs.HBOR) ?? DEFAULT_RADIUS_MM;
  const leaveRadius = boreRadiusMm(rawAttrs.LBORE) ?? boreRadiusMm(rawAttrs.TBOR) ?? arriveRadius;
====
  const arriveRadius = boreRadiusMm(rawAttrs.ABORE) ?? boreRadiusMm(rawAttrs.OUTSIDE_DIAMETER_MM) ?? boreRadiusMm(rawAttrs.HBOR) ?? DEFAULT_RADIUS_MM;
  const leaveRadius = boreRadiusMm(rawAttrs.LBORE) ?? boreRadiusMm(rawAttrs.OUTLET_OD_MM) ?? boreRadiusMm(rawAttrs.TBOR) ?? arriveRadius;
  const branchRadius = boreRadiusMm(rawAttrs.BBORE) ?? boreRadiusMm(rawAttrs.BRANCH_OD_MM);
>>>>
<<<<
      buildTee(out, emit, start, end, pos, radius);
====
      buildTee(out, emit, start, end, pos, radius, pointFromAttr(rawAttrs.BPOS), branchRadius);
>>>>
<<<<
    case 'OLET':
      if (hasSpan)
====
    case 'OLET':
      if (pointFromAttr(rawAttrs.BPOS) && pos && distance(pos, pointFromAttr(rawAttrs.BPOS)) > MIN_SEGMENT_LENGTH_MM) out.push(emit((next, n) => conePrimitive(next(), n, pos, pointFromAttr(rawAttrs.BPOS), (branchRadius ?? radius * 0.5) * 1.5, branchRadius ?? radius * 0.5, 'oletLeg')));
      else if (hasSpan)
>>>>
<<<<
    const point = quadraticBezier(start, control, end, i / segments);
====
    const point = arcPoint(start, control, end, i / segments) || quadraticBezier(start, control, end, i / segments);
>>>>
<<<<
function buildTee(out, emit, start, end, pos, radius) {
  if (start && end && distance(start, end) > MIN_SEGMENT_LENGTH_MM) {
    out.push(emit((next, n) => cylinderPrimitive(next(), n, start, end, radius)));
    const runAxis = normalize(subtract(end, start));
    const branchDir = perpendicular(runAxis);
    const branchStart = pos || midpoint(start, end);
    const branchLength = Math.max(distance(start, end) * 0.5, radius * 3);
    const branchEnd = addScaled(branchStart, branchDir, branchLength);
    out.push(emit((next, n) => cylinderPrimitive(next(), n, branchStart, branchEnd, Math.max(radius * 0.92, radius - 4))));
    return;
  }
====
// The route goes through the centre, because it may enter a tee by its branch. No leg is drawn when the source does not say where it goes.
function buildTee(out, emit, start, end, pos, radius, branchEnd, branchRadius) {
  if (start && end && distance(start, end) > MIN_SEGMENT_LENGTH_MM) {
    const centre = pos || midpoint(start, end);
    for (const [port, size] of [[start, radius], [end, radius], [branchEnd, branchRadius ?? radius]]) {
      if (port && distance(centre, port) > MIN_SEGMENT_LENGTH_MM) out.push(emit((next, n) => cylinderPrimitive(next(), n, centre, port, size)));
    }
    return;
  }
>>>>
<<<<
function quadraticBezier(a, control, b, t) {
====
// Point on the circle that touches both straight pipes. Null when the two tangent lengths differ or the pipes are in line.
function arcPoint(start, corner, end, t) {
  const l1 = distance(start, corner), l2 = distance(corner, end);
  if (l1 < 1 || l2 < 1 || Math.abs(l1 - l2) > 1) return null;
  const u = normalize(subtract(start, corner)), v = normalize(subtract(end, corner)), cosine = Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y + u.z * v.z));
  const half = Math.acos(cosine) / 2;
  if (half < 0.01 || half > Math.PI / 2 - 0.001) return null;
  const centre = addScaled(corner, normalize(addScaled(u, v, 1)), l1 / Math.cos(half)), sweep = Math.PI - 2 * half;
  const a = subtract(start, centre), b = subtract(end, centre), k = Math.sin(sweep);
  return addScaled(addScaled(centre, a, Math.sin((1 - t) * sweep) / k), b, Math.sin(t * sweep) / k);
}

function quadraticBezier(a, control, b, t) {
>>>>
```

```edit
// EDIT: stage/worker/StageWorkerRuntime.js
<<<<
import { buildStageModelFromAttManagedHierarchy } from '../parser/AttManagedHierarchyToStageModel.js';
====
import { openStagedTree, openUxmlText, uxmlFromRvm } from '../uxml/UxmlPipeline.js';
import { isUxmlText } from '../uxml/UxmlFile.js';
>>>>
<<<<
  const parsed = parseStageJson(job);
  if (!parsed.ok) return fail(runtime, messages, parsed.error.message, parsed.error.code, parsed.error.context);
  const classified = classifyStageJsonInput(parsed.stageModel);
  const stageModel = classified.kind === 'att-managed-hierarchy'
    ? buildStageModelFromAttManagedHierarchy(parsed.stageModel, { fileName: job?.fileName || '', fileSize: job?.fileSize, fileHash: job?.fileHash })
    : parsed.stageModel;
====
  const opened = openStageText(job);
  if (!opened.ok) return fail(runtime, messages, opened.error.message, opened.error.code, opened.error.context);
  const { stageModel, uxml = null, uxmlNotes = [] } = opened;
>>>>
<<<<
  return acceptedOutput(runtime, messages, stageModel, manifest, renderPlan, job);
}
====
  return acceptedOutput(runtime, messages, stageModel, manifest, renderPlan, job, { uxml, uxmlNotes });
}

// The text is a UXML file, a staged JSON tree, or a saved StageModel. The first two are shown from a UXML document.
function openStageText(job) {
  const context = { fileName: job?.fileName || '', fileSize: job?.fileSize, fileHash: job?.fileHash };
  if (isUxmlText(job?.text)) {
    try { return { ok: true, ...openUxmlText(job.text, context) }; } catch (error) { return { ok: false, error: { message: error?.message || String(error), code: error?.code || 'UXML_OPEN_FAILED', context: { fileName: context.fileName } } }; }
  }
  const parsed = parseStageJson(job);
  if (parsed.ok && classifyStageJsonInput(parsed.stageModel).kind === 'att-managed-hierarchy') return { ok: true, ...openStagedTree(parsed.stageModel, context) };
  return parsed;
}
>>>>
<<<<
rvmEvidenceValidation: pipeline.validation });
====
rvmEvidenceValidation: pipeline.validation, ...uxmlFromRvm(pipeline.stageModel, job?.fileName || 'model.rvm') });
>>>>
```

```edit
// EDIT: stage/ui/JsonViewerUxmlRepairDialog.js
<<<<
import { buildJsonViewerUxml, requiresJsonViewerUxmlSourceAxis } from '../export/JsonViewerUxmlExport.js';
====
import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { STATED_REPAIRS } from '../uxml/UxmlDocument.js';
import { rebuildUxml, repairSource } from './JsonViewerUxmlActions.js';
>>>>
<<<<
    const model=state.model,previous=currentUxmlRepair(state);
    const up=previous?.sourceUp??(requiresJsonViewerUxmlSourceAxis(model)?window.prompt('UXML source elevation axis: enter +Z or +Y (no default).',''):undefined);
    if(up===null)return;
    const sourceUp=up?.trim().toUpperCase(),options={sourceUp,previewRepair:true,
====
    const model=state.model,previous=currentUxmlRepair(state),source=repairSource(state);
    if(!source)throw Error('only a staged JSON opened in this session can be repaired');
    const options={previewRepair:true,
>>>>
<<<<
    let base=buildJsonViewerUxml(model,state.sourceFileName,options),preview=null;
====
    let base=buildJsonViewerUxml(source,state.sourceFileName,options),preview=null;
>>>>
<<<<
options.supportToleranceMm=Number(supportTol.value);base=buildJsonViewerUxml(model,
====
options.supportToleranceMm=Number(supportTol.value);base=buildJsonViewerUxml(source,
>>>>
<<<<
      const r=buildJsonViewerUxml(model,
====
      const r=buildJsonViewerUxml(source,
>>>>
<<<<
      checkModel();const ids=selected(),review=buildJsonViewerUxml(model,
====
      checkModel();const ids=selected(),review=buildJsonViewerUxml(source,
>>>>
<<<<
input.disabled=Boolean(row.blocked);
====
const stated=STATED_REPAIRS.includes(key);input.disabled=Boolean(row.blocked)||stated;
>>>>
<<<<
          input.checked=!row.blocked&&(initialIds?initialIds.includes(row.id):key==='exactJoins');input.onchange=invalidate;
====
          input.checked=!row.blocked&&(stated||Boolean(initialIds?.includes(row.id)));input.onchange=invalidate;
>>>>
<<<<
        if(key!=='gapJoins'&&key!=='supportReferences'){
====
        if(STATED_REPAIRS.includes(key))section.append(element('p','Always applied: two references in the source agree on each of these.'));
        else if(key!=='gapJoins'&&key!=='supportReferences'){
>>>>
<<<<
      state.uxmlRepair={model,sourceUp,toleranceMm:options.toleranceMm,
====
      rebuildUxml(state,source,{repairSelection:preview.ids,toleranceMm:options.toleranceMm,supportToleranceMm:options.supportToleranceMm});
      state.uxmlRepair={model,toleranceMm:options.toleranceMm,
>>>>
<<<<
    reset.onclick=()=>{state.uxmlRepair=null;
====
    reset.onclick=()=>{state.uxmlRepair=null;rebuildUxml(state,source,{});
>>>>
```

```edit
// EDIT: stage/ui/JsonViewerInteractionController.js
<<<<
    if (action === 'export-converter-json') return api.downloadConverterJson();
====
    if (action === 'export-converter-json') return api.downloadConverterJson();
    if (action === 'export-uxml') return api.downloadUxml();
    if (action === 'validate-uxml') return api.validateUxml();
    if (action === 'repair-uxml') return api.repairUxml();
    if (action === 'show-uxml-route' || action === 'show-uxml-restraints') return api.toggleUxmlOverlay(action === 'show-uxml-route' ? 'route' : 'restraints');
>>>>
```

```edit
// EDIT: stage/ui/JsonViewerShell.js
<<<<
'Open Stage JSON', 'open-stage-json');
====
'Open UXML / Staged JSON', 'open-stage-json');
>>>>
<<<<
fileInput.accept = '.json,application/json';
====
fileInput.accept = '.uxml,.json,application/json';
>>>>
<<<<
  const exportSnapshotButton = iconButton(
====
  const exportUxmlButton = iconButton('export', 'Save UXML', 'export-uxml', 'Save the model as a UXML file');
  const validateUxmlButton = iconButton('export', 'UXML QA', 'validate-uxml', 'Save a check of the UXML: connections, joins and what was left out');
  const repairUxmlButton = iconButton('export', 'UXML Repair', 'repair-uxml', 'Review and choose repairs. Only for a staged JSON opened in this session');
  const uxmlRouteButton = iconButton('axis', 'Route', 'show-uxml-route', 'Show the pipe route of the UXML as lines over the model');
  const uxmlRestraintsButton = iconButton('axis', 'Restraints', 'show-uxml-restraints', 'Show the restraints of the UXML as symbols');
  const exportSnapshotButton = iconButton(
>>>>
<<<<
    commandGroup('Exports', [
====
    commandGroup('UXML', [exportUxmlButton, validateUxmlButton, repairUxmlButton, uxmlRouteButton, uxmlRestraintsButton]),
    commandGroup('Exports', [
>>>>
<<<<
  return { shell, toolbar, navRow, disposeToolbarOverflow,
====
  return { shell, toolbar, navRow, exportUxmlButton, validateUxmlButton, repairUxmlButton, uxmlRouteButton, uxmlRestraintsButton, disposeToolbarOverflow,
>>>>
```

```edit
// EDIT: tabs/viewer3d-json-tab-renderer.js
<<<<
import { openConverterJsonDialog } from '../stage/ui/JsonViewerConverterJsonDialog.js';
====
import { openConverterJsonDialog } from '../stage/ui/JsonViewerConverterJsonDialog.js';
import { runJsonViewerUxmlAction } from '../stage/ui/JsonViewerUxmlActions.js';
import { showJsonViewerUxmlRepair } from '../stage/ui/JsonViewerUxmlRepairDialog.js';
import { showStageUxmlOverlay } from '../stage/render/StageUxmlOverlay.js';
>>>>
<<<<
function clearLoadedModel(state, sourceName = '') { state.model = null;
====
function clearUxml(state) { state.uxml = null; state.uxmlKind = ''; state.uxmlNotes = []; state.uxmlRepair = null; }
function clearLoadedModel(state, sourceName = '') { clearUxml(state); state.model = null;
>>>>
<<<<
  handles.downloadButton.disabled = !state.model;
====
  handles.downloadButton.disabled = !state.model;
  for (const button of [handles.exportUxmlButton, handles.validateUxmlButton, handles.uxmlRouteButton, handles.uxmlRestraintsButton]) button.disabled = !state.uxml;
  handles.repairUxmlButton.disabled = !state.uxml || state.uxmlKind !== 'staged-json';
>>>>
<<<<
renderStagePreview(preview, state.model, state.renderPlan); syncColors(handles, state);
====
renderStagePreview(preview, state.model, state.renderPlan); syncColors(handles, state); syncUxmlOverlay(handles, state);
>>>>
<<<<
function acceptModel(model, sourceName, state,
====
// Draws or clears the UXML lines and symbols to match the two buttons.
function syncUxmlOverlay(handles, state) {
  handles.uxmlRouteButton.classList.toggle('is-active', state.uxmlOverlay.route);
  handles.uxmlRestraintsButton.classList.toggle('is-active', state.uxmlOverlay.restraints);
  return state.previewRenderer ? showStageUxmlOverlay(state.previewRenderer, state.uxml, state.uxmlOverlay) : null;
}
function toggleUxmlOverlay(what, handles, state) {
  if (!state.uxml) { state.statusText = 'UXML: open a UXML, staged JSON or RVM file with pipes first'; return updateStatus(handles, state); }
  state.uxmlOverlay[what] = !state.uxmlOverlay[what];
  const drawn = syncUxmlOverlay(handles, state);
  if (!state.uxmlOverlay[what]) state.statusText = `UXML ${what}: off`;
  else state.statusText = what === 'route' ? `UXML route: ${drawn.lines} segments` : `UXML restraints: ${drawn.symbols} shown, ${drawn.notDrawn} without a stated type or pipe`;
  requestStagePreviewRender(state.previewRenderer); updateStatus(handles, state);
}

function acceptModel(model, sourceName, state,
>>>>
<<<<
  appendWorkerMessages(result, state); if (!result?.ok) return applyWorkerFailure(result, handles, state, mode);
====
  appendWorkerMessages(result, state); if (!result?.ok) return applyWorkerFailure(result, handles, state, mode);
  Object.assign(state, { uxml: result.uxml || null, uxmlKind: mode === 'rvm-binary' ? 'rvm' : /\.uxml$/i.test(sourceName) ? 'uxml' : 'staged-json', uxmlNotes: result.uxmlNotes || [], uxmlRepair: null });
  state.workerDiagnostics.push(...state.uxmlNotes);
>>>>
<<<<
handoff?.statusText || 'Worker accepted Stage JSON');
====
loadedText(result, handoff));
>>>>
<<<<
function applyWorkerFailure(result, handles, state, mode = 'stage-json') {
====
function loadedText(result, handoff) {
  const report = result.readerReport, skipped = Object.values(report?.skippedRecords || {}).reduce((sum, n) => sum + n, 0), stopped = report?.errors?.length;
  const parts = [stopped ? `RVM read only in part: ${report.errors[0].message || report.errors[0].code}` : handoff?.statusText || 'Worker accepted Stage JSON'];
  if (skipped) parts.push(`${skipped} records of unknown type stepped over.`);
  parts.push(result.uxml ? `UXML: ${result.uxml.segments.length} segments, ${result.uxml.supports.length} supports.` : 'No UXML: see Diagnostics.');
  return parts.join(' ');
}
function applyWorkerFailure(result, handles, state, mode = 'stage-json') {
>>>>
<<<<
  const stageJson = params.get('stageJson');
====
  const stageJson = params.get('stageJson') || params.get('uxml');
>>>>
<<<<
state.workerDiagnostics = []; state.workerDiagnosticKeys = new Set(); state.activeJobId = ''; acceptModel(createSample
====
state.workerDiagnostics = []; state.workerDiagnosticKeys = new Set(); state.activeJobId = ''; clearUxml(state); acceptModel(createSample
>>>>
<<<<
  const state = { model: null, renderPlan: null,
====
  const state = { uxml: null, uxmlKind: '', uxmlNotes: [], uxmlRepair: null, uxmlOverlay: { route: false, restraints: false }, model: null, renderPlan: null,
>>>>
<<<<
    downloadSnapshot: () => downloadSnapshot(handles, state),
====
    downloadUxml: () => runJsonViewerUxmlAction(state, 'export', downloadBlob, () => updateStatus(handles, state)),
    validateUxml: () => runJsonViewerUxmlAction(state, 'audit', downloadBlob, () => updateStatus(handles, state)),
    repairUxml: () => showJsonViewerUxmlRepair(state, () => { syncUxmlOverlay(handles, state); updateStatus(handles, state); }),
    toggleUxmlOverlay: (what) => toggleUxmlOverlay(what, handles, state),
    downloadSnapshot: () => downloadSnapshot(handles, state),
>>>>
```

```edit
// EDIT: converters/rmss-attribute-parser.js
<<<<
  merged.push(...tailPipes);
  return merged;
}
====
  merged.push(...tailPipes);
  // Inline instruments are not routed, so a pipe is also made through them. The instrument itself owns that length.
  const parts = children.filter((child) => child?.type !== 'SUPPORT' && child?.attributes?.APOS && child.attributes.LPOS);
  const same = (p, q) => coordDistance(p, q) < 0.01;
  const throughPart = (pipe) => parts.some(({ attributes: a }) => (same(pipe.APOS, a.APOS) && same(pipe.LPOS, a.LPOS)) || (same(pipe.APOS, a.LPOS) && same(pipe.LPOS, a.APOS)));
  return merged.filter((node) => node.attributes?.AUTO_GENERATED_PIPE !== 'true' || !throughPart(node.attributes));
}
>>>>
```

```edit
// EDIT: core/app-standalone-runtime.js
<<<<
  defaultTab: 'viewer3d',
====
  defaultTab: 'viewer3d-json',
>>>>
```

```edit
// EDIT: config/tab-visibility.json
<<<<
  "hiddenTabs": []
====
  "hiddenTabs": ["viewer3d", "viewer3d-rvm"]
>>>>
```

```edit
// EDIT: tests/rvm-primitive-payload-decoder.test.js
<<<<
const unsupported = makeOnePrimitiveReport(1, [1, 2, 3, 4, 5, 6, 7]);
====
const pyramid = makeOnePrimitiveReport(1, [1, 2, 3, 4, 5, 6, 7]).report.decodedPrimitives[0].nativeParams;
assert.deepEqual([pyramid.bottomX, pyramid.bottomY, pyramid.topX, pyramid.topY, pyramid.offsetX, pyramid.offsetY, pyramid.height], [1, 2, 3, 4, 5, 6, 7]);

const unsupported = makeOnePrimitiveReport(12, [1, 2, 3, 4, 5, 6, 7]);
>>>>
<<<<
assert.equal(unsupported.report.coverage.unsupportedByCode['1'], 1);
====
assert.equal(unsupported.report.coverage.unsupportedByCode['12'], 1);
>>>>
```

```edit
// EDIT: tests/rvm-facet-group-payload-decoder.test.js
<<<<
const unsupported = makeReport([primitive(1, [1, 2, 3, 4, 5, 6, 7])]).report;
====
const unsupported = makeReport([primitive(12, [1, 2, 3, 4, 5, 6, 7])]).report;
>>>>
<<<<
assert.equal(unsupported.coverage.unsupportedByCode['1'], 1);
====
assert.equal(unsupported.coverage.unsupportedByCode['12'], 1);
>>>>
```

```edit
// EDIT: tests/viewer3d-json-rvm-evidence-ui-summary.test.js
<<<<
0, 0, 0, 1, 1, 1, 1, 2, 3] }; }
====
0, 0, 0, 1, 1, 1, 1, 2, 3, 4, 0, 0, 5] }; }
>>>>
<<<<
  assert.equal(summary.counts.decodedPrimitives, 2);
  assert.equal(summary.counts.unsupportedPrimitives, 1);
====
  assert.equal(summary.counts.decodedPrimitives, 3);
  assert.equal(summary.counts.unsupportedPrimitives, 0);
>>>>
<<<<
row.code === '1' && row.status === 'diagnostic'));
====
row.code === '1' && row.status === 'decoded'));
>>>>
```

```edit
// EDIT: tests/standalone-static.test.js
<<<<
!file.startsWith('tests/') && !file.startsWith('scripts/'))) {
====
!file.startsWith('tests/') && !file.startsWith('scripts/') && file !== 'vendor/uxml-axes/uxml-axes.test.mjs')) {
>>>>
```

```edit
// EDIT: tests/viewer3d-json-tab-shell.test.js
<<<<
assert.match(combined, /Open Stage JSON/);
====
assert.match(combined, /Open UXML \/ Staged JSON/);
>>>>
<<<<
exportConverterJsonButton, exportUxmlButton, validateUxmlButton, repairUxmlButton, exportSnapshotButton\]\)/);
====
exportConverterJsonButton, exportSnapshotButton\]\)/);
assert.match(shellSource, /commandGroup\('UXML', \[exportUxmlButton, validateUxmlButton, repairUxmlButton, uxmlRouteButton, uxmlRestraintsButton\]\)/);
>>>>
```

```edit
// EDIT: docs/3d-json-viewer-uxml-export.md
<<<<
# 3DV → PipeComponentData UXML export
====
# 3DV → PipeComponentData UXML export

> The buttons and the opening of files have changed since this was written: see
> [UXML in the 3D Json Viewer tab](uxml-in-the-json-tab.md). The repair rules and the figures for the plain export
> below still describe `stage/export/`.
>>>>
```

```edit
// EDIT: README.md
<<<<
- 3D Viewer (`viewer3d`)
- 3D RVM Viewer (`viewer3d-rvm`)
- 3D Json Viewer (`viewer3d-json`)
====
- 3D Json Viewer (`viewer3d-json`): opens UXML, staged JSON and RVM, see [docs/uxml-in-the-json-tab.md](docs/uxml-in-the-json-tab.md)
- 3D Viewer (`viewer3d`) and 3D RVM Viewer (`viewer3d-rvm`): hidden in `config/tab-visibility.json`, to be retired, see [docs/RETIRED.md](docs/RETIRED.md)
>>>>
```

```edit
// EDIT: package.json
<<<<
    "test:uxml:browser": "node tests/viewer3d-json-uxml-browser.mjs"
====
    "test:uxml:browser": "node tests/uxml/browser-check.mjs . data/tmp-verify-managed-stage.json tests/uxml/known.rvm uxml-browser-evidence"
>>>>
```

```edit
// EDIT: .github/workflows/uxml-export-check.yml
<<<<
      - 'stage/export/JsonViewerUxml*.js'
====
      - 'stage/**'
      - 'vendor/uxml-axes/**'
      - 'vendor/graphic-mapping/**'
      - 'converters/rmss-attribute-parser.js'
      - 'tests/uxml/**'
      - 'stage/export/JsonViewerUxml*.js'
>>>>
<<<<
          node --test tests/viewer3d-json-tab-shell.test.js
====
          node --test tests/viewer3d-json-tab-shell.test.js
          node --test vendor/uxml-axes/uxml-axes.test.mjs
          node tests/uxml/uxml-cases.mjs "$PWD" data/tmp-verify-managed-stage.json tests/uxml/known.rvm
          node tests/uxml/import-check.mjs "$PWD" data/tmp-verify-managed-stage.json tests/uxml/known.rvm "$PIPECOMPONENTDATA_CHECKOUT"
>>>>
<<<<
          python -m http.server 8081 --bind 127.0.0.1 > "$RUNNER_TEMP/3dv-preview.log" 2>&1 &
          server=$!
          (cd ../pipecomponentdata && python -m http.server 8082 --bind 127.0.0.1) > "$RUNNER_TEMP/pipecd-preview.log" 2>&1 &
          target=$!
          trap 'kill "$server" "$target" 2>/dev/null || true' EXIT
          for i in {1..30}; do curl -fsS http://127.0.0.1:8081/ >/dev/null && curl -fsS http://127.0.0.1:8082/pipetools/index.html >/dev/null && break; sleep 1; done
          PIPECOMPONENTDATA_URL="http://127.0.0.1:8082/pipetools/index.html?fresh=1" NODE_PATH="$RUNNER_TEMP/3dv-browser/node_modules" THREE_PACKAGE_ROOT="$RUNNER_TEMP/3dv-browser/node_modules/three" npm run test:uxml:browser
          THREEDV_EVIDENCE="$GITHUB_WORKSPACE/uxml-browser-evidence/large-review" NODE_PATH="$RUNNER_TEMP/3dv-browser/node_modules" THREE_PACKAGE_ROOT="$RUNNER_TEMP/3dv-browser/node_modules/three" node tests/viewer3d-json-uxml-large-review-browser.mjs
====
          export NODE_PATH="$RUNNER_TEMP/3dv-browser/node_modules" THREE_PACKAGE_ROOT="$RUNNER_TEMP/3dv-browser/node_modules/three"
          node tests/uxml/browser-check.mjs . data/tmp-verify-managed-stage.json tests/uxml/known.rvm "$THREEDV_EVIDENCE"
>>>>
```

```js
// TOOL: overlay.mjs
// Serves the FILE and EDIT blocks of the plan from memory on top of a clean checkout. Writes nothing.
// OROOT = checkout, PLAN = this document, PR1 = checkout of PR #1, KIT = uxml-axes.mjs, MAPKIT = folder src/graphic-mapping of the kit
import fs, { readFileSync, readdirSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { OROOT, PLAN, PR1, KIT, MAPKIT } = process.env, served = new Map(), plan = readFileSync(PLAN, 'utf8');
const copy = (from, to) => served.set(`${OROOT}/${to}`, readFileSync(from, 'utf8'));
if (PR1) for (const dir of ['stage/export', 'stage/ui']) for (const f of readdirSync(`${PR1}/${dir}`)) if (/^JsonViewerUxml/.test(f)) copy(`${PR1}/${dir}/${f}`, `${dir}/${f}`);
if (PR1) copy(`${PR1}/tests/viewer3d-json-tab-shell.test.js`, 'tests/viewer3d-json-tab-shell.test.js');
if (KIT) copy(KIT, 'vendor/uxml-axes/uxml-axes.mjs');
if (MAPKIT) for (const f of readdirSync(MAPKIT)) copy(`${MAPKIT}/${f}`, `vendor/graphic-mapping/${f}`);
for (const [, kind, file, body] of plan.matchAll(/```(?:js|edit)\n\/\/ (FILE|EDIT): (\S+)\n([\s\S]*?)\n```/g)) {
  const target = `${OROOT}/${file}`;
  if (kind === 'FILE') { served.set(target, body); continue; }
  let code = served.get(target) ?? readFileSync(target, 'utf8');
  for (const [, find, put] of body.matchAll(/<<<<\n([\s\S]*?)\n====\n([\s\S]*?)\n>>>>/g)) {
    const count = code.split(find).length - 1;
    if (count !== 1) throw new Error(`${file}: the text to find occurs ${count} times: ${find.slice(0, 90)}`);
    code = code.replace(find, () => put);
  }
  served.set(target, code);
}
globalThis.servedFiles = served;
// Tests also read source files as text.
const readFile = fs.readFileSync, exists = fs.existsSync, key = (f) => (f instanceof URL ? fileURLToPath(f) : String(f));
fs.readFileSync = (f, o) => (served.has(key(f)) ? (o ? served.get(key(f)) : Buffer.from(served.get(key(f)))) : readFile(f, o)); fs.existsSync = (f) => served.has(key(f)) || exists(f); syncBuiltinESMExports();
const pathOf = (specifier, parent) => { try { return fileURLToPath(new URL(specifier, parent?.startsWith('file:') ? parent : pathToFileURL(`${process.cwd()}/`))); } catch { return ''; } };
registerHooks({
  resolve(specifier, context, next) {
    const file = /^(\.|\/|file:)/.test(specifier) ? pathOf(specifier, context.parentURL) : '';
    return served.has(file) ? { url: pathToFileURL(file).href, format: 'module', shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    const file = url.startsWith('file:') ? fileURLToPath(url.split('?')[0]) : '';
    return served.has(file) ? { format: 'module', source: served.get(file), shortCircuit: true } : next(url, context);
  },
});
```

```js
// TOOL: bench-rvm.mjs
// Builds an RVM in memory from the staged benchmark, sends it through the tab's reader and the UXML route, and
// compares every end point with the staged source. args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), tree = JSON.parse(readFileSync(file, 'utf8'));
const te = new TextEncoder(), K = 0.001, chunks = [];
const cat = (a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const four = (set) => { const b = new Uint8Array(4); set(new DataView(b.buffer)); return b; }, u32 = (n) => four((v) => v.setUint32(0, n)), f32 = (n) => four((v) => v.setFloat32(0, n));
const str = (s) => { const a = [...te.encode(s), 0]; while (a.length % 4) a.push(0); return cat([u32(a.length / 4), Uint8Array.from(a)]); };
const tag = (t) => cat([...t.padEnd(4)].map((c) => u32(c.charCodeAt(0))));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), len = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const frame = (z) => { z = unit(z); const x = unit(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)); return [x, cross(z, x), z]; };
const open = (n) => chunks.push(['CNTB', cat([u32(2), str(n), f32(0), f32(0), f32(0), u32(1)])]), close = () => chunks.push(['CNTE', u32(1)]);
const prim = (code, axes, c, box, p) => chunks.push(['PRIM', cat([u32(1), u32(code), ...axes.flat().map((v) => f32(v * K)), ...c.map((v) => f32(v * K)), ...box.map(f32), ...p.map(f32)])]);
const straight = (a, b, r1, r2 = r1) => { const d = sub(b, a), h = len(d), m = Math.max(r1, r2), box = [-m, -m, -h / 2, m, m, h / 2]; prim(r1 === r2 ? 8 : 7, frame(d), add(a, d, 0.5), box, r1 === r2 ? [r1, h] : [r1, r2, h, 0, 0, 0, 0, 0, 0]); };
const { circularElbow } = await import(`${root}/stage/export/JsonViewerUxmlGeometry.js`);
const at = (v) => v && [v.x, v.y, v.z].map(Number), WORD = { ELBO: 'ELBOW', FLAN: 'FLANGE', GASK: 'GASKET', REDU: 'REDUCER', VALV: 'VALVE', INST: 'INSTRUMENT', TEE: 'TEE', OLET: 'OLET' };
const byName = new Map(tree.map((b) => [b.name, b])), truth = new Map();
chunks.push(['HEAD', cat([u32(2), str('T'), str(''), str('d'), str('u'), str('UTF-8')])], ['MODL', cat([u32(1), str('P'), str('M')])]);
// Many pipes in the benchmark state no bore. Take the nearest part's, as a real RVM would show its true size.
const boreAt = (list, i) => { for (let d = 0; d < list.length; d += 1) for (const q of [list[i - d], list[i + d]]) { const b = parseFloat(q?.type === 'SUPPORT' ? '' : q?.attributes.ABORE); if (b) return b; } return 0; };
open('/SITE');
tree.forEach((branch, index) => {
  const name = `/LINE-${index + 1}/B1`; open(name);
  const own = [];
  branch.children.forEach((c, i) => {
    const a = at(c.attributes.APOS), b = at(c.attributes.LPOS), p = at(c.attributes.POS), r = boreAt(branch.children, i) / 2 || 25, r2 = parseFloat(c.attributes.LBORE) / 2 || r, long = a && b && len(sub(b, a)) > 0.001;
    if (c.type === 'SUPPORT') return;
    if (c.type === 'PIPE') { if (long) { straight(a, b, r); own.push([a, b]); } return; }
    const label = `${WORD[c.type]} ${i} of BRANCH ${name}`, x = byName.get(c.attributes.CREF)?.attributes;
    const leg = x && [x.HREF, x.TREF].includes(c.attributes.REF) ? at(x.HREF === c.attributes.REF ? x.HPOS : x.TPOS) : null;
    open(label);
    const row = { type: c.type, a, b, long };
    if (c.type === 'ELBO' && long) {
      const e = circularElbow(a, p, b);
      if (e) { const X = unit(sub(a, e.arc.centerMm)), Z = e.arc.normal, R = e.bendRadiusMm, q = R + r; prim(4, [X, cross(Z, X), Z], e.arc.centerMm, [-q, -q, -r, q, q, r], [R, r, e.arc.sweepRad]); } else straight(a, b, r);
    } else if (c.type === 'OLET' && leg) { const d = unit(sub(leg, p)); straight(add(p, d, r), leg, r * 0.6, 20); Object.assign(row, { leg, long: false, p }); }
    else if (!long) prim(9, frame([0, 0, 1]), p || a, [-r, -r, -r, r, r, r], [2 * r]);
    else if (c.type === 'TEE') { if (len(cross(sub(p, a), sub(b, a))) > 1) { straight(a, p, r); straight(p, b, r); } else straight(a, b, r); if (leg && len(sub(leg, p)) > 1) { straight(p, leg, r); row.leg = leg; } }
    else if (c.type === 'VALV') { const m = add(a, sub(b, a), 0.5); straight(a, m, r * 1.4, r * 0.5); straight(m, b, r * 0.5, r * 1.4); straight(m, add(m, frame(sub(b, a))[0], 6 * r), 10); }
    else straight(a, b, r, r2);
    truth.set(label, row); close();
  });
  close();
});
close(); chunks.push(['END:', u32(1)]);
let end = 0; const bytes = cat(chunks.flatMap(([t, body]) => { end += 24 + body.length; return [tag(t), u32(end), u32(1), body]; }));
const { runStageRvmEvidencePipeline } = await import(`${root}/stage/worker/StageRvmEvidencePipeline.js`), { buildRvmRouteSource } = await import(`${root}/stage/uxml/RvmRoute.js`), { buildJsonViewerUxml } = await import(`${root}/stage/export/JsonViewerUxmlExport.js`);
const time = (label, fn) => { const t = performance.now(), v = fn(); console.log(label, Math.round(performance.now() - t), 'ms'); return v; };
const read = time('read RVM', () => runStageRvmEvidencePipeline({ arrayBuffer: bytes.buffer, fileName: 'bench.rvm' }));
const route = time('route', () => buildRvmRouteSource(read.stageModel)), out = time('uxml', () => buildJsonViewerUxml(route.model, 'bench.rvm', { arcToleranceMm: 4 * route.joins.toleranceMm }));
console.log('bytes', bytes.length, 'shapes', read.stageModel.primitives.length, 'joins', route.joins);
const p3 = (t) => { const v = t && JSON.parse(t); return v && [v.x, v.y, v.z]; }, tally = {}, reasons = {};
let worst = 0;
for (const node of route.model.hierarchy.nodes) {
  const want = truth.get(node.name); if (!want) continue;
  const got = node.attributes, count = (k) => { const t = (tally[want.type] ||= {}); t[k] = (t[k] || 0) + 1; };
  if (want.type === 'TEE' && want.long && want.leg) { // Which end is the branch may differ, the three points may not.
    const all = [got.APOS, got.LPOS, got.BPOS].map(p3), off = [want.a, want.b, want.leg].map((q) => Math.min(...all.map((x) => (x ? len(sub(x, q)) : 1e9))));
    count(Math.max(...off) < 0.5 ? 'three points right' : 'three points wrong'); continue;
  }
  if (want.long) { const a = p3(got.APOS), b = p3(got.LPOS); if (!a) count('ends missing'); else { const e = Math.min(Math.max(len(sub(a, want.a)), len(sub(b, want.b))), Math.max(len(sub(a, want.b)), len(sub(b, want.a)))); if (e > 0.5) count('ends wrong'); else { worst = Math.max(worst, e); count('ends right'); } } }
  if (want.leg) { const b = p3(got.BPOS); if (!b) count('leg missing'); else if (len(sub(b, want.leg)) > 0.5) count('leg wrong'); else count('leg right'); }
  if (!want.long && !want.leg) count(got.APOS ? 'UNEXPECTED ends' : 'no ends, as in the source');
}
for (const n of route.notExported) { const k = n.reason; reasons[k] = (reasons[k] || 0) + (n.count || 1); }
console.table(tally); console.log('worst end error mm', worst.toFixed(4), 'not exported', reasons);
const s = out.summary, c = s.connectivity; console.log({ segments: s.segments, nodes: s.nodes, groups: c.connectedGroups, legs: out.graph.segments.filter((x) => x.meta.teePortRole === 'BP').length, olets: out.graph.segments.filter((x) => x.type === 'OLET').length, arcs: out.graph.segments.filter((x) => x.meta.arc).length, noOd: out.graph.segments.filter((x) => !x.diameter).length });
```

```js
// TOOL: staged-roundtrip.mjs
// Staged JSON -> UXML text -> document -> tree -> StageModel, compared with staged JSON -> StageModel.
// args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), raw = JSON.parse(readFileSync(file, 'utf8'));
const load = (path) => import(`${root}/${path}`);
const { buildStageModelFromAttManagedHierarchy: build } = await load('stage/parser/AttManagedHierarchyToStageModel.js'), { completeStagedTree } = await load('stage/uxml/StagedRoute.js'), { buildUxmlDocument, checkUxmlDocument } = await load('stage/uxml/UxmlDocument.js'), { serializeUxml, parseUxml } = await load('stage/uxml/UxmlFile.js'), { stagedTreeFromUxml } = await load('stage/uxml/UxmlToStagedTree.js');
const time = (label, fn) => { const t = performance.now(), v = fn(); console.log(label.padEnd(26), Math.round(performance.now() - t), 'ms'); return v; };
const context = { fileName: 'bench.json', fileSize: 1, fileHash: 'test' };
const tree = time('complete tree', () => completeStagedTree(raw)), first = time('first StageModel', () => build(tree, context));
const source = { ...first, source: { ...first.source, axes: { up: '+Z' } } };
const made = time('build document', () => buildUxmlDocument(source, 'bench.json')), textOut = time('write text', () => serializeUxml(made.doc)), doc = time('read text', () => parseUxml(textOut));
const back = time('document to tree', () => stagedTreeFromUxml(doc)), second = time('second StageModel', () => build(back, context));
console.log('text MB', (textOut.length / 1e6).toFixed(1), 'stated repairs', made.statedRepairs, 'groups', made.summary.connectivity.connectedGroups, 'segments', doc.segments.length, 'supports', doc.supports.length, 'left out', doc.lossContract.length);
console.log('same text when written again', serializeUxml(doc) === textOut, 'check notes', checkUxmlDocument(doc).notes.length);
const kinds = {}; for (const s of doc.supports) for (const r of [s.restraint, ...s.restraint.additionalRestraints]) kinds[r.kind] = (kinds[r.kind] || 0) + 1; console.log('restraint rows', kinds, 'supports with a certain host', doc.supports.filter((s) => s.hostCandidates.some((h) => h.confidence === 'EXACT_SOURCE')).length);
const a = first.hierarchy.nodes, b = second.hierarchy.nodes, differ = {}; let same = 0;
console.log('nodes', a.length, b.length, 'primitives', first.primitives.length, second.primitives.length);
a.forEach((n, i) => { const m = b[i]; if (!m || m.name !== n.name || m.id !== n.id) { differ.order = (differ.order || 0) + 1; return; } const keys = new Set([...Object.keys(n.attributes), ...Object.keys(m.attributes)]); let equal = true; for (const k of keys) if (n.attributes[k] !== m.attributes[k]) { equal = false; const label = `${n.kind}.${k} ${k in n.attributes ? (k in m.attributes ? 'changed' : 'lost') : 'added'}`; differ[label] = (differ[label] || 0) + 1; } if (equal) same += 1; });
console.log('nodes with equal attributes', same, 'differences', differ);
const why = {}, plan = (await load('stage/export/JsonViewerUxmlExport.js')).buildJsonViewerUxml(source, 'bench.json', { withoutText: true, previewRepair: true }).repairPlan;
for (const key of ['teePorts', 'oletJunctions', 'supportPreservingOlets', 'overlaps', 'protectedOverlaps', 'gapJoins', 'supportLocations']) for (const row of plan[key]) { const k = `${key}: ${row.blocked || 'can be applied'}`; why[k] = (why[k] || 0) + 1; }
console.log('repairs', why, 'gaps mm', plan.gapJoins.map((r) => r.gapMm.toFixed(3)).join(' '));
```

```js
// TOOL: uxml-cases.mjs
// Cases that must hold for every input. Prints PASS or FAIL per case. args: checkout root, benchmark JSON, known RVM
import { readFileSync } from 'node:fs';
const [root, benchFile, rvmFile] = process.argv.slice(-3), load = (path) => import(`${root}/${path}`);
const { openStagedTree, openUxmlText, uxmlFromRvm } = await load('stage/uxml/UxmlPipeline.js'), { serializeUxml, parseUxml } = await load('stage/uxml/UxmlFile.js'), { buildUxmlDocument, sourceModelOf } = await load('stage/uxml/UxmlDocument.js'), { runStageRvmEvidencePipeline } = await load('stage/worker/StageRvmEvidencePipeline.js'), { problems } = await load('vendor/uxml-axes/uxml-axes.mjs');
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed += 1; console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const context = { fileName: 'case.json', fileSize: 1, fileHash: 'test' }, fails = (fn) => { try { fn(); return 'no error'; } catch (error) { return error.message; } };
const points = (doc) => new Map(doc.anchors.map((a) => [a.id, a.point])), length = (doc) => { const p = points(doc); return doc.segments.reduce((sum, s) => { const a = p.get(s.startAnchorId), b = p.get(s.endAnchorId); return sum + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }, 0); };

const staged = openStagedTree(JSON.parse(readFileSync(benchFile, 'utf8')), context), doc = staged.uxml;
check('staged JSON gives a UXML without contract faults', doc && problems(doc).length === 0);
console.log('     notes:', staged.uxmlNotes.map((n) => n.message).join(' | '));
const again = buildUxmlDocument(sourceModelOf(parseUxml(serializeUxml(doc))), 'case.json');
check('made again from its own source record it is the same file', serializeUxml(again.doc) === serializeUxml(doc), `segments ${doc.segments.length}, metres ${(length(doc) / 1000).toFixed(3)}, groups ${doc.header.connectivity.connectedGroups}`);

const reopened = openUxmlText(serializeUxml(doc), context);
check('saved and opened again it shows the same shapes', JSON.stringify(reopened.stageModel.primitives) === JSON.stringify(staged.stageModel.primitives), `${staged.stageModel.primitives.length} shapes`);

const foreign = structuredClone(doc); foreign.sources.forEach((s) => delete s.items); foreign.segments.forEach((s) => { delete s.meta.sourceStageNodeId; });
const other = openUxmlText(serializeUxml(foreign), context), kinds = {}; for (const n of other.stageModel.hierarchy.nodes) kinds[n.kind] = (kinds[n.kind] || 0) + 1;
check('a UXML from another app, without 3DV source items, is drawn', other.stageModel.primitives.length > 3000 && kinds.SUPPORT === doc.supports.length, JSON.stringify(kinds));

const extra = structuredClone(doc); extra.otherSections.Loads = [{ id: 'L1', note: 'kept' }]; extra.header.unknownField = { a: 1 }; extra.supports[0].restraint = { kind: 'HANGER-X', frame: 'GLOBAL', direction: null, unilateral: false };
const kept = parseUxml(serializeUxml(openUxmlText(serializeUxml(extra), context).uxml));
check('unknown sections, header fields and support kinds survive a save', kept.otherSections.Loads[0].note === 'kept' && kept.header.unknownField.a === 1 && kept.supports[0].restraint.kind === 'HANGER-X');
const removed = structuredClone(doc), victim = removed.segments.find((s) => s.type === 'VALVE'); removed.segments = removed.segments.filter((s) => s !== victim);
const gone = openUxmlText(serializeUxml(removed), context).stageModel, named = (model) => model.hierarchy.nodes.filter((n) => n.name === victim.meta.sourceName).length;
check('a part deleted in the file is not drawn', named(gone) === named(staged.stageModel) - 1 && gone.primitives.length < staged.stageModel.primitives.length);
const swapped = structuredClone(doc), rest = swapped.supports.find((s) => s.restraint.kind === 'REST' && s.meta.sourceRows.length === 1); rest.restraint = { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false, additionalRestraints: [] };
check('a support type changed in the file is shown', openUxmlText(serializeUxml(swapped), context).stageModel.hierarchy.nodes.find((n) => n.id === staged.stageModel.hierarchy.nodes.find((m) => m.id === rest.meta.sourceRows[0].sourceNodeId).id)?.attributes.SUPPORT_KIND === 'GUIDE');
const moved = structuredClone(doc); moved.anchors[0].point.z += 500;
check('a point moved in the file moves the shape', JSON.stringify(openUxmlText(serializeUxml(moved), context).stageModel.primitives) !== JSON.stringify(staged.stageModel.primitives));

const rvm = runStageRvmEvidencePipeline({ arrayBuffer: Uint8Array.from(readFileSync(rvmFile)).buffer, fileName: 'known.rvm' }), route = uxmlFromRvm(rvm.stageModel, 'known.rvm');
check('RVM gives a UXML without contract faults', route.uxml && problems(route.uxml).length === 0, JSON.stringify(route.uxmlNotes.map((n) => n.message)));
if (route.uxml) {
  console.log('     types', route.uxml.segments.map((s) => s.type).join(' '), 'groups', route.uxml.header.connectivity.connectedGroups, 'diameters', [...new Set(route.uxml.segments.map((s) => s.diameter))].join(' '));
  const shown = openUxmlText(serializeUxml(route.uxml), context); check('that UXML opens and is drawn', shown.stageModel.primitives.length >= route.uxml.segments.length - 2, `${shown.stageModel.primitives.length} shapes from ${route.uxml.segments.length} segments`);
}
const mesh = structuredClone(rvm.stageModel); mesh.hierarchy.nodes.forEach((n) => { n.name = 'STEEL'; });
const none = uxmlFromRvm(mesh, 'steel.rvm'); check('an RVM without pipes gives no UXML and says why', none.uxml === null && none.uxmlNotes.length === 1, none.uxmlNotes[0]?.message);

const text = serializeUxml(route.uxml || doc);
check('not a UXML', /UXML_NOT_A_UXML_FILE/.test(fails(() => parseUxml('<html><body/></html>'))));
check('cut short', /UXML_FILE_CUT_SHORT/.test(fails(() => parseUxml(text.slice(0, text.length - 200)))));
check('other version', /UXML_VERSION_NOT_SUPPORTED/.test(fails(() => parseUxml(text.replace('uxml-topology-v1', 'uxml-topology-v9')))));
const noAxes = structuredClone(route.uxml || doc); delete noAxes.header.axes;
check('no axes block is read as Z up, with a note', openUxmlText(serializeUxml(noAxes), context).uxmlNotes.some((n) => /AXES_NOT_STATED/.test(n.message)));
check('a > or a comment inside a file is read', parseUxml(text.replace(/&gt;/g, '>').replace('</UXML>', '<!-- a > b --></UXML>')).segments.length === (route.uxml || doc).segments.length);
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exitCode = failed ? 1 : 0;
```

```js
// TOOL: make-rvm.mjs
// Writes three RVM files the way AVEVA does: matrices scaled 0.001, so world coordinates are metres. args: folder
// shapes.rvm = one of every shape, extra-record.rvm = the same with an INSU record before the last pipe,
// known.rvm = a short 114.3 mm line: 3 pipes, elbow, tee, valve, reducer and a support
import {writeFileSync} from 'node:fs';
const folder=process.argv.at(-1);let chunks=[];
const te=new TextEncoder();const cat=a=>{const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){o.set(x,i);i+=x.length}return o};
const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b},f32=x=>{const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,x);return b};
const wstr=s=>{const a=[...te.encode(s),0];while(a.length%4)a.push(0);return cat([u32(a.length/4),Uint8Array.from(a)])};
const tag=t=>{t=(t+'    ').slice(0,4);const o=new Uint8Array(16);for(let i=0;i<4;i++)o[i*4+3]=t.charCodeAt(i);return o};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,s)=>a.map(v=>v*s),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=a=>Math.hypot(...a),nrm=a=>mul(a,1/len(a));
const frame=z=>{z=nrm(z);const r=Math.abs(z[1])<.9?[0,1,0]:[1,0,0],x=nrm(cross(r,z));return[x,cross(z,x),z]};
const open=n=>chunks.push(['CNTB',cat([u32(2),wstr(n),...[0,0,0].map(f32),u32(1)])]),close=()=>chunks.push(['CNTE',u32(1)]);
const K=.001;const prim=(k,ax,c,bb,p)=>chunks.push(['PRIM',cat([u32(1),u32(k),...ax.flat().map(v=>f32(v*K)),...c.map(v=>f32(v*K)),...bb.map(f32),...p.map(f32)])]);
const cyl=(a,b,r)=>{const d=sub(b,a),L=len(d);prim(8,frame(d),mul(add(a,b),.5),[-r,-r,-L/2,r,r,L/2],[r,L])};
const snout=(a,b,r1,r2)=>{const d=sub(b,a),h=len(d),m=Math.max(r1,r2);prim(7,frame(d),mul(add(a,b),.5),[-m,-m,-h/2,m,m,h/2],[r1,r2,h,0,0,0,0,0,0])};
const torus=(s,corner,e,r)=>{const u=nrm(sub(corner,s)),v=nrm(sub(e,corner)),be=Math.acos(dot(u,v)),R=len(sub(corner,s))/Math.tan(be/2),bis=nrm(sub(v,u)),O=add(corner,mul(bis,R/Math.cos(be/2))),X=nrm(sub(s,O)),er=nrm(sub(e,O)),Z=nrm(cross(X,er));prim(4,[X,cross(Z,X),Z],O,[-(R+r),-(R+r),-r,R+r,R+r,r],[R,r,be])};
const file=(name,fill)=>{chunks=[['HEAD',cat([u32(2),wstr('AVEVA'),wstr(''),wstr('d'),wstr('u'),wstr('UTF-8')])],['MODL',cat([u32(1),wstr('P'),wstr('M')])]];fill();chunks.push(['END:',cat([u32(1)])]);let pos=0;const parts=[];for(const[t,b]of chunks){pos+=24+b.length;parts.push(tag(t),u32(pos),u32(1),b)}writeFileSync(`${folder}/${name}`,cat(parts));console.log(name,pos,'bytes')};
function line(){
const OD=114.3,r=OD/2,B='/LINE-1/B1';
open('/SITE');open('/ZONE');open('/LINE-1');open(B);
cyl([0,0,1000],[1000,0,1000],r);cyl([1152,152,1000],[1152,1000,1000],r);cyl([1152,1210,1000],[1152,2000,1000],r);           // implied tube, in the branch itself
open('ELBOW 1 of BRANCH '+B);torus([1000,0,1000],[1152,0,1000],[1152,152,1000],r);close();
open('TEE 1 of BRANCH '+B);cyl([1152,1000,1000],[1152,1210,1000],r);cyl([1152,1105,1000],[1152,1105,1105],r);close();
open('VALVE 1 of BRANCH '+B);snout([1152,2000,1000],[1152,2150,1000],r,20);snout([1152,2150,1000],[1152,2300,1000],20,r);cyl([1152,2150,1000],[1152,2150,1300],15);close();
open('REDUCER 1 of BRANCH '+B);snout([1152,2300,1000],[1152,2402,1000],r,44.45);close();
open('ATTACHMENT 1 of BRANCH '+B);prim(2,frame([0,0,1]),[500,0,900],[-50,-50,-40,50,50,40],[100,100,80]);close();
close();close();close();close();
}
function shapes(extra){
open('/SITE');let n=0;const at=()=>[2000*n++,0,1000];const Zax=frame([0,0,1]);
const g=(name,f)=>{open(name);f(at());close()};
g('1 PYRAMID',c=>prim(1,Zax,c,[-200,-200,-150,200,200,150],[400,400,200,200,0,0,300]));
g('2 BOX tilted',c=>prim(2,frame([1,0,1]),c,[-100,-150,-200,100,150,200],[200,300,400]));
g('3 RECT TORUS',c=>prim(3,Zax,c,[0,0,-50,300,300,50],[200,300,100,Math.PI/2]));
g('4 ELBOW',c=>prim(4,Zax,c,[0,0,-57.15,209.15,209.15,57.15],[152,57.15,Math.PI/2]));
g('5 ELLIPTICAL DISH',c=>prim(5,Zax,c,[-200,-200,0,200,200,100],[200,100]));
g('6 SPHERICAL DISH',c=>prim(6,Zax,c,[-200,-200,0,200,200,80],[200,80]));
g('7 CONCENTRIC REDUCER',c=>prim(7,Zax,c,[-84,-84,-70,84,84,70],[84.15,57.15,140,0,0,0,0,0,0]));
g('7 ECCENTRIC REDUCER',c=>prim(7,Zax,c,[-97,-84,-70,97,84,70],[84.15,57.15,140,27,0,0,0,0,0]));
g('7 MITRED END',c=>prim(7,Zax,c,[-57,-57,-150,57,57,150],[57.15,57.15,200,0,0,0,0,Math.PI/8,0]));
g('8 PIPE sloped',c=>prim(8,frame([1,1,.2]),c,[-57.15,-57.15,-300,57.15,57.15,300],[57.15,600]));
g('9 SPHERE',c=>prim(9,Zax,c,[-100,-100,-100,100,100,100],[200]));
g('10 LINE',c=>prim(10,Zax,c,[-300,0,0,300,0,0],[-300,300]));
const sq=(r,rev)=>{const p=[[-r,-r],[r,-r],[r,r],[-r,r]];return rev?p.reverse():p};
g('11 PLATE WITH HOLE',c=>{chunks.push(['PRIM',cat([u32(1),u32(11),...Zax.flat().map(v=>f32(v*K)),...c.map(v=>f32(v*K)),...[-200,-200,0,200,200,0].map(f32),u32(1),u32(2),...[sq(200),sq(100,true)].flatMap(l=>[u32(4),...l.flatMap(([x,y])=>[x,y,0,0,0,1].map(f32))])])])});
if(extra)chunks.push([extra,cat([u32(1),u32(8),...Zax.flat().map(v=>f32(v*K)),...at().map(v=>f32(v*K)),...[-90,-90,-300,90,90,300].map(f32),...[90,600].map(f32)])]);
g('8 PIPE after',c=>prim(8,Zax,c,[-50,-50,-300,50,50,300],[50,600]));
close();
}
file('shapes.rvm',()=>shapes(''));file('extra-record.rvm',()=>shapes('INSU'));file('known.rvm',line);
```

```js
// TOOL: shape-check.mjs
// Builds every mesh of shapes.rvm and extra-record.rvm and compares size and surface with calculated values.
// Sizes are mm around the shape's own origin, surface is cm2 (24-sided circles are a little under the true value).
// args: checkout root, folder with the RVM files
import {readFileSync} from 'node:fs';import * as THREE from 'three';
const [root,folder]=process.argv.slice(-2),load=(path)=>import(`${root}/${path}`);
const {runStageRvmEvidencePipeline}=await load('stage/worker/StageRvmEvidencePipeline.js'),{buildComponentAwareStageRenderPlan}=await load('stage/render/StageRenderPlan.js'),{createPreviewObject}=await load('stage/render/StagePreviewGeometry.js');
// name: [x from, x to, y from, y to, z from, z to, surface]
const WANT={'1 PYRAMID':[-200,200,-200,200,-150,150,5795],'2 BOX tilted':[-212,212,-150,150,-212,212,5200],'3 RECT TORUS':[0,300,0,300,-50,50,1771],'4 ELBOW':[0,209,0,209,-57,57,857],'5 ELLIPTICAL DISH':[-200,200,-200,200,0,100,2991],'6 SPHERICAL DISH':[-200,200,-200,200,0,80,2714],'7 CONCENTRIC REDUCER':[-84,84,-84,84,-70,70,960],'7 ECCENTRIC REDUCER':[-98,71,-84,84,-70,70,966],'7 MITRED END':[-57,57,-57,57,-100,124,936],'8 PIPE sloped':[-251,251,-251,251,-98,98,2360],'9 SPHERE':[-100,100,-100,100,-100,100,1257],'10 LINE':[-300,300,0,0,0,0,0],'11 PLATE WITH HOLE':[-200,200,-200,200,0,0,1200],'8 PIPE after':[-50,50,-50,50,-300,300,2042]};
let failed=0;
for(const file of ['shapes.rvm','extra-record.rvm']){
  const result=runStageRvmEvidencePipeline({arrayBuffer:Uint8Array.from(readFileSync(`${folder}/${file}`)).buffer,fileName:file}),model=result.stageModel,seen=new Set();
  const names=new Map(model.hierarchy.nodes.map((n)=>[n.id,n.name])),shapes=new Map(model.primitives.map((p)=>[p.id,p]));
  for(const entry of buildComponentAwareStageRenderPlan(model,'full').entries){
    const shape=shapes.get(entry.primitiveId),name=names.get(shape?.nodeId),object=shape&&createPreviewObject(entry,shape);if(!WANT[name]||!object)continue;
    object.updateMatrixWorld(true);const at=object.geometry.attributes.position,index=object.geometry.index,box=new THREE.Box3(),points=Array.from({length:at.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(at,i).applyMatrix4(object.matrixWorld));
    points.forEach((p)=>box.expandByPoint(p));let area=0;const corner=(i)=>points[index?index.getX(i):i];
    if(object.isMesh)for(let i=0;i<(index?index.count:at.count);i+=3)area+=corner(i+1).clone().sub(corner(i)).cross(corner(i+2).clone().sub(corner(i))).length()/2;
    const centre=shape.transform.matrix3x4.slice(9,12),got=['x','y','z'].flatMap((k,i)=>[(box.min[k]-centre[i])*1000,(box.max[k]-centre[i])*1000]),want=WANT[name];
    const ok=got.every((v,i)=>Math.abs(v-want[i])<=1.5)&&Math.abs(area*1e4-want[6])<=want[6]*0.015+0.5;seen.add(name);if(!ok)failed+=1;
    if(file==='shapes.rvm'||!ok)console.log(ok?'PASS':'FAIL',name.padEnd(22),got.map((v)=>v.toFixed(0)).join(' '),'cm2',(area*1e4).toFixed(0),'wanted',want.join(' '));
  }
  const missing=Object.keys(WANT).filter((n)=>!seen.has(n)),errors=result.readerReport.errors.length,skipped=JSON.stringify(result.readerReport.skippedRecords);if(missing.length||errors)failed+=1;
  console.log(missing.length||errors?'FAIL':'PASS',file,'drawn',seen.size,'missing',missing.join(', ')||'none','reader errors',errors,'stepped over',skipped);
}
console.log(failed?`${failed} FAILED`:'all passed');process.exitCode=failed?1:0;
```

```js
// TOOL: import-check.mjs
// Sends the new UXML through the real importer of PipeComponentData. args: checkout root, benchmark JSON, known.rvm,
// PipeComponentData checkout at 0c8286503a6556103a548d23ead3539733cdd904
import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [root,bench,rvm,target]=process.argv.slice(-4),load=(path)=>import(`${root}/${path}`);
const {openStagedTree,uxmlFromRvm}=await load('stage/uxml/UxmlPipeline.js'),{serializeUxml}=await load('stage/uxml/UxmlFile.js'),{runStageRvmEvidencePipeline}=await load('stage/worker/StageRvmEvidencePipeline.js'),{fromIsoUxmlXml}=await import(pathToFileURL(`${target}/src/iso3d/isoUxmlCodec.js`).href);
const documents={'staged JSON':openStagedTree(JSON.parse(readFileSync(bench,'utf8')),{fileName:'bench.json',fileHash:'test'}).uxml,RVM:uxmlFromRvm(runStageRvmEvidencePipeline({arrayBuffer:Uint8Array.from(readFileSync(rvm)).buffer,fileName:'known.rvm'}).stageModel,'known.rvm').uxml};
let failed=0;
for(const[name,doc]of Object.entries(documents)){
  try{
    const got=fromIsoUxmlXml(serializeUxml(doc)),byId=new Map(got.nodes.map((n)=>[n.id,n]));let worst=0,lost=0;
    for(const a of doc.anchors){const n=byId.get(a.id);if(!n)lost+=1;else worst=Math.max(worst,Math.hypot(n.x-a.point.x,n.y-a.point.y,n.z-a.point.z));}
    const ok=got.segments.length===doc.segments.length&&lost===0&&worst<0.001;if(!ok)failed+=1;
    console.log(ok?'PASS':'FAIL',name,'segments',doc.segments.length,'->',got.segments.length,'points lost',lost,'largest shift mm',worst);
  }catch(error){failed+=1;console.log('FAIL',name,error.message);}
}
process.exitCode=failed?1:0;
```

```js
// TOOL: generator-replay.mjs
// Rebuilds attribute text from the staged benchmark, runs the generator on it and counts pipes laid through parts.
// The text is rebuilt, not the original file. args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), tree = JSON.parse(readFileSync(file, 'utf8'));
const { parseRmssAttributes } = await import(`${root}/converters/rmss-attribute-parser.js`), { isPipeThroughPart, completeStagedTree } = await import(`${root}/stage/uxml/StagedRoute.js`);
const isAuto = (c) => c.attributes?.AUTO_GENERATED_PIPE === 'true', value = (v) => (v && typeof v === 'object' && 'x' in v ? `E ${v.x}mm N ${v.y}mm U ${v.z}mm` : String(v));
const block = (id, a) => ['NEW ' + id, ...Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => `${k}:= ${value(v)}`), 'END'].join('\n');
const text = tree.flatMap((b) => [block(b.name, { ...b.attributes, TYPE: 'BRAN', NAME: b.name }), ...b.children.filter((c) => !isAuto(c)).map((c) => block(c.attributes.REF || c.attributes.NAME || c.name, c.attributes))]).join('\n');
const made = parseRmssAttributes(text, { topologyMethod: 'topology_legacy', routeThroughInstEnabled: false });
const count = (t) => ({ branches: t.length, parts: t.reduce((n, b) => n + b.children.filter((c) => !isAuto(c)).length, 0), generatedPipes: t.reduce((n, b) => n + b.children.filter(isAuto).length, 0), throughParts: t.reduce((n, b) => n + b.children.filter((c) => isPipeThroughPart(c, b.children)).length, 0) });
const ends = (t) => new Set(t.flatMap((b) => b.children.filter(isAuto).map((c) => JSON.stringify([b.name, c.attributes.APOS, c.attributes.LPOS]))));
const before = ends(tree), after = ends(made), cleaned = ends(completeStagedTree(tree));
console.log('benchmark file', count(tree)); console.log('generator now ', count(made));
console.log('pipes gone', [...before].filter((k) => !after.has(k)).length, 'pipes new', [...after].filter((k) => !before.has(k)).length, 'same pipes as the rule in 3DV', after.size === cleaned.size && [...after].every((k) => cleaned.has(k)));
```

```js
// TOOL: browser-check.mjs
// Opens the app in Chromium and uses the UXML functions as a user would. args: checkout root, staged JSON (path inside
// the root), RVM (path inside the root), folder for pictures. THREE_PACKAGE_ROOT = an unpacked three@0.160.1
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright'), [root, staged, rvm, out] = process.argv.slice(-4), served = globalThis.servedFiles || new Map();
mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer((request, response) => {
  const name = decodeURIComponent(request.url.split('?')[0]), file = path.join(root, name === '/' ? 'index.html' : name);
  if (!served.has(file) && !(existsSync(file) && statSync(file).isFile())) { response.writeHead(404); response.end(); return; }
  let body = served.get(file) ?? readFileSync(file);
  if (name.endsWith('viewer3d-json-tab-renderer.js')) body = String(body).replace('state.controller = createJsonViewerInteractionController', 'globalThis.jv = { state, handles }; state.controller = createJsonViewerInteractionController');
  response.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); response.end(body);
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed += 1; console.log(ok ? 'PASS' : 'FAIL', name, detail); };
async function open(query) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 850 }, acceptDownloads: true }), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(60000);
  page.on('pageerror', (error) => errors.push(String(error))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  await context.route(/unpkg\.com\/three@0\.160\.1\//, (route) => route.fulfill({ path: path.join(process.env.THREE_PACKAGE_ROOT, route.request().url().split('three@0.160.1/')[1]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(base + query); await page.waitForFunction(() => window.jv);
  return { page, errors };
}
async function shown(page) {
  await page.waitForFunction(() => document.querySelector('.json-viewer-modal-dialog') || window.jv.state.previewRenderer?.rootGroup?.children.length || window.jv.state.validationErrors.length);
  const apply = page.locator('.json-viewer-modal-dialog button:has-text("Apply & Load")'); if (await apply.count()) await apply.first().click();
  await page.waitForFunction(() => window.jv.state.previewRenderer?.rootGroup?.children.length > 0);
  await page.waitForTimeout(500);
  return page.evaluate(() => ({ status: window.jv.state.statusText, shapes: window.jv.state.model.primitives.length, segments: window.jv.state.uxml?.segments.length, kind: window.jv.state.uxmlKind }));
}
const press = (page, action) => page.evaluate((a) => document.querySelector(`[data-action="${a}"]`).click(), action), status = (page) => page.evaluate(() => window.jv.state.statusText);
const save = async (page, action) => { const [file] = await Promise.all([page.waitForEvent('download'), press(page, action)]); return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }; };

async function stagedCase() {
  const started = Date.now(), { page, errors } = await open(`?stageJson=${staged}`), first = await shown(page);
  check('the JSON tab opens first and the other two are gone', await page.evaluate(() => { const text = document.body.innerText; return text.includes('3D Json Viewer') && !text.includes('3D RVM Viewer'); }));
  check('staged JSON is shown from its UXML', first.segments > 0 && first.kind === 'staged-json', `${first.status} (${Date.now() - started} ms with the dialog)`);
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await press(page, 'show-uxml-restraints'); const drawn = await status(page); check('restraints are drawn', /[1-9]\d* shown/.test(drawn), drawn);
  await page.waitForTimeout(400); await page.screenshot({ path: `${out}/staged-overlay.png` });
  const file = await save(page, 'export-uxml'), report = JSON.parse((await save(page, 'validate-uxml')).text); check('Save UXML and UXML QA download files', /\.uxml$/.test(file.name) && report.summary.connectedGroups > 0 && report.groupReview.summary.groups === report.summary.connectedGroups, `${file.name} ${(file.text.length / 1e6).toFixed(1)} MB, ${report.counts}`);
  await press(page, 'repair-uxml'); const dialog = page.locator('dialog.json-viewer-uxml-repair-dialog'); await dialog.waitFor();
  await dialog.locator('[data-repair-action="preview"]').click(); await page.waitForTimeout(100); console.log('     repair preview:', (await dialog.locator('[data-repair-result]').textContent()).slice(0, 160));
  await dialog.locator('[data-repair-action="select-overlaps"]').click(); await dialog.locator('[data-repair-action="preview"]').click(); await dialog.locator('[data-repair-action="apply"]').click(); await dialog.waitFor({ state: 'detached' });
  check('UXML Repair applies a choice', await page.evaluate(() => window.jv.state.uxmlRepair?.ids.length > 0), await status(page));
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.text) });
  await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml'); const second = await shown(page);
  check('the saved file opens with the same shapes', second.shapes === first.shapes && second.segments === first.segments, second.status);
  check('no page errors, staged JSON', errors.length === 0, errors.slice(0, 3).join(' | '));
}
async function rvmCase() {
  const { page, errors } = await open(`?rvm=${rvm}`), first = await shown(page);
  check('RVM is shown with its own shapes and has a UXML', first.segments > 0 && first.kind === 'rvm', first.status);
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/rvm-route.png` });
  const file = await save(page, 'export-uxml'); await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.text) });
  await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml'); const second = await shown(page); check('the UXML saved from the RVM opens', second.segments === first.segments, second.status);
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'broken.uxml', mimeType: 'application/xml', buffer: Buffer.from(file.text.slice(0, 900)) });
  await page.waitForFunction(() => window.jv.state.workerDiagnostics.some((d) => d.code === 'UXML_FILE_CUT_SHORT')); check('a broken file is refused with its reason', true);
  check('no page errors, RVM', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Small trees that show every choice of the repair dialog.
async function repairCase() {
  const { page, errors } = await open(''); page.setDefaultTimeout(15000);
  const dialog = page.locator('dialog.json-viewer-uxml-repair-dialog'), p = (x, y, z = 0) => ({ x, y, z }), button = (name) => dialog.getByRole('button', { name });
  const part = (type, name, a, b, extra = {}) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ...extra } }), branch = (name, attributes, children) => ({ type: 'BRANCH', name, attributes, children });
  const load = async (tree, name) => { await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tree)) }); await page.waitForFunction((n) => window.jv.state.sourceFileName === n && window.jv.state.model?.source?.fileName === n, name); };
  const doc = () => page.evaluate(() => { const d = window.jv.state.uxml; return d && { points: d.anchors.length, segments: d.segments.length, groups: d.header.connectivity.connectedGroups, repairs: d.header.topologyRepair?.actions?.length || 0 }; });
  const repair = async () => { await press(page, 'repair-uxml'); await dialog.waitFor(); }, result = async () => { await button('Preview selected repairs').click(); return dialog.locator('[data-repair-result]').innerText(); }, box = (kind) => dialog.locator(`input[data-repair-id^="${kind}:"]`), apply = async () => { await button('Apply repairs').click(); await dialog.waitFor({ state: 'detached' }); };

  await load([branch('/IN/B1', {}, [part('PIPE', 'A', p(0, 0), p(100, 0), { SOURCE_FORMAT: 'INPUTXML_DIRECT_MANAGED_STAGE' })])], 'inputxml.json');
  check('staged JSON made from InputXML is shown without a UXML', await page.evaluate(() => window.jv.state.model.primitives.length > 0 && !window.jv.state.uxml && window.jv.state.uxmlNotes[0].code === 'UXML_NOT_MADE') && await page.locator('[data-action="export-uxml"]').isDisabled());

  await load([branch('/A/B1', { HPOS: p(0, 0), TPOS: p(100, 0), TREF: '/B/B1' }, [part('PIPE', 'A', p(0, 0), p(100, 0))]), branch('/B/B1', { HPOS: p(100, 0), TPOS: p(200, 0), HREF: '/A/B1' }, [part('PIPE', 'AUTO', p(100, 0), p(200, 0), { AUTO_GENERATED_PIPE: 'true' }), part('INST', 'I1', p(100, 0), p(200, 0), { REF: '=native1', OWNER: '/B/B1', ABORE: '100mm', LBORE: '100mm' })])], 'joined.json');
  const joined = await doc(); check('a stated join is applied and a pipe through an instrument is dropped', joined.points === 3 && joined.segments === 2 && joined.groups === 1, JSON.stringify(joined));

  const gapTree = (gap) => [branch('/GAP/B1', {}, [part('PIPE', 'P1', p(0, 0), p(100, 0)), part('PIPE', 'P2', p(100 + gap, 0), p(200, 0))])], tolerance = dialog.locator('[data-repair-tolerance]');
  await load(gapTree(7), 'seven.json'); const open7 = await doc(), report = JSON.parse((await save(page, 'validate-uxml')).text);
  await repair(); const limits = [await tolerance.inputValue(), await tolerance.getAttribute('max'), await box('gap').isChecked(), await box('gap').isDisabled()];
  await tolerance.fill('5'); await button('Refresh candidates').click(); limits.push(await box('gap').isDisabled()); await tolerance.fill('7.01'); await button('Refresh candidates').click(); limits.push(/0–7 mm/.test(await dialog.locator('[data-repair-result]').innerText()));
  await tolerance.fill('7'); await button('Refresh candidates').click(); await box('gap').check(); const preview = await result(); await apply(); const closed7 = await doc();
  check('a 7 mm gap is reported, left open, and closed only by choice', open7.groups === 2 && report.nearUnjoinedEndpointPairs[0].gapMm === 7 && limits.join() === '7,7,false,false,true,true' && /2 → 1/.test(preview) && closed7.groups === 1 && closed7.points === 3, `${limits.join()} groups ${open7.groups} → ${closed7.groups}`);
  await repair(); await button('Use original UXML').click(); check('the original UXML can be restored', JSON.stringify(await doc()) === JSON.stringify(open7));

  const support = (name, at, extra) => ({ type: 'SUPPORT', name, attributes: { TYPE: 'SUPPORT', POS: at, OWNER: '/SUP/B1', ...extra } });
  await load([branch('/SUP/B1', {}, [part('PIPE', 'Host', p(0, 0), p(1000, 0)), support('PS1', p(250, 0.3), { SUPPORT_KIND: 'ANCHOR', REF: '=PS1' }), support('PS1/SREF', p(250.0002, 0.3), { NAME: '/PS1/SREF', REF: '=SREF' }), support('PS2', p(750, 0.4), { SUPPORT_KIND: 'REST', REF: '=PS2' })])], 'supports.json');
  await repair(); const before = [await dialog.locator('input[data-repair-id^="support:"]:checked').count(), await dialog.locator('input[data-repair-id^="reference:"]:disabled').count()];
  await dialog.locator('[data-support-recovery-tolerance]').fill('0.6'); await button('Refresh candidates').click(); before.push(/0–0.5/.test(await dialog.locator('[data-repair-result]').innerText())); await dialog.locator('[data-support-recovery-tolerance]').fill('0.5'); await button('Refresh candidates').click();
  await dialog.locator('[data-repair-action="select-supportLocations"]').click(); const moved = await result(); await apply(); const placed = await doc();
  check('supports beside the pipe are attached only by choice, at most 0.5 mm away', before.join() === '0,1,true' && /unhosted support rows: 3 → 1/.test(moved) && placed.segments === 3, `${before.join()} ${JSON.stringify(placed)}`);

  const junction = (end) => [branch('/TH/B1', {}, [part('TEE', 'T', p(100, 100), p(200, 0), { POS: p(100, 0), REF: '=T1', ARRI: '3', LEAV: '2' })]), branch('/TR/B1', { HPOS: p(0, 0), HREF: '=T1' }, [part('PIPE', 'TP', p(0, 0), p(-100, 0))]), branch('/OH/B1', {}, [part('PIPE', 'L', p(500, 0), p(600, 0)), part('OLET', 'O', p(600, 0), p(600, 0), { POS: p(600, 0), REF: '=O1' }), part('PIPE', 'R', p(600, 0), p(700, 0))]), branch('/OR/B1', { HPOS: p(600, 100), HREF: '=O1' }, [part('PIPE', 'OP', p(600, 100), end)])];
  await load(junction(p(600, 200)), 'junctions.json'); const both = await doc(); await repair(); const state = [await box('tee-port').isChecked(), await box('tee-port').isDisabled(), await box('olet-junction').isChecked(), await box('olet-junction').isDisabled()]; await button('Cancel').click();
  check('tee and olet legs the source states are applied and shown as such', both.groups === 2 && both.repairs === 2 && state.every(Boolean), JSON.stringify(both));

  await load([...junction(p(620, 200)), branch('/BOUND/B1', { HPOS: p(900, 0), TPOS: p(1000, 0), TREF: '/OUTSIDE/B1' }, [part('PIPE', 'BOUND', p(900, 0), p(1000, 0))])], 'review.json'); const kept = await doc();
  await repair(); const blocked = [await box('olet-junction').isChecked(), await box('olet-junction').isDisabled()]; await button('Review selected topology').click(); const review = page.getByRole('dialog', { name: 'UXML connected group review' }); await review.waitFor();
  const summary = await review.locator('[data-group-review-summary]').innerText(), paths = await review.locator('svg path[data-review-group]').count(); await review.getByRole('button', { name: 'Blocked junctions', exact: true }).click(); await review.locator('[data-group-review-action="junction"]').first().click(); const details = await review.locator('[data-group-review-details]').innerText();
  await review.getByRole('button', { name: 'Close review' }).click(); await button('Cancel').click();
  check('the group review shows groups and the blocked olet, and changes nothing', blocked.join() === 'false,true' && /4 groups.*1 source boundary supported.*1 blocked junctions/.test(summary) && paths === 4 && /BLOCKED/.test(details) && JSON.stringify(await doc()) === JSON.stringify(kept), summary);
  check('no page errors, repair dialog', errors.length === 0, errors.slice(0, 3).join(' | '));
}
const cases = { staged: stagedCase, rvm: rvmCase, repair: repairCase }, only = process.env.ONLY; // ONLY=repair runs one case
const results = await Promise.allSettled(Object.entries(cases).filter(([name]) => !only || name === only).map(([, run]) => run())); for (const r of results) if (r.status === 'rejected') check('case finished', false, String(r.reason).slice(0, 600));
await browser.close(); server.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exitCode = failed ? 1 : 0;
```

```js
// TOOL: apply-plan.mjs
// Writes the code blocks of the plan into a checkout. args: plan file, checkout root, then the names to write.
// A FILE block replaces the whole file. An EDIT block replaces text that must occur exactly once. A TOOL block is
// written to tests/uxml/. If one block does not fit, nothing at all is written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [planFile, root, ...names] = process.argv.slice(2), plan = readFileSync(planFile, 'utf8'), out = new Map(), faults = [];
for (const name of names) {
  const blocks = [...plan.matchAll(/```(?:js|edit)\n\/\/ (FILE|EDIT|TOOL): (\S+)\n([\s\S]*?)\n```/g)].filter((m) => m[2] === name);
  if (blocks.length !== 1) { faults.push(`${name}: ${blocks.length} blocks in the plan, 1 expected`); continue; }
  const [, kind, , body] = blocks[0], target = path.join(root, kind === 'TOOL' ? `tests/uxml/${name}` : name);
  if (kind !== 'EDIT') { out.set(target, `${body}\n`); continue; }
  if (!existsSync(target)) { faults.push(`${name}: the file to edit does not exist`); continue; }
  let text = readFileSync(target, 'utf8');
  for (const [, find, put] of body.matchAll(/<<<<\n([\s\S]*?)\n====\n([\s\S]*?)\n>>>>/g)) {
    const count = text.split(find).length - 1;
    if (count !== 1) { faults.push(`${name}: this text occurs ${count} times, 1 expected: ${find.slice(0, 100)}`); continue; }
    text = text.replace(find, () => put);
  }
  out.set(target, text);
}
if (faults.length || !names.length) { console.log(`NOTHING WRITTEN\n${faults.join('\n') || 'no names given'}`); process.exit(1); }
for (const [target, text] of out) { mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, text); console.log('written', target); }
```

```js
// TOOL: three-path.mjs
// The repo has no node_modules. This lets node find three.js in THREE_PACKAGE_ROOT: node --import ./tests/uxml/three-path.mjs ...
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = process.env.THREE_PACKAGE_ROOT;
if (!root) throw new Error('Set THREE_PACKAGE_ROOT to an unpacked three@0.160.1');
const at = (path) => ({ url: pathToFileURL(`${root}/${path}`).href, format: 'module', shortCircuit: true });
registerHooks({ resolve: (name, context, next) => (name === 'three' ? at('build/three.module.js') : name.startsWith('three/addons/') ? at(`examples/jsm/${name.slice(13)}`) : next(name, context)) });
```

```js
// TOOL: repo-tests.mjs
// Runs every test in tests/ (4 at a time, 50 s each) and prints the ones that fail. args: none. Needs THREE_PACKAGE_ROOT.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
const files = readdirSync('tests').filter((f) => /\.test\.m?js$/.test(f)).sort(), failed = [], hook = ['--import', './tests/uxml/three-path.mjs'];
const run = (args) => new Promise((done) => spawn(process.execPath, args, { stdio: 'ignore', timeout: 50000 }).on('exit', (code) => done(code === 0)));
const queue = [...files];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) { const file = `tests/${queue.shift()}`; if (!(await run([...hook, '--experimental-default-type=module', file])) && !(await run([...hook, file]))) failed.push(file); } }));
console.log(`${files.length} test files, ${failed.length} fail\n${failed.sort().join('\n')}`);
```

```js
// TOOL: privacy-check.mjs
// Looks in the given files for line names, tags and references of the benchmark. Prints file names and counts only.
// args: benchmark JSON, then files or folders
import { readFileSync, readdirSync, statSync } from 'node:fs';
const [bench, ...paths] = process.argv.slice(2), words = new Set();
for (const branch of JSON.parse(readFileSync(bench, 'utf8'))) for (const item of [branch, ...branch.children]) {
  for (const text of [item.name, item.attributes?.NAME, item.attributes?.REF, item.attributes?.CREF, item.attributes?.HREF, item.attributes?.TREF]) for (const word of String(text || '').split(/[\s/"=]+/).flatMap((w) => [w, ...w.split('-')])) if (word.length >= 6 && /\d{3}/.test(word)) words.add(word.toLowerCase());
}
const files = paths.flatMap(function list(f) { return statSync(f).isDirectory() ? readdirSync(f).flatMap((n) => list(`${f}/${n}`)) : [f]; });
let found = 0;
for (const file of files.filter((f) => !/\.(png|rvm)$/.test(f))) { const text = readFileSync(file, 'utf8').toLowerCase(), hits = [...words].filter((w) => text.includes(w)).length; if (hits) { found += 1; console.log('NAMES FOUND', file, hits); } }
console.log(found ? 'FAIL: do not commit these files' : `PASS ${files.length} files hold no names from the benchmark`); process.exitCode = found ? 1 : 0;
```

```js
// TOOL: retire-list.mjs
// Prints docs/RETIRED.md: what the 3D Json Viewer tab uses, what only the two hidden tabs use, and all XML code.
// It follows static imports, dynamic imports and new URL(...) with a fixed text. args: checkout root
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.argv.at(-1)), link = /(?:import\s+(?:[^'"()]+?\s+from\s+)?|export\s+[^'"()]+?\s+from\s+|import\s*\(\s*|new\s+URL\(\s*)['"]([^'"]+)['"]/g;
const text = (f) => readFileSync(path.join(root, f), 'utf8'), all = [];
(function scan(dir) { for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) { const f = path.join(dir, e.name); if (['.git', 'node_modules', 'tests'].includes(e.name)) continue; if (e.isDirectory()) scan(f); else if (/\.m?js$/.test(e.name)) all.push(f); } })('');
const reach = (roots, stop = []) => { const seen = new Set(), queue = [...roots]; while (queue.length) { const f = queue.pop(); if (seen.has(f) || stop.includes(f) || !/\.m?js$/.test(f) || !existsSync(path.join(root, f))) continue; seen.add(f); for (const m of text(f).matchAll(link)) { const to = m[1].split('?')[0]; if (to.startsWith('.')) queue.push(path.relative(root, path.resolve(root, path.dirname(f), to))); } } return seen; };
const JSON_TAB = ['tabs/viewer3d-json-tab-renderer.js', 'stage/worker/stage-worker.js'], HIDDEN = ['tabs/viewer3d-tab.js', 'tabs/viewer3d-rvm-tab-renderer.js', 'rvm/AvevaJsonAutoConnectOverride.js', 'rvm/RvmFileLoadedBridge.js', 'rvm/AvevaJsonVisibleFallbackPatch.js', 'rvm-viewer/RvmSupportSymbols.js', 'rvm-viewer/RvmSupportIndexAttributeBridge.js', 'tabs/viewer3d-rvm-file-dialog-singleton.js', 'tabs/viewer3d-rvm-uxml-import-addon.js'];
const tab = reach(JSON_TAB), hidden = reach(HIDDEN), shell = reach(['core/app-standalone-runtime.js'], ['tabs/viewer3d-tab.js', 'tabs/viewer3d-rvm-tab-renderer.js', 'tabs/viewer3d-json-tab-renderer.js']);
const lines = (list) => list.reduce((n, f) => n + text(f).split('\n').length, 0), size = (list) => `${list.length} files, ${lines(list)} lines`;
const xml = all.filter((f) => /xml/i.test(f) && !/uxml|TagXml/i.test(f)), only = all.filter((f) => hidden.has(f) && !tab.has(f) && !shell.has(f)), unused = all.filter((f) => !hidden.has(f) && !tab.has(f) && !shell.has(f)), stillUsed = xml.filter((f) => tab.has(f));
const list = (files) => files.sort().map((f) => `- \`${f}\``).join('\n');
console.log(`# To be retired

UXML is the only exchange format from now on. XML code and the two hidden tabs are **to be retired**. Nothing listed
here is deleted yet; deleting needs the owner's OK. Do not add new code that imports these files.
Made by \`node tests/uxml/retire-list.mjs .\`; run it again after a change.

| Group | Size |
| --- | --- |
| All code, without tests | ${size(all)} |
| Used by the 3D Json Viewer tab (stays) | ${size([...tab])} |
| Used only by the two hidden tabs | ${size(only)} |
| Reached by no tab in this scan | ${size(unused)} |
| XML code, by file or folder name | ${size(xml)} |

The scan follows fixed import texts only. A file "reached by no tab" may still be loaded by a computed name.

## XML code the 3D Json Viewer tab still uses

These need a new home before the XML folders can go.

${list(stillUsed)}

## XML code to be retired

${list(xml.filter((f) => !tab.has(f)))}

## Used only by the hidden tabs "3D Viewer" and "3D RVM Viewer"

${list(only)}`);
```
