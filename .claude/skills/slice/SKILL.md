---
name: slice
description: Build one slice of docs/plan-v3.md, from reading to commits.
disable-model-invocation: true
argument-hint: "[slice number]"
---

Build one slice: the one numbered in `$ARGUMENTS`, else the first `todo` row in
`docs/plan-v3.md`. One slice per session; stop after step 8.

The four Rules at the top of `docs/plan-v3.md` (also in `CLAUDE.md`) hold for every step:
done means all of it, no function is dropped, clear over clever, the code is the
documentation.

## 1. Frame

Read the slice's entry in `docs/plan-v3.md`, every section of `docs/architecture-v3.md` it
names, and the `v2/` files it lists with their tests. Note the base commit
(`git rev-parse HEAD`).

Done when you can state the slice's **done when** in one sentence and list the modules you
will create, change or move out of `v2/`.

## 2. Size

Estimate the change. If it will not fit one session (well past ~800 changed lines, or it
changes another package's public API besides the one it builds), split it: replace its row
with lettered rows in `docs/plan-v3.md` (`19a`, `19b`), commit that as
`docs(plan): split slice N`, and stop.

Done when the slice fits or the split is committed.

## 3. Build

- `core` and `kernel`: **red first**. Write a failing test for each behaviour in the done-when,
  then the code that turns it green.
- Ported code: `git mv` it out of `v2/` into its v3 place, with its tests, then reshape it
  to the v3 interfaces there. It keeps its behaviour under its own tests. Remove its
  redundant comments (rule 4) and untangle what is hard to read (rule 3). Never edit, build
  or check what stays in `v2/`.
- A v2 test of the slice's code is ported, or its behaviour is shown to be in the
  architecture §11 (rule 2).
- Keep to the slice. Work for a later slice becomes a line in that slice's entry (rule 1).

Done when every behaviour in the done-when has a passing test.

## 4. Gate

Run `make check`. Fix until it is green. No skipped or xfailed tests, no deleted test
unless its behaviour is in the architecture §11, no `# type: ignore` or `cast` where a type
can be fixed, no stub that pretends to work.

## 5. Review

Dispatch the `reviewer` agent with the slice number and the base commit. Fix every must-fix
finding, then run `make check` again. Repeat until the reviewer returns no must-fix. Fix a nit
when it is cheap; leave the rest.

Done when the latest review has no must-fix and `make check` is green.

## 6. Commit

Split the work into Conventional Commits by feature, then by logical change. Stage each commit
so it builds on its own. An interface or decision that changed during the slice goes into
`docs/architecture-v3.md` in the commit that changes the code. Follow the commit rules in
`CLAUDE.md`.

Done when `git status` is clean and `git log <base>..` shows the slice's commits.

## 7. Record

Set the slice's row in `docs/plan-v3.md` to `done (<short hash of its first commit>)` and
commit it as `docs(plan): mark slice N done`.

## 8. Report

Short parts: what the slice built, what it moved out of `v2/` and what stays there, and what
it left for later slices. Then stop.
