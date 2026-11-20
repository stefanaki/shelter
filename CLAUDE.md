# Shelter v2

A self-hosted home hub: plugins bring devices, media and data sources; a web shell and a webOS
app use them; an agent has the same abilities. `docs/architecture.md` is the contract: the
kernel, the plugin SDK, the wire protocol and decisions D1–D19. `docs/ui.md` is the same for
the shell, the SDK and the plugin UIs (decisions U1–U18). `docs/plan.md` is the build order,
one slice at a time.

## Working here

- Build in **slices**: one slice per session, run with `/slice`. Read the architecture
  sections a slice names before writing code for it.
- `make check` is the gate: lint, format check, pyright strict, tests. A slice is done only
  when it is green.
- v1 is the checkout at `~/dev/shelter`, read-only. Port its **leaf code** (device and service
  clients, the go2rtc engine, processes, push crypto, the agent loop, pairing) and reshape it
  to v2 interfaces. Take structure only from `docs/architecture.md`; §9 lists what v1 had that
  v2 replaces.
- A change to an interface or decision goes into `docs/architecture.md` in the same commit as
  the code.

## Code

- Python 3.12+, pyright strict, ruff. The public API of `shelter-core` is fully typed, with no
  `Any`.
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

- Conventional Commits. The scope is the package or plugin: `core`, `kernel`, `api`, `web`,
  `tapo`, `docs`… Example: `feat(kernel): supervise connections with backoff`.
- Split by feature, then by logical change if that helps review. Every commit builds.
- No attribution (`Co-Authored-By`, "Generated with …") in commits or PRs.
- `.githooks/commit-msg` checks the format; `make install` points git at it.
