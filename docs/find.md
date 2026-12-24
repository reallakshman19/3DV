# Find by attribute

**Find** in the toolbar, or the key `/`. The text field looks in names, ids, types, classes and references, as before.
**+ Attribute condition** adds conditions such as:

| Attribute | Condition | Value |
| --- | --- | --- |
| Type | is | Valve |
| Size DN | at least | 100 |
| Material | is empty | |

- The attribute field offers what is filled in somewhere in the open model: first the values of the [lists](lists.md) (Type,
  Size DN, Line number, Material and so on), then every attribute of the source under its own name. Values from the masters, such
  as Design temperature C, are there after the enrichment has been run in E Work.
- The value field offers the values that the attribute has, the most frequent first.
- Leave the attribute empty to look in all of them. The line under each result says where the value was found.
- With two or more conditions, choose whether all must hold or any one is enough.
- Numbers are compared as numbers: `100` finds `100mm` and `100.0`, but not `100kg`. Capitals do not matter, except to tell apart two attributes
  such as `Type` and `TYPE`.
- *is not* and *does not contain* find items that have the attribute with another value. Items that do not have it at all are
  found with *is empty*. `---`, `unset` and `nulref` count as empty. Points and other compound attributes are left out.

**Select all**, **Show only these**, **See through the rest** and **Hide** take everything that was found. After *Show only these*,
the Lists buttons save a list of just these parts.

**Saved searches.** Give the search a name and press Save; the same name saves over it. They are kept in this browser, for every
model you open here. They are not in the model or in the review file, and nothing is uploaded.

Code: `stage/search/`, `stage/ui/JsonViewerSearchDialog.js`, `stage/ui/JsonViewerFindActions.js`.
Checks: `tests/viewer3d-json-find.test.mjs` and the case `find` of `tests/uxml/browser-check.mjs`.
