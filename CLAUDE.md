# Shelter

Self-hosted home hub: plugins bring devices, media, and data sources; a web shell (`apps/web`), a webOS TV app (`apps/tv`), and an AI agent use them.

- `docs/architecture.md`: hub, SDK, interface packages, and architectural decisions.
- `docs/ui.md`: web shell, UI SDK (`@shelter/sdk`), and plugin UI contract.

## Commands

- `make check` — full verification gate (ruff lint/format, prettier, pyright strict, tsc, typegen check, styling check, layer check, pytest, vitest, build, playwright).
- `make fmt` — format Python and web files.
- `make typegen` — regenerate TypeScript types from Python models.

Update `docs/architecture.md` or `docs/ui.md` when changing an interface, wire contract, or design decision.

## Code Conventions

- **Python 3.12+**: `pyright` strict, `ruff`. Keep `shelter-core` public APIs fully typed (no `Any`).
- **TypeScript / CSS / JSON / HTML**: Prettier defaults; Tailwind CSS 4 with tokens from `packages/ui/src/theme.css`; Phosphor icons only (`apps/web/scripts/check-styling.ts`).
- **One-way dependencies**: `plugins` → `interfaces` → `core`; `apps/hub` → `core`; nothing depends on a plugin; `@shelter/sdk` never imports `@shelter/media`. Enforced by `scripts/check_layers.py`.
- **State & DI**: Pass dependencies through constructors; module-level state is constants only.
- **Async**: Own tasks with `asyncio.TaskGroup`; bound external I/O with `asyncio.timeout`.
- **Types**: Pydantic models at boundaries (settings, state, wire, DB JSON); `@dataclass(frozen=True, slots=True)` for internal records; `Protocol` for seams.
- **Errors**: Use the hierarchy in `shelter-core`; the hub maps errors to wire codes in one place.
- **Clarity**: Prefer plain control flow and obvious code over clever abstractions. Only write comments explaining *why* (constraints, invariants, workarounds) — never restate what the code does.
- **Tests**: Test behavior through public interfaces; put doubles at I/O edges and run real internal classes.

## Commits

- Conventional Commits with package/plugin scope (e.g. `feat(hub): supervise connections with backoff`). Checked by `.githooks/commit-msg`.
- Keep commits atomic and buildable. No AI attribution footers.
