# Shelter v3

A self-hosted home hub: plugins bring devices, media and data sources; a web shell and a webOS
app use them; an agent has the same abilities. `docs/architecture.md` is the contract: the
SDK, the kernel, the interface packages and decisions V1–V18. `docs/ui.md` is the same for
the shell, the SDK and the plugin UIs. `docs/plan.md` is the build order, one slice at a time.

## Working here

- Build in **slices**: one slice per session, run with `/slice`. Read the architecture
  sections a slice names before writing code for it.
- `make check` is the gate: lint, format check, pyright strict, tests. A slice is done only
  when it is green.
- A change to an interface or decision goes into `docs/architecture.md` in the same commit
  as the code. A change to the UI contract goes into `docs/ui.md`.
- History: v3 replaced v2, and v2 replaced v1. `docs/parity.md` maps each v2 function to
  v3. v2's code and documents are at commit `8a05c5b` (`git show 8a05c5b:<path>`); v1 is
  the checkout at `~/dev/shelter`. Both are read-only and rarely needed.

## Rules

The Rules of `docs/plan.md`, now that the port from v2 is done. They hold for every slice;
the reviewer checks them.

1. **Done means all of it.** No stale code or compatibility layer is left, and the system
   works as `docs/architecture.md` says. A slice that leaves something behind writes it into
   a later slice's entry.
2. **No function is dropped.** v3 does everything v2 does, for a person, the agent and a
   plugin. A removal is a decision in the architecture, never silent: a test of a function
   stays, or the architecture says why the function goes.
3. **Clear over clever.** Plain control flow, full names, the standard patterns of the
   language and its libraries. Longer and obvious beats shorter and dense. No metaclass,
   descriptor or decorator trick where a function or a class does the job.
4. **The code is the documentation.** No comment or docstring that says what the code says.

## Code

- Python 3.12+, pyright strict, ruff. The public API of `shelter-core` is fully typed, with no
  `Any`.
- TypeScript, JavaScript, CSS, JSON and HTML: Prettier with its defaults. `make fmt`
  formats them; `make check` checks them.
- Dependencies point one way (architecture §3): plugins → interfaces → core, the kernel →
  core, nothing → a plugin; `@shelter/sdk` never imports `@shelter/media`.
  `scripts/check_layers.py` enforces it in `make check`.
- Dependencies arrive through constructors. Module state is constants only.
- Async: `asyncio.TaskGroup` owns every task; `asyncio.timeout` bounds every call that leaves
  the process.
- Data that crosses a boundary (settings, state, wire, DB JSON) is a pydantic model. Internal
  records are `@dataclass(frozen=True, slots=True)`. Seams (engine, LLM, process runner) are
  `Protocol`s.
- Errors come from the one hierarchy in `shelter-core`; the kernel maps them to wire codes in
  one place.
- One module, one job; about 300 lines is the point to split.
- Tests exercise behaviour through public interfaces. Doubles sit at I/O edges (HTTP, devices,
  subprocesses, the model); our own classes run for real.

## Prose

Tight, plain technical English (ASD-STE100 as a guide): short sentences, active voice, one idea
each. No mannered prose, filler, filler sections or emoji. Applies to comments, commits, PRs,
docs and replies.

## Comments

The code is the source of truth. A comment never mirrors it. Comment only a why the code cannot
show: intent, a constraint, a workaround. One line where possible. No change narration, no
commented-out code. Public API docs where the language or repo expects them.

## Commits

- Conventional Commits. The scope is the package or plugin: `core`, `kernel`, `media`, `web`,
  `sdk`, `tapo`, `docs`… Example: `feat(kernel): supervise connections with backoff`.
- Split by feature, then by logical change if that helps review. Every commit builds.
- No attribution (`Co-Authored-By`, "Generated with …") in commits or PRs.
- `.githooks/commit-msg` checks the format; `make install` points git at it.
