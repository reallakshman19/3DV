# 3DV → PipeComponentData UXML export

In **3D Json Viewer**, open a topology-bearing Stage JSON / ATT-managed hierarchy, then select **Exports → UXML**. The file downloads as `<source-stem>.uxml`. In PipeComponentData **3D Iso Draw**, use **Open / Import UXML** and select that file. This exports the loaded source model, not the transient selection, hidden objects, exploded views, render mesh or visible LOD.

The UXML XML envelope is `uxml-topology-v1` / `UXML-TOPOLOGY-FULL`; it uses PipeComponentData's `ISO3D_ROUNDTRIP_ADAPTER` layout so exact node identities, coordinates, segments, material, explicit OD/wall, circular arc metadata and explicitly mapped restraints survive its actual import. The header attributes the source to 3DV; it does not claim a PipeComponentData-origin model or a qualified engineering calculation. The source's actual named lines and stable source Stage node IDs remain attached.

## Geometry and engineering custody

- Source coordinates come from explicit APOS/LPOS/POS/BPOS (or EP/CP/BP aliases), not a bounding box, shape, semantic name or tessellation. The ATT-managed hierarchy format has mm and AVEVA E/N/U (+Z up). A source with unestablished up-axis, including InputXML-derived Stage JSON, prompts for explicit +Y or +Z; a cancelled/invalid answer makes no download. Coordinates are converted to target +Z up/mm once. Missing units are refused.
- Exact coincident source endpoints on the same declared line join; explicit shared source node numbers also join, including across lines. Conflicting positions for one explicit ID are refused. Distinct lines are not proximity-welded or connected via visual intersections.
- Circular elbows use source tangent endpoints and corner only when both measured takeouts agree and arc geometry checks. Unverified bends are chord-only review cases; no fabricated radius. Tees preserve the declared path and explicit distinct branch port; a missing branch port isn't invented. Zero-length/nonexistent physical component endpoints are omitted with diagnostic.
- Explicit outside diameter and wall dimensions are preserved. Missing/invalid OD or wall stays null; a nominal bore is not an OD and no standard schedule/wall is silently selected. Existing enriched source records and unconverted process properties are retained as review metadata, not silently promoted into solver values. Source reducer outlet section and tee branch section are independent.
- Source supports attach only to a uniquely matching source line endpoint or a unique exact straight-pipe interior point (split at that point). Explicit known anchor/pin or tightly declared zero-gap axis-compatible supported restraints may carry the target mechanical restraint. Unknown gap, ambiguous host, unsupported direction, combined mechanics and uncertain restraint kind stay unassessed; source location and declared attributes retained in node or diagnostics. An unresolved support is not silently applied. Geometry-only RVM/diagnostic meshes lacking route ports are not exportable.
- After export, a visible notification and status indicate segment/support counts, warning count and omitted components; UXML Diagnostics retains evidence. A geometry import is not a fully populated, stress-qualified input. Review all warnings and supply verified dimensions, supports and operating conditions before analysis.

## Verification commands

```sh
# Exact target importer checkout (read-only reference)
git clone https://github.com/reallakshman19/PipeComponentData.git ../pipecomponentdata
git -C ../pipecomponentdata checkout 0c8286503a6556103a548d23ead3539733cdd904
PIPECOMPONENTDATA_CHECKOUT=../pipecomponentdata npm test
node --test tests/viewer3d-json-tab-shell.test.js
# For actual UI downloads: serve the 3DV root and supply Playwright/Chromium.
# If CDN networking is unavailable, use an installed exact three@0.160.1 package.
PIPECOMPONENTDATA_CHECKOUT=../pipecomponentdata npm run test:uxml:browser
```

The test uses the actual pinned `fromIsoUxmlXml` code from PipeComponentData (the same parser called by its Import UXML handler). The optional `PIPECOMPONENTDATA_URL` browser test also exercises the real target Import UXML file input if its full static app is served. Without the checkout the two cross-repository tests explicitly skip; the other unit and source guards still run. The new CI is read-only verification, not deployment.

## Observed qualification (23 December 2026)

