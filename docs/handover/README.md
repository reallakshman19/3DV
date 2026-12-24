# Handover: UXML in the 3D Json Viewer tab

- [PLAN.md](PLAN.md): the plan. Appendix A is the handover: findings, results, rules, open points. Appendix B is the code.
- [evidence/](evidence/): output of the checks, made after the plan was carried out (`after-*`). The output of the
  rehearsal was lost with the session that made it; its figures are in A4 to A6 of the plan.
- `tests/uxml/`: the checks themselves. Each file says at its top what it does and which arguments it takes.

Changed since the plan was written:

- PR #1 was merged into `main` on 2026-12-23, before the plan was carried out. `main` then held the same files as the
  commit merged here.
- The import into PipeComponentData, unproven in A8 point 2, passes: `evidence/after-import-check.txt`.
- Two real E3D exports were tried after the plan. They showed five faults that the made-up files had not: names that ran
  on into the bytes behind them, elbows written twice, gaskets as empty items, support discs taken for route parts, and
  rim diameters on flanges and valves. All are fixed; `tests/uxml/e3d-forms.rvm` holds the same forms with made-up data.
  So `RvmRoute.js`, `RvmWideRecordReader.js`, `make-rvm.mjs` and `uxml-cases.mjs` are newer than in Appendix B.
  Do not run `apply-plan.mjs` for them again.
- A third export, with steel, showed that a line (code 10) is a width and a length along Z, not a start and an end along X
  as A9 of the plan says. Fixed. In the same file the box of each sphere is twice the size drawn. The size drawn is
  right: the number is a diameter (55 mm), the balls sit on the joints of 50 mm handrail tubes, and two pairs stand
  105 mm apart, so balls of 110 mm would run into each other.
- The staged JSON files come from `converters/rmss-attribute-parser.js` in the repository `3D_Converters`. Do not copy
  the change of step 5 there on its own. Its XML writer leaves instruments out, so there the pipe laid through an
  instrument is all that joins the line. The writer has to write the instrument first.
- The tabs 3D Viewer and 3D RVM Viewer, hidden by the plan, are deleted, with `config/tab-visibility.json`. What was worth
  keeping is in the 3D Json Viewer tab, see `docs/uxml-in-the-json-tab.md`. `docs/RETIRED.md` now lists left-over code.
