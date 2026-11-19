---
name: slice
description: Build one slice of docs/plan.md, from reading to commits.
disable-model-invocation: true
argument-hint: "[slice number]"
---

Build one slice: the one numbered in `$ARGUMENTS`, else the first `todo` row in
`docs/plan.md`. One slice per session; stop after step 8.

## 1. Frame

Read the slice's entry in `docs/plan.md`, every architecture section it names, and the v1
files it lists. Note the base commit (`git rev-parse HEAD`).

Done when you can state the slice's **done when** in one sentence and list the modules you
will create or change.

## 2. Size

Estimate the change. If it will not fit one session (well past ~800 changed lines, or it
changes another package's public API besides the one it builds), split it: replace its row
with smaller rows in `docs/plan.md`, commit that as `docs(plan): split slice N`, and stop.

Done when the slice fits or the split is committed.

## 3. Build

- `core` and `kernel`: **red first**. Write a failing test for each behaviour in the done-when,
  then the code that turns it green.
- Plugins and ported code: copy the v1 leaf code, reshape it to the v2 interfaces, then test
  it at its I/O edge.
- Keep to the slice. Work for a later slice becomes a line in that slice's entry.

Done when every behaviour in the done-when has a passing test.

## 4. Gate

Run `make check`. Fix until it is green.

## 5. Review

Dispatch the `reviewer` agent with the slice number and the base commit. Fix every must-fix
finding, then run `make check` again. Repeat until the reviewer returns no must-fix. Fix a nit
when it is cheap; leave the rest.

Done when the latest review has no must-fix and `make check` is green.

## 6. Commit

Split the work into Conventional Commits by feature, then by logical change. Stage each commit
so it builds on its own. An interface or decision that changed during the slice goes into
`docs/architecture.md` in the commit that changes the code. Follow the commit rules in
`CLAUDE.md`.

Done when `git status` is clean and `git log <base>..` shows the slice's commits.

## 7. Record

Set the slice's row in `docs/plan.md` to `done (<short hash of its first commit>)` and commit
it as `docs(plan): mark slice N done`.

## 8. Report

Three short parts: what the slice built, what it ported from v1, and what it left for later
slices. Then stop.