- The actual desktop browser showed UXML in the Exports group, disabled until a valid model loaded. A real browser download of a synthetic straight–elbow–straight source was accepted by the actual PipeComponentData 3D Iso Draw file input: banner **Imported UXML (4 nodes, 3 seg)**, visible circular elbow length 157.08 mm, source 114.3 × 6.02 mm pipe and explicit anchor preserved. The +Y source test converted once, missing wall remained null and a visible review warning appeared. Four real browser checks, zero page errors or failed requests.
- Pinned actual 276-branch repository managed-stage fixture: **4,095 nodes, 3,912 imported segments, 368 circular elbows, 661 associated support locations**, zero applied restraints because the actual source lacks sufficient mechanical basis. 131 omitted components lacked distinct source ports, 4,798 review warnings (missing physical section, unresolved support/branch/outlet/etc.). These are disclosed source-data limits, not a fully analysis-ready plant model. No source geometry inferred from render meshes.
- The prior general regression suite has nine pre-existing failures (one Windows-only benchmark file path and eight existing guard/parser/UI tests). The exact base checkout was replayed; the same nine failures were present. New targeted and cross-repository checks pass; do not claim the historical suite is wholly green.

## Connectivity and orphan validation (follow-up)

**Exports → UXML QA** downloads `<source>-connectivity.json` before exporting, with structural checks, graph components, per-line/branch split groups, endpoint pairs, source branch HREF/TREF references, isolated segments, duplicate member endpoints, omitted items and unresolved support records. Every UXML export also runs the same validator; results are in Header.connectivity and Diagnostics. Invalid/duplicate node and segment identities, dangling references, zero-length spans, orphan anchors and unhosted exported support anchors **block** export. Physical review findings do not authorize a topology change. No automatic snap, weld or overlap deletion occurs. Multiple connected groups across unrelated lines are not inherently an error; split declared lines/branches and reciprocal source references are specifically distinguished.

The same exact 276-branch fixture was audited before and after the validator. The actual target import's 4,095 node objects and 3,912 segment objects matched the prior candidate exactly (including section, source identity, supports and arc metadata). Observed:

| Check | Result |
| --- | ---: |
| Structural orphan anchors / dangling endpoints / zero-length exported segments | 0 / 0 / 0 |
| Connected graph groups; declared lines | 236; 120 |
| Split declared lines; split source branches | 49; 2 |
| Single-member isolated groups | 9 (4 flanges, 3 gaskets, 1 reducer, 1 valve) |
| Single-incident free endpoints / unique-neighbour terminals | 453 / 474 (21 masked by parallel members) |
| Exact duplicate member endpoint groups | 53; all source-generated PIPE + INST pairs |
| Explicit exact unjoined source references | 92 directed references; **46 unique reciprocal pairs** |
| Near unjoined terminal pairs (audit radius 5 mm) | 50: 46 exact cross-line; 4 same-line near pairs |
| Source branches with no exportable segment | 5 of 276 |
| Unattached support source rows | 78 of 1,331; 1,253 associated records at 661 locations; no inferred mechanics |
| Omitted source items | 131 zero-length source endpoint pairs (65 OLET, 34 INST/rigid, 18 elbow, 12 flange, 2 tee); not silently converted into members |

The two split source branches have gap candidates of approximately 0.001 mm and 0.179 mm. The 46 reciprocal exact referenced pairs are strong **resolution candidates**, not generic proximity matches; the 53 overlap groups are generated pipe/instrument conflicts that need source precedence review. A separate repair decision can establish true source-backed joins, resolve instrument vs generated pipe authority, and review point fittings/supports. The validator does not remove or connect them. The current model's topology status is REVIEW_REQUIRED, not an analysis-ready network. Other branch reference dispositions include 70 exact shared anchors, 152 referenced target endpoint mismatches, 69 referenced items with no exported route, and declared/external terminals. The full machine report preserves branch/name/point/anchor IDs for review.

Regression tests exercise disconnected source branches, reciprocal references, sub-mm gaps, parallel coincident members and masked terminals, orphan anchors/dangling validation and no mutation. Browser QA downloads an actionable report for both connected and disconnected source fixtures and then the target UI verifies the original export. This export validation is specific to 3DV; PipeComponentData is not modified.

## Reviewed topology repairs (derived export only)

