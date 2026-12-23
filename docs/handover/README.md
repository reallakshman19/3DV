# Handover: UXML in the 3D Json Viewer tab

- [PLAN.md](PLAN.md): the plan. Appendix A is the handover: findings, results, rules, open points. Appendix B is the code.
- [evidence/](evidence/): output of the checks, made after the plan was carried out (`after-*`). The output of the
  rehearsal was lost with the session that made it; its figures are in A4 to A6 of the plan.
- `tests/uxml/`: the checks themselves. Each file says at its top what it does and which arguments it takes.

Changed since the plan was written:

- PR #1 was merged into `main` on 2026-12-23, before the plan was carried out. `main` then held the same files as the
  commit merged here.
- The import into PipeComponentData, unproven in A8 point 2, passes: `evidence/after-import-check.txt`.