1. Open the source JSON. Select **Exports → UXML Repair**. The dialog shows exact reciprocal source connections (recommended, checked by default), generated-pipe overlaps (unchecked), and nonzero gap candidates (unchecked).
2. Inspect the source branch/reference and original endpoint details. Use **Select eligible** or individual checkboxes for a category. For nonzero gaps enter an explicit 0–5 mm tolerance and refresh candidates. Only a mutually-nearest same-branch pair of unprotected, opposing straight pipe endpoints aligned with the existing axis can move; the moving endpoint and gap are shown. Fittings, supported or explicit-identity anchors, ambiguous or competing references, and direction changes are rejected.
3. Select **Preview selected repairs**, verify before/after connected groups, unresolved references, overlaps and orphan count. Changing selection invalidates the preview. Apply explicitly, then use **UXML** or **UXML QA**. QA includes the user-approved receipt. **Use original UXML** restores the unmodified export. Cancelling does not change export state; opening a new source clears approved selections.
4. Import the derived file in PipeComponentData. Do not force a high tolerance in its Topology Audit; it deliberately refuses source-tagged free endpoints and avoids unsafe geometry edits. Source JSON, original coordinates, branch identifiers and support records are retained. Native INST geometry is never deleted; generated PIPE suppression requires explicit source provenance, same branch, exact endpoint pair, native reference, owner, two distinct arrival/leave ports and bore evidence. Source copies of the suppressed records are retained in native segment metadata and the export receipt.

On the 276-branch fixture, all 46 reciprocal cross-line joins are eligible with **zero coordinate displacement**. All 53 parallel overlaps are shown; 50 satisfy suppression safeguards and 3 touch support/fitting anchors and remain blocked. With the 96 eligible exact/overlap actions explicitly approved: 4,095 → 4,049 nodes; 3,912 → 3,862 segments; 236 → 190 groups; 46 → 0 exact reciprocal unjoined pairs; 53 → 3 overlaps. All 368 arc definitions and 661 support records are unchanged; 78 unhosted support rows, 131 source omissions, two split source branches and four nonzero candidate endpoint pairs remain unassessed. Actual 0.001 and 0.179 mm gaps are between fittings, so the planner refuses to move them. Larger nearby pair alternatives are not valid pipe-end corrections. This is a **REVIEW_REQUIRED** export, not a piping stress qualification.

## Reviewed support location recovery and protected attachment overlap
Open **UXML Repair**. The separate **Support-location tolerance (mm)** (0–0.5) is independent of the connection tolerance. Refresh candidates after editing; exact joins remain suggested, but location groups and protected overlaps are opt-in. Review the raw source and projected point and host, select supported groups, preview the resulting unhosted row count and topology, then Apply. The source JSON is never modified. Reload another source or Use original UXML to reset.

- Recovery projects only a unique same-source-branch straight PIPE. A boundary within tolerance of another same-branch member, source-owner mismatch, nonstraight/locked host, protected existing endpoint, or a proposed span shorter than 1 mm fails closed. Numerically identical projected stations group their original source rows; distinct locations less than 1 mm apart are held for review. Conflicting simultaneous pipe translations and location recovery are rejected rather than silently moving the station.
- For an interior location, split the original pipe along its unchanged axis; duplicate exact section/material/source metadata, keep original member/ports in the receipt, retain source point and reviewed projected point, and allocate stable new IDs. For an eligible endpoint attach without moving it. The support is **FREE / UNREVIEWED, location only**. Raw declared type, gap, stiffness, friction and all source attributes remain evidence, never solver inputs inferred by this recovery.
- SREF records are explicitly reference-only, never new physical supports or split points. Their raw attributes and original points remain in the repair receipt and unresolved diagnostics. No assumed linking by similar tag.
- The three protected overlap pairs appear in a separate opt-in category only when the source attachment is an unreviewed FREE ATTA placeholder (explicit source ATTA spec, MTOC OFF, SPKBRK false, no source restraint fields), both unchanged anchors retain the native instrument and an additional incident member, and support provenance remains unchanged. Applied restraints, fitting-node semantics and competing/conflicting selections remain blocked.
- Actual 276-branch fixture: **39** recoverable location groups covering **49** non-SREF source rows, 2 conflicting non-SREF source stations held (0.007 mm apart), 6 non-SREF outside the cap, 21 SREF reference-only. All 3 previously protected generated overlaps are eligible only after independent explicit selection. With all 138 eligible actions explicitly selected (46 exact joins, 53 generated overlap suppressions incl. 3 protected, 39 support-location groups): 4,087 nodes, 3,897 segments, 700 support locations, 190 connected groups, zero coincident duplicate groups, zero orphan anchors, zero mechanically applied supports. Original 368 arcs and 661 support records unchanged, all original surviving node coordinates exact, split pipe length/sections conserved. 29 unhosted source rows remain (21 marker-only, 2 near conflicting, 6 larger offset), 2 fitting gaps and 131 zero-port omissions remain blocked. Source/engineering status REVIEW_REQUIRED.
