# Build plan

One slice per session (`/slice`). A slice ends with `make check` green, a review with no
must-fix findings, and its commits. Slices run in order; each one builds on the ones before.
v1 paths are relative to `~/dev/shelter`.

## Status

| # | Slice | Status |
|---|---|---|
| 0 | Workspace | done (5a2dd2c) |
| 1 | Core: types and settings | done (61d1308) |
| 2 | Core: operations and contracts | split → 2a, 2b |
| 2a | Core: operations, contracts, plugin | done (19ee6f3) |
| 2b | Core: the `tv`, `media` and `audio` contracts | done (35b2dd7) |
| 3 | Kernel: state and operations | done (04ec1ad) |
| 4 | Kernel: config and database | done (f11bfbf) |
| 5 | Kernel: connections | split → 5a, 5b |
| 5a | Kernel: scope and supervisor | done (03fccd6) |
| 5b | Kernel: connection rows and discovery | done (c9f755b) |
| 6 | Kernel: app, auth and CLI | split → 6a, 6b |
| 6a | Kernel: clients and pairing | done (5f588ec) |
| 6b | Kernel: app assembly, admin socket and CLI | done (ae41fef) |
| 7 | Kernel: clients and wire protocol | split → 7a, 7b, 7c |
| 7a | Kernel: WebSocket session and sync | done (9626300) |
| 7b | Kernel: channels | done (0b660b0) |
| 7c | Kernel: admin operations | done (e46d47e) |
| 8 | Web shell on v2 | done (05f645f) |
| 9 | Weather (tracer bullet) | split → 9a, 9b, 9c |
| 9a | Kernel: plugin UIs | done (76aa532) |
| 9b | Web: connections screen on v2 | done (e809fff) |
| 9c | Weather | done (7d1235d) |
| 10 | Tapo | done (62a8d91) |
| 11 | LG TV and the `tv` contract | done (6ecb00f) |
| 12 | Media contracts and Jellyfin | split → 12a, 12b |
| 12a | Kernel: media images and types | done (69cec41) |
| 12b | Jellyfin | done (dea8b86) |
| 13 | Screen | split → 13a, 13b, 13c |
| 13a | Core and kernel: the advanced tier | done (d174981) |
| 13b | Screen | done (6c625ff) |
| 13c | Web: the TV player on the screen channel | done (e8c7250) |
| 14 | Processes and OAuth | split → 14a, 14b |
| 14a | Processes | done (d7416d1) |
| 14b | OAuth | done (870f132) |
| 15 | Spotify | split → 15a, 15b, 15c |
| 15a | Spotify: account and library | done (53cad2a) |
| 15b | Spotify: Soloist players | done (d63f2ba) |
| 15c | Spotify: other Connect devices | done (3e67806) |
| 16 | PipeWire | done (d781dd0) |
| 17 | Kubernetes | split → 17a, 17b, 17c, 17d |
| 17a | Core and kernel: pages and query data | done (ac38540) |
| 17b | Web: pages and queries on v2 | done (deac897) |
| 17c | Kubernetes | done (8656a78) |
| 17d | Kubernetes UI | done (7f7bbc7) |
| 18 | Streams and webcam | split → 18a, 18b, 18c |
| 18a | Core and kernel: the stream registry and video routes | done (6adcd65) |
| 18b | Streams: the go2rtc engine | done (4ec9ea9) |
| 18c | Webcam | done (c35b29f) |
| 19 | Automations | split → 19a, 19b, 19c, 19d |
| 19a | Core and kernel: the catalog and the `automation` type | done (97afed1) |
| 19b | Automations: model, store and operations | done (5b79a38) |
| 19c | Automations: triggers and conditions | done (df0fd15) |
| 19d | Automations UI | split → 19d1, 19d2 |
| 19d1 | Automations UI: the page and scene cards | done (aa1af7b) |
| 19d2 | Automations UI: the editor | split → 19d2a, 19d2b, 19d2c |
| 19d2a | Core and automations: what the editor reads | done (ebaf7ef) |
| 19d2b | Automations UI: steps and scenes | done (6e50efc) |
| 19d2c | Automations UI: triggers and conditions | done (a713bd2) |
| 20 | Agent | split → 20a, 20b, 20c, 20d |
| 20a | Agent: the model and the store | done (8bbbb44) |
| 20b | Agent: the loop and its tools | done (3746ce8) |
| 20c | Agent: the `agent` channel and its operations | done (badec45) |
| 20d | Web: the chat on the `agent` channel | done (ccfe5e3) |
| 21 | Push | split → 21a, 21b |
| 21a | Core and kernel: plugin routes | done (ddb13c7) |
| 21b | Push | done (7bbda5c) |
| 22 | Deploy and cutover | split → 22a, 22b |
| 22a | Deploy: the service, backups and the launcher | done (b862f93) |
| 23 | Tapo per device | split → 23a, 23d, 23b, 23c, 23e |
| 23a | Tapo: one device per connection | done (737766e) |
| 23d | Web: home rows by plugin | done (f0dc4c5) |
| 23b | Core and kernel: entity ranges | done (5bc493e) |
| 23c | Tapo: the card from the device | done (fef0bf5) |
| 23e | Tapo: one connection per account | done (814d3c7) |
| 23f | PipeWire: add a Bluetooth device | done (0148dfd) |
| 22b | Cutover: run the checklist | done (46f69e5) |
| 24a | UI: toolchain and tokens | done (d4ae093) |
| 24b | UI: SDK components and icons | done (d4ae093) |
| 24c | UI: the plugin UI module | done (d4ae093) |
| 25a | Shell: frame, navigation and screenshots | done (d4ae093) |
| 25b | Shell: the dashboard | done (d4ae093) |
| 25c | Shell: mini-player and command palette | done (d4ae093) |
| 25d | Shell: the TV and the launcher icons | done (eea6be8) |
| 26 | Settings and forms | done (99be493) |
| 27a | UI: Tapo, PipeWire, weather and screen cards | done (5af9d09) |
| 27b | UI: LG TV | done (bdf404b) |
| 27c | UI: webcam | done (ac4ded5) |
| 27d | UI: Kubernetes | done (6250aa8) |
| 27e | UI: automations | done (0be20e9) |
| 28a | Core: media detail, home and player state | done (554a8ea) |
| 28b | Jellyfin: detail, home and watched state | done (878119b) |
| 28c | Spotify: detail, home, queue and library | done (d0f9025) |
| 28d | SDK: media components | done (0c24989) |
| 28e | UI: Jellyfin page and cards | done (929f811) |
| 28f | UI: Spotify page and cards | done (8e9f3e2) |
| 29 | Chat on AI Elements | done (d9a36cd) |
| 30 | UI: finish | split → 30a, 30b |
| 30a | Media: sort and filter a library | done (6088705) |
| 30b | UI: finish | done (cc08f90) |
| 31 | Automations: thresholds and paths | done (53e5c1b) |
| 32 | Weather: alert fields | done (3659042) |
| 33 | Agent: the `state` tool and the prompt order | done (14bc7bc) |
| 34 | Agent: the snapshot without `describe()` | done (afd0c42) |
| 35a | UI: Phosphor icons | done (83be20c) |
| 35b | UI: build-time flavours | done (c05bdeb) |
| 35c | UI: entity tone | done (f959dff) |
| 35d | UI: one look | done (5f10de4) |
| 35e | Shell: the installable app and the system bars | done (16e0fbb) |
| 35f | UI: the light scheme | done (6239863) |
| 36a | Core and SDK: topics on plugin channels | done (2e43052) |
| 36b | Spotify: a Soloist player's spectrum | done (2dd9cef) |
| 37a | TV: the playback app | done (00d0e8c) |
| 37b | Web: no TV surface | done (78ebb7e) |
| 37c | Screen: a camera on the TV | done (3a98ef7) |
| 37d | UI: Tailwind 4 | split → 37d1, 37d2, 37d3, 37d4 |
| 37d1 | UI: Tailwind 4 toolchain and tokens | done (9e9684b) |
| 37d2 | UI: the Tailwind 4 registry | done (02b0d7f) |
| 37d3 | UI: no Chromium 87 layout | done (789f17d) |
| 37d4 | UI: AI Elements from the registry | done (7249875) |
| 38 | UI: plugins style their own components | done (7713816) |
| 39 | News | split → 39a, 39b |
| 39a | News: groups of feeds | done (9b5152f) |
| 39b | News UI: the page and the group cards | done (b6c181f) |
| 39c | News: cleaner rows, read and new | done (7739c3e) |
| 39d | News: the desktop layout and freshness | todo |
| 39e | News: a source filter and feed discovery | todo |
| 39f | News: a headline's sheet | done (5b954d3) |
| 40a | Media: films through the hub | done (d91d3e3) |
| 40b | Screen: a web client is a player | done (6d4944e) |
| 40c | SDK: one player for every stream | done (1efc5e5) |
| 40d | Web: the player | done (6e6924a) |
| 41 | Webcam: watch through the player | done (6cc8d15) |
| 42 | Agent: every tool from the start | done (6c8fe4c) |
| 42a | Core and kernel: the form spec | split → 42a1, 42a2 |
| 42a1 | Core and kernel: the form compiler | done (8e0faf3) |
| 42a2 | Kernel: the form on the wire | done (3b4fff7) |
| 42b | Kernel: errors by field | done (ad4db30) |
| 42c | SDK: forms from the spec | split → 42c1, 42c2, 42c3 |
| 42c1 | SDK: the form spec drawn | done (99bac85) |
| 42c2 | SDK: secrets, choices and lists; the forms in use | done (6f8676e) |
| 42c3 | Kernel and SDK: errors on their fields | done (31a94c8) |
| 42d | SDK: nested data on screens | split → 42d1, 42d2, 42d3 |
| 42d1 | SDK: form screens | done (63cc034) |
| 42d2 | SDK: lists of models | done (2decb80) |
| 42d3 | SDK: maps, tuples and unions | done (411953b) |
| 42e | Kernel and SDK: suggestions on demand | done (ecc4960) |
| 42f | Plugins: settings forms | done (b3609b0) |
| 43a | SDK: plugin marks through slots | done (bb779ab) |
| 43b | Media: totals, reverse sort and search by kind | done (7e14898) |
| 43c | SDK: places, back and the media toolbar | done (c724f36) |
| 43d | SDK: search, lists and the player picker | done (9b5072e) |
| 43e | Jellyfin: the page on the new primitives | done (e449cfd) |
| 43f | Spotify: the page on the new primitives | done (93b64f4) |

Status values: `todo`, `done (<first commit>)`, `split → <new rows>`.

## Slices

### 0. Workspace
- **Build:** uv workspace with members `core`, `hub`, `plugins/*`; ruff, pyright strict and
  pytest configured once at the root; `Makefile` with `install` (sync, `git config
  core.hooksPath .githooks`), `check`, `fmt`, `test`; `.gitignore`; one smoke test per package.
- **Architecture:** §3 (repo layout).
- **v1:** `hub/pyproject.toml`, `Makefile`, `.gitignore` for settings worth keeping.
- **Done when:** `make install && make check` pass on a fresh clone.

### 1. Core: types and settings
- **Build:** the error hierarchy; `Settings` and `Secret`; `EntityType` (capabilities,
  `describe`, `capture`, type ids); `Entity`; `Ref[T]`; `Option`.
- **Architecture:** §4.1, §4.2.
- **v1:** `hub/shelter/core/errors.py`, `core/entities.py`, `core/values.py`.
- **Done when:** unit tests cover type ids, capability checks and settings with secrets.

### 2. Core: operations and contracts
Split into 2a and 2b: the whole slice was about 1300 lines.

### 2a. Core: operations, contracts, plugin
- **Build:** `@action` and `@query` metadata; reading a method signature into an args model
  and JSON Schema (entity from `Ref`, enums from `Option`); the `Contract` base; the `Plugin`
  description and the `Connection` base class (members only, no runtime).
- **Architecture:** §4.1, §4.3, §4.4, §4.6.
- **v1:** `hub/shelter/core/actions.py` (`build_spec`).
- **Done when:** pyright rejects an implementation of an inline test contract with a wrong
  signature (a typed test file), and schema tests cover entity and option parameters.

### 2b. Core: the `tv`, `media` and `audio` contracts
- **Build:** the contract interfaces `tv.Tv`, `media.Player`, `media.Source`, `audio.Output`
  with their entity types (`tv`, `media_player`, `media_source`, `audio_output`) and value
  models (`MediaItem`, `MediaPage`, `StreamRequest`, `Stream`, `Image`, …); the `OAuth`
  contract interface.
- **Architecture:** §4.4, §4.5, §4.6.
- **v1:** `hub/shelter/core/shared.py`, `core/media.py` (models and helpers only),
  `core/values.py`.
- **From slice 2a:** when a contract is defined, check that `T` is a `contract=True` type and
  that each operation's `Ref` targets `T`.
- **Done when:** each contract's operations have the ids, metadata and schemas of v1's shared
  actions, and a typed test implements each contract.

### 3. Kernel: state and operations
- **Build:** the state store (typed values, `live/offline/restored`, encode once, sync
  `on_change` listeners); the operation registry with `validate` and `run` (roles, guest
  visibility, confirmation, routing, timeout, error mapping), filled by a scope.
- **Architecture:** §5.2, §5.3.
- **v1:** `hub/shelter/core/state.py`, `core/actions.py` (`ActionRegistry.call`).
- **From slice 1:** call `capture` through the base type with a cast (`Ref[Never]` there).
- **Done when:** tests with an inline plugin cover every refusal path and a routed call.

### 4. Kernel: config and database
- **Build:** `config.toml` loading (0600 check); async SQLAlchemy + Alembic baseline for
  connections, connection kv, last states, clients; the state persister.
- **Architecture:** §7, §5.3 (persistence).
- **v1:** `hub/shelter/config.py`, `db/`, `persist.py`.
- **From slice 3:** `State.restore` notifies listeners (clients need it); the persister
  does not mark a `restored` change dirty.
- **Done when:** migrations run from empty; persister tests cover flush, restore and shutdown.

### 5. Kernel: connections
Split into 5a and 5b: the whole slice was about 1400 lines.

### 5a. Kernel: scope and supervisor
- **Build:** `Scope` (entities on the state store, `every`, `spawn`, `store` on the
  `connection_kv` table, `save_settings` through a callback, `publish` and `close`); the
  supervisor (start under the plugin's timeout, crash, backoff, stop); health in one place.
- **Architecture:** §4.1, §5.1.
- **v1:** `hub/shelter/core/host.py`, `core/plugin.py` (`PluginContext`), `core/processes.py`
  (`Backoff`).
- **From slice 2a:** `Connection.settings` is fixed at construction; a settings change
  without restart must reach it (e.g. through the scope).
- **From slice 3:** the scope implements `RunningConnection` and calls `Operations.attach` /
  `detach` on publish and close; an entity's `guests` is its effective visibility (the
  owner's override applied).
- **From slice 4:** access for the `connection_kv` table (the `store`).
- **Done when:** tests cover start, start timeout, crash and retry with backoff, a crash
  leaving other connections running, `save_settings` reaching `self.settings`, failing
  `every` jobs in health, and stop.

### 5b. Kernel: connection rows and discovery
- **Build:** plugin discovery by entry point; access for the `connections` table;
  `Connections` (rows, add, enable, change, remove, id rules) driving the supervisor;
  `single` plugins.
- **Architecture:** §4.1, §4.7 (`single`), §5.1.
- **v1:** `hub/shelter/connections.py`, `core/loader.py`.
- **From slice 1:** settings changes from a form keep a secret the client left out.
- **From slice 3:** `Operations.add_plugin` for every discovered plugin. An entity id that
  names no connection row (or has no dot) should be `InvalidArguments`, not
  `ConnectionUnavailable`, once the registry knows every row. Refuse a discovered plugin
  whose own operation id equals a contract operation id (`Operations.add_plugin` keeps the
  first spec for an id).
- **From slice 4:** removing a connection deletes its `connection_kv` and `last_states` rows;
  build the `Persister`'s type map (type id → class) from the discovered plugins before
  `restore()`; a single plugin's settings come from `Config.plugins[<plugin id>]`, validated
  by its model.
- **Done when:** tests cover discovery, add, settings change without a hub restart, enable and
  disable, removal with its rows, and a single plugin started from `config.toml`.

### 6. Kernel: app, auth and CLI
Split into 6a and 6b: the whole slice was about 1300 lines.

### 6a. Kernel: clients and pairing
- **Build:** access for the `clients` table; clients and tokens (stored hashed, revocation);
  pairing requests (6-digit code, secret, expiry, approve, deny, check); the HTTP side of
  auth (token from cookie or bearer, origin checks, `SameSite=Strict` cookie);
  `POST /api/pair` and `/api/pair/check` on a FastAPI router.
- **Architecture:** §5.5, §5.4 (HTTP table).
- **v1:** `hub/shelter/auth/`, `api/auth.py`, `api/routes.py` (pairing routes only).
- **From slice 4:** access for the `clients` table (its baseline is in place).
- **Done when:** a test pairs a client end to end over HTTP (start, approve, check, then the
  token authenticates), and tests cover expiry, denial, a cross-origin refusal and revocation.

### 6b. Kernel: app assembly, admin socket and CLI
- **Build:** the hub's assembly and the FastAPI app with its lifespan; the admin Unix socket
  (pending pairings, approve, deny, clients list and revoke); CLI `serve`,
  `clients pending|approve|deny|list|revoke`.
- **Architecture:** §5.5, §5.4 (HTTP table).
- **v1:** `hub/shelter/api/app.py`, `api/admin.py`, `cli.py`, `runtime.py` (assembly only).
- **From slice 4:** the lifespan runs `Persister.restore()` before connections start and
  `Persister.run()` in its TaskGroup.
- **From slice 5b:** assemble `discovery.installed()`; the `Persister`'s types from
  `discovery.entity_types`; the supervisor's `save_settings` is `ConnectionRows.save_settings`;
  `Connections(config=Config.plugins)`; `Connections.load()` before `Supervisor.run()`.
- **From slice 6a:** one app-level exception handler for `ShelterError` built on
  `http.errors.http_error`, in place of the try/except in each pairing route.
- **Done when:** `shelter serve` starts on an empty config, and a test approves a pairing and
  revokes a client through the CLI over the admin socket.

### 7. Kernel: clients and wire protocol
Split into 7a, 7b and 7c: the whole slice was about 1800 lines, and channels with
admin operations about 1200.

### 7a. Kernel: WebSocket session and sync
- **Build:** the wire models (`hello`, `sync`, `connection`, `state`, `result`, `call`) in a
  shared wire module; the WebSocket session at `/api/ws` (token, origin check, close codes
  4401/4403); the coalescing outbox; the per-role visibility cache; `sync` on connect and a
  `connection` slice when a scope publishes or closes; `call` → `Operations.run` with errors
  as wire codes.
- **Architecture:** §5.3, §5.4, D10, D12.
- **v1:** `hub/shelter/api/ws.py`, `api/schema.py`, `api/serialize.py`.
- **From slice 6a:** WebSocket origin check with `http.auth.origin_allowed`; revoking a
  client closes its sockets (4401).
- **From slice 6b:** the client wire model (`ClientOut`) lives in `http/pairing.py` and the
  admin socket imports it from there; move it to the shared wire module. Revoking over the
  admin socket must close the client's sockets too.
- **Pages and plugin UIs:** core has neither yet; `sync` carries what exists, and the slices
  that add them fill their fields.
- **Done when:** protocol tests over a real socket cover sync, a coalesced burst, a slice
  replacement, guest filtering, a call result and revocation closing the socket.

### 7b. Kernel: channels
- **Build:** the `channel` message both ways; the channel API (`opened`, `message`, `closed`;
  `client.send`, `client.request` with ids, timeouts and close failures; `clients.broadcast`
  by role); the `pairing` channel.
- **Architecture:** §5.4, §5.5, D12.
- **v1:** `hub/shelter/api/ws.py`; `screen/__init__.py` (`_command`, `_on_done`: a request
  with an id, answered or failed).
- **From slice 6a:** announce `Pairing.create` to owners on the `pairing` channel.
- **From slice 7a:** client messages parse as `CallMsg` only (`sessions._Session._read`);
  make it a union with `channel`. No test yet covers the 1013 close of a slow client, the
  `Clients.paired` re-check in `Sessions.serve`, or a revoke over the admin socket closing a
  socket.
- **Done when:** protocol tests over a real socket cover channel request/response (reply,
  timeout, socket closed), a pairing notice reaching owners only, and the three 7a gaps.

### 7c. Kernel: admin operations
- **Build:** owner-only kernel operations with `agent=False` for connections, clients and
  pairing, in the one operation registry; the admin view of a connection; guest overrides.
- **Architecture:** §5.1, §5.2, §5.4, D10, D12.
- **v1:** `hub/shelter/api/routes.py` (admin routes, as the operations to keep).
- **From slice 5b:** the admin view of a connection adds its public settings
  (`Settings.public()`, or the stored values when they no longer validate) and its health;
  an admin operation sets an entity's guest override (`ConnectionRows` has no setter yet; a
  single plugin has no row to hold one). Decide whether an operation without an entity always
  takes `connection` (then the schema no longer depends on how many connections run).
- **From slice 6a:** owner operations for pending pairings, approve and deny (`Pairing`) and
  clients list and revoke (`Clients`). The pairing cap answers 403 (`PermissionDenied`); v1
  gave 429.
- **From slice 7b:** an approve or deny operation goes through `Pairing`, so owners on the
  `pairing` channel see it. An expired request is not announced; clients drop it by its
  `expires_at`.
- **From slice 7a:** a guest override change must reach `Connections`' listeners, so clients
  get the new slice and visibility. `supervisor.py` is past 300 lines; split it (health, or
  the listeners and entity view) before it grows.
- **Done when:** protocol tests over a real socket cover each admin operation, a guest
  refused one, and a guest override reaching a guest's view.

### 8. Web shell on v2
- **Build:** import v1's `web/` (shell and `web/sdk`) as is in one commit; then move its store
  and connection to the v2 protocol and generate its types from v2's models.
- **Architecture:** §5.4, §10.
- **v1:** `web/`, `web/scripts/typegen.mjs`, `hub/shelter/api/typegen.py`.
- **From slice 7b:** every client message carries its `type`; a `call` without one is
  refused with `invalid_arguments`.
- **Done when:** the shell pairs with a v2 hub and shows an empty home; web tests pass.

### 9. Weather (tracer bullet)
Split into 9a, 9b and 9c: the whole slice was about 1800 lines, and it changed the kernel's
wire protocol and the shell besides building the plugin.

### 9a. Kernel: plugin UIs
- **Build:** read each plugin's built UI (`ui/dist/manifest.json`) at discovery; `ui` in
  `sync` and `connection`; a broken bundle's problem in the connection's health;
  `/sdk/v1/*` and `/plugins/<plugin>/ui/*`; each plugin's entity types through
  `shelter typegen` into its UI's `src/types.gen.ts`; the shell's store fills `uis` from
  `sync` and `connection`.
- **Architecture:** §4.1, §4.2, §5.1 (health), §5.4.
- **v1:** `hub/shelter/core/ui.py`, `api/app.py` (`_mount_plugin_uis`, `sdk_shim`),
  `api/typegen.py` (`plugin_schemas`).
- **Done when:** tests show a plugin's UI entry in `sync` and `connection`, its files and the
  SDK modules served, a broken bundle in health, and the shell's store holding the entry.

### 9b. Web: connections screen on v2
- **Build:** move the Connections screen (`web/src/mobile/Connections.tsx`) from v1's REST to
  `connections.plugins|list|add|change|set_enabled|remove`, without the OAuth button
  (slice 14); drop the types it no longer needs from `web/sdk/src/v1.ts`.
- **Architecture:** §5.4, §10.
- **v1:** `web/src/mobile/Connections.tsx` (already imported).
- **Done when:** web tests add, edit, disable and remove a connection through operations.
- **From slice 9a:** a broken plugin UI shows in the connection's health problem; the
  screen should show it as it shows other problems.

### 9c. Weather
- **Build:** `plugins/weather` as the first plugin project, with its UI; tests with
  `httpx.MockTransport`.
- **Architecture:** §4.1, §4.2.
- **v1:** `hub/shelter/plugins/weather/`.
- **From slice 9a:** the hub finds the UI at `plugins/weather/ui/` (the `ui/` folder up to the
  project's `pyproject.toml`) and reads `ui/dist/manifest.json` once at start, so rebuild
  before starting the hub; `make typegen` writes `ui/src/types.gen.ts` from the plugin's
  own types (serialization mode, PascalCase title `WeatherTypes`).
- **Done when:** the forecast shows on the phone and on the TV idle screen from a v2 hub.

### 10. Tapo
- **Build:** `plugins/tapo` with its UI; actions with guests; entity options; a fake kasa
  client in its tests.
- **v1:** `hub/shelter/plugins/tapo/` (`device.py` ports as is).
- **Done when:** both lights work from the phone, also as a guest.
- **From slice 9c:** plugin tests run the connection in a real `Hub(transport=…)`, as in
  `plugins/weather/tests`. `every()` runs its job at once; weather skips that first run after
  fetching in `start`. If tapo needs the same, add a "first run after the interval" option to
  `every` in core instead of a second flag.

### 11. LG TV and the `tv` contract
- **Build:** `plugins/lgtv` implementing `tv.Tv`, with its UI; Developer Mode renewal.
- **v1:** `hub/shelter/plugins/lgtv/` (`driver.py` ports as is).
- **From slice 8:** the shell's TV types (`TvValue`) are not in `web/sdk/src/v1.ts`; generate
  the `tv` contract's values through `shelter typegen`.
- **Done when:** power, inputs, apps and the remote work from the phone.

### 12. Media contracts and Jellyfin
Split into 12a and 12b: the whole slice was about 1600 lines, and it changed the kernel's
HTTP side and the SDK besides building the plugin.

### 12a. Kernel: media images and types
- **Build:** the media image route and its cache; the media contract's values through
  `shelter typegen`; the SDK media code on the generated types and the v2 image route.
- **Architecture:** §4.4, §5.4 (HTTP table).
- **v1:** `hub/shelter/core/media.py` (`IMAGE_TYPES`, `image_width`, `_ImageCache`,
  `MediaService.image`), `api/routes.py` (`media_image`), `web/sdk/src/media/`.
- **From slice 2b:** the contract types and `media.Source.image` are in core.
- **From slice 8:** the SDK media code reads `MediaItem`, `MediaPage`, `MediaPlayerValue`,
  `MediaTrack` and `MediaInfoOut` from `web/sdk/src/v1.ts` and calls `/api/media/images/…`
  and `/api/media`; generate the contract types and move the calls.
- **From slice 11:** contract types' values reach the web through `_MODELS` in
  `shelter/typegen.py` (`Television` is there); add the media ones the same way.
- **Done when:** tests show a source's artwork served and cached, a type that is not an image
  refused, a source hidden from guests not served to them, and the SDK media code typed from
  `api.gen.ts`.

### 12b. Jellyfin
- **Build:** `plugins/jellyfin` implementing `media.Source` (browse, search, stream, image,
  progress), with its UI on the SDK's `MediaBrowser`; tests with `httpx.MockTransport`.
- **Architecture:** §4.4.
- **v1:** `hub/shelter/plugins/jellyfin/` (`server.py` ports as is).
- **Done when:** the library browses with artwork on the phone.
- **From slice 12a:** the image route calls `media.Source.image` and caches by
  `(source, ref, width)`, so a ref must name one version of an image (v1's `id/kind/tag`).
  Pages come with slice 17: until then the UI draws the library (`MediaBrowser`) in the
  `media_source` entity's `card` slot, inside an SDK `Panel`. Progress has no player yet
  (slice 13): test `progress()` directly.

### 13. Screen
Split into 13a, 13b and 13c: the whole slice was well over 1500 lines, and it changed
`shelter-core`'s `Scope` and the kernel's channels besides building the plugin and the TV app.

### 13a. Core and kernel: the advanced tier
- **Build:** in `shelter-core`, the `Hub` member (`state`, `entities`, `on_change`, `run`, and
  the media sources' hub-only `stream` and `progress`) and the `Clients` member (`register`,
  `broadcast`) with the channel handler and client protocols; `hub` and `clients` on `Scope`
  and `Connection`; the kernel's side of each. A closing scope unregisters its channels and
  its change listeners. A channel client knows its socket's address.
- **Architecture:** §4.7, §5.3, §5.4 (channels).
- **From slice 7b:** `ChannelHandler` and `ChannelClient` live in the hub
  (`shelter.channels`); move the handler protocol and a client protocol to `shelter-core` and
  add `clients` (`register`, `broadcast`) to the `Scope` protocol and `Connection`. A scope
  that closes must unregister its channels (`Channels` has no `unregister` yet).
- **From slice 12a:** reach a source's hub-only `stream` and `progress` as
  `MediaImages.image` reaches `image`: `Operations.target(entity_id)` gives the entity and
  its running connection, `bounded(what, seconds, call)` maps its errors.
- **Done when:** tests with an inline plugin show it read and follow another connection's
  entity, run an operation as the hub, get a stream and report progress through a running
  source, and talk with a client on its channel (with the client's address); and that a
  closed scope's channel and listeners are gone.

### 13b. Screen
- **Build:** the `screen` plugin (single) on the `screen` channel; TV address matching; play,
  control, seek, volume, track changes with reload; `progress()` to the source; settings from
  `config.toml [screen]`.
- **Architecture:** §6.3, §5.4 (channels).
- **v1:** `hub/shelter/screen/__init__.py`.
- **From slice 12b:** call `progress()` on each position report and with `stopped` at the
  end, passing back the `Stream.session` the source gave; Jellyfin throttles the reports.
- **From slice 2b:** port v1's `PlayerProfile` constants (`BROWSER`, `WEBOS_22`) from
  `core/media.py`; `PlayerProfile` itself is in core.
- **From slice 4:** the plugin's settings model for `config.toml [screen]` (v1's
  `ScreenSettings`); the kernel passes the raw table from `Config.plugins`.
- **From slice 13a:** `self.hub.on_entities` tells of TVs that come and go (a removed
  entity has no state change); `self.hub.stream` and `progress` reach the item's source.
  The screen uses `self.hub` and `self.clients` only, never `shelter.*`.
- **Done when:** tests with a TV plugin, a source and a channel client as doubles show a play
  turn the TV on, open the app, load the stream on the client, follow its reports into the
  player's state and pass progress to the source.

### 13c. Web: the TV player on the screen channel
- **Build:** the TV app's player on the `screen` channel; the screen's UI.
- **Architecture:** §6.3, §5.4 (channels).
- **v1:** `web/src/tv/Player.tsx`, `web/src/core/screen.ts`.
- **From slice 8:** `web/src/core/hub.ts` no longer passes hub messages to `ScreenClient`;
  move `screen.ts` (`screen_hello`, `screen_state`, `screen_done`, `screen_command`) to the
  `screen` channel and drop its types from `web/sdk/src/v1.ts`.
- **From slice 12a:** `Stream` and `MediaTrack` are generated in `api.gen.ts`;
  `ScreenCommandMsg` in `v1.ts` imports `Stream`.
- **From slice 13b:** the channel's messages are in §6.3 (`hello {profile}`, `{player}`,
  requests answered with `{error}`, reports). A `play` request is answered once the video
  plays or fails; answer within the screen's `play_timeout` (45 s).
- **Done when:** a movie picked on the phone plays on the TV and its progress reaches
  Jellyfin.

### 14. Processes and OAuth
Split into 14a and 14b: the whole slice was about 1500 lines, and it changed `shelter-core`'s
`Scope`, the kernel and the shell.

### 14a. Processes
- **Build:** in `shelter-core`, `self.processes` (`ensure`, `stop`, `state`) with
  `ProcessState`; in the kernel, the systemd user unit runner with spec-hash adoption and
  fatal exit codes, behind a command-runner seam; a connection's processes in its health;
  the sweep of units whose connection is gone or off; a fake user manager at the command
  seam as the test double.
- **Architecture:** §5.6, §4.1, D16.
- **v1:** `hub/shelter/core/processes.py`.
- **From slice 2a:** add `processes` to the `Scope` protocol and `Connection`.
- **Done when:** tests cover adopt, restart on a changed spec, fatal exit in health and the
  sweep.

### 14b. OAuth
- **Build:** OAuth start as an owner operation and the per-plugin callback
  `/api/oauth/<plugin>/callback`; the single-use `state` naming the connection; `Pkce` in
  `shelter-core`; the Connections screen's Connect button.
- **Architecture:** §4.6, §5.4.
- **v1:** `hub/shelter/core/oauth.py`, `api/routes.py` (OAuth routes).
- **From slice 2b:** the hub makes the `state` passed to `OAuth.oauth_start`; port `Pkce` for
  plugins to use.
- **From slice 8:** put back the Connections screen's Connect button (v1's
  `/api/connections/<id>/oauth/start` and the `account` field).
- **From slice 9b:** the screen runs on `connections.*` operations; the OAuth button's
  messages (`settings.connect`, `reconnect`, `connected`, `notConnected`) are still in the
  catalogs, unused until then.
- **Done when:** an OAuth round trip passes against a mock provider, and a web test starts it
  from the Connections screen.

### 15. Spotify
Split into 15a, 15b and 15c: v1's plugin is about 1600 lines before tests (`plugin.py`,
`soloist.py`, `webapi.py`), with two kinds of player and the library.

### 15a. Spotify: account and library
- **Build:** `plugins/spotify` with `media.Source` and `OAuth`: its settings, the Web API
  client (tokens with PKCE, a rotated refresh token kept with `save_settings`, rate limits),
  the `library` entity, browse (the folders, playlists, albums, artists), search, artwork
  through `image`; health while no account is connected; its UI draws the library card with
  the SDK's `MediaBrowser`, as jellyfin's does.
- **Architecture:** §4.4, §4.6.
- **v1:** `hub/shelter/plugins/spotify/` (`webapi.py` ports as is; the library half of
  `plugin.py`).
- **Done when:** an OAuth round trip, browse and search pass against a Web API double, and a
  web test draws the library.

### 15b. Spotify: Soloist players
- **Build:** `media.Player` for Soloist players: each one a process (`self.processes`), the
  Soloist WebSocket client, the player's state from its events; `media.play`, `control`,
  `seek`, `volume` and the plugin's `shuffle`, `repeat`, `add_to_queue`, `activate`; the
  player card in its UI.
- **Architecture:** §4.4, §5.6.
- **v1:** `hub/shelter/plugins/spotify/` (`soloist.py` ports as is; the Soloist half of
  `plugin.py`).
- **From slice 14a:** process health is read when a client syncs or a connection slice is
  built; a unit that fails later sends no `connection` message. If the player card must show
  it at once, have the kernel poll its connections' process states and announce a change.
- **From slice 15a:** `WebApi.send` (player commands) has no caller or test yet. The Web
  API maps every 404 to `NotFound`; v1 told "Spotify does not see the device" apart (its
  `NoDevice`), so map that case here. Bring back the guidance on playing (v1's
  `agent_guidance`) with the players, and settings for the players (`players`,
  `soloist_api_key`, `soloist_binary`) as fields with defaults.
- **Done when:** music plays on the PC from the phone and the agent-free controls work.

### 15c. Spotify: other Connect devices
- **Build:** other Spotify Connect devices (a phone) as players through the Web API: the
  device list and playback polled, discovered players kept in `self.store`, the same
  `media.*` controls.
- **v1:** `hub/shelter/plugins/spotify/plugin.py` (`_WebDriver`, `_refresh`).
- **From slice 15b:** a device named like one of the connection's Soloist players is not a
  web player. "Previous" well into a track restarts it in `SoloistDriver`, and mute is the
  volume set to 0 there; give both kinds of player one driver interface. `Spotify._player`
  knows only Soloists.
- **Done when:** a phone running Spotify shows as a player, and its controls pass against a
  Web API double.

### 16. PipeWire
- **Build:** `plugins/pipewire` implementing `audio.Output`, with its UI.
- **v1:** `hub/shelter/plugins/pipewire/` (`system.py` ports as is).
- **From slice 8:** `AudioOutputValue` in `web/sdk/src/v1.ts`; generate it from the `audio`
  contract.
- **Done when:** switching between the speakers and the headset works from the phone.

### 17. Kubernetes
Split into 17a, 17b, 17c and 17d: pages exist in neither core, the kernel nor the wire yet,
the shell still fetches data sources over v1's REST, and v1's plugin with its UI is about
1600 lines before tests.

### 17a. Core and kernel: pages and query data
- **Build:** `Page` in `shelter-core` and a connection's `pages()`, checked by the kernel;
  `SeriesData` and `TableData` as query results; `pages` in `sync` and `connection`, per
  role; both models in `api.gen.ts`.
- **Architecture:** §4.3 (`@query`), §4.5, §5.4.
- **v1:** `hub/shelter/core/pages.py` (`Page`, `SeriesData`, `TableData`).
- **Done when:** kernel tests show a plugin's pages in `sync` and `connection` for an owner,
  a guest page with only its guest-visible entities for a guest, an owner page hidden from
  guests, and a page that names a missing or owner-only query failing its connection's start.

### 17b. Web: pages and queries on v2
- **Build:** the shell's store fills `pages` from `sync` and `connection`; the SDK's
  `useDataSource` becomes a `call` of the page's `@query`; `Page` and `DataOut` leave
  `web/sdk/src/v1.ts`.
- **Architecture:** §4.5, §5.4.
- **From slice 8:** `pages` in `sync` (the store keeps an empty list) and data sources: the
  SDK's `useDataSource` fetches v1's `/api/data/<id>`; move it to a `call` of the `@query`.
  `Page` and `DataOut` leave `web/sdk/src/v1.ts`.
- **From slice 17a:** the wire's `PageOut` is not v1's `Page`: it has `connection` and
  `queries` (operation ids) and no `roles` or `sources`; a guest gets only guest pages. A
  query of a connection's plugin takes `connection` while the plugin has several running
  (§4.3). `SeriesData` and `TableData` are in `api.gen.ts`.
- **Done when:** web tests draw a page from `sync`, drop it on a `connection` without it,
  and fetch a query's data through a `call`.

### 17c. Kubernetes
- **Build:** `plugins/k8s`: the cluster client, the sensors, the alerts entity (with a
  `latest` field for automations), the queries and the Cluster page; tests with
  `httpx.MockTransport`.
- **Architecture:** §4.3 (`@query`), §4.5.
- **v1:** `hub/shelter/plugins/k8s/` (`cluster.py` ports as is; `plugin.py`, `types.py`).
- **Done when:** polling, alerts and the queries pass against a Kubernetes API double, and
  the Cluster page reaches a guest in `sync`.

### 17d. Kubernetes UI
- **Build:** the k8s plugin's UI: the Cluster page, the stat tiles, the alerts card, the
  time series and the table, on the 17b SDK.
- **v1:** `hub/shelter/plugins/k8s/ui/`.
- **From slice 17c:** the entities are `k8s.sensor` (`value`, `unit`; local ids `cpu`,
  `memory`, `pods`, `pods_unhealthy`, `nodes`) and `k8s.alerts` (`alerts`, `latest`), all
  guest-visible. The queries are `k8s.cpu_by_namespace` and `k8s.memory_by_namespace`
  (`range`: `1h`, `6h`, `24h`, `7d`) and `k8s.unhealthy_pods`; `k8s.refresh` polls now.
  The UI's `types.gen.ts` is not generated yet.
- **Done when:** the Cluster page shows on the TV as a guest.

### 18. Streams and webcam
Split into 18a, 18b and 18c: the stream registry, `Source` and the video routes exist in
neither core, the kernel nor the wire yet, and v1's streams with go2rtc and the webcam are
about 1300 lines before tests.

### 18a. Core and kernel: the stream registry and video routes
- **Build:** `Source` and the `video` entity type in `shelter-core`; `streams` in the `Scope`
  protocol and `Connection` (`publish`, `report`); the `Engine` protocol and the way the
  streams plugin attaches one; the kernel's stream registry (published sources, each
  `video` entity's state, debounced engine syncs, status polling while something streams,
  the access check); the routes under `/api/video/<entity>/` (`webrtc`, `mse`, `mjpeg`,
  `snapshot.jpg`); `VideoValue` in `api.gen.ts`. Tests use an engine double.
- **Architecture:** §4.1, §4.7, §5.4, §5.7.
- **v1:** `hub/shelter/core/streams.py`, `api/streams.py`.
- **From slice 2a:** add `streams` to the `Scope` protocol and `Connection`.
- **Done when:** kernel tests show a published source as a `video` entity, its state
  following an engine double, a guest refused a stream it may not see, and each video route
  relaying to the engine.

### 18b. Streams: the go2rtc engine
- **Build:** the `streams` plugin (single) with the go2rtc engine: its config file, the
  process through `self.processes`, the status, WebRTC, MSE, MJPEG and snapshots over
  go2rtc's API, the encoder choice, the WebRTC candidates; its settings model for
  `config.toml [streams]`; go2rtc's API credentials kept in the DB.
- **Architecture:** §5.6, §5.7, §6.2.
- **v1:** `hub/shelter/streams/` (`engine.py` ports as is).
- **From slice 4:** the plugin's settings model for `config.toml [streams]` (v1's
  `StreamsSettings`); the kernel passes the raw table from `Config.plugins`.
- **Done when:** the engine passes against a go2rtc double (`httpx.MockTransport`) and the
  fake user manager, and its credentials survive a hub restart.

### 18c. Webcam
- **Build:** `plugins/webcam` with `self.streams.publish` and its UI; the SDK's stream URLs
  move to `/api/video/<entity>/…`.
- **v1:** `hub/shelter/plugins/webcam/` (`devices.py` ports as is).
- **From slice 8:** `VideoValue` and `Stream` in `web/sdk/src/v1.ts`; the SDK's stream URLs
  are v1's `/api/streams/<entity>/…`, §5.4 names `/api/video/<entity>/…`.
- **From slice 18a:** the generated type is `Video` in `api.gen.ts` (as `Television`), not
  v1's `VideoValue`. The routes are under `/api/video/<entity>/`; `webrtc` takes and gives
  `{sdp}`. A plugin can still add a `Video` entity or set its value through
  `self.entities`; only `self.streams` should.
- **From slice 18b:** a manual check against a real go2rtc is still owed (the engine is
  tested against doubles only). go2rtc's default ports (1984, 8554, 8555) are v1's; v1 and
  v2 cannot both run go2rtc on one machine until cutover.
- **Done when:** the webcam plays on the phone (WebRTC) and the TV.
- **Manual check owed:** the slice is tested against doubles only (the machine's `/dev`,
  `/sys`, `/proc` and `ffmpeg`, the engine). Playing on the phone and the TV needs v2's
  go2rtc, which cannot run beside v1's; it moves to slice 22.

### 19. Automations
Split into 19a, 19b, 19c and 19d: the catalog and the `automation` type exist in neither core
nor the kernel yet, a shipped plugin cannot reach the hub's database, and v1's automations
are about 1200 lines of Python and 1400 of UI before tests.

### 19a. Core and kernel: the catalog and the `automation` type
- **Build:** `self.hub.catalog` in core's `Hub` protocol and the kernel's `HubAccess`
  (`shelter.advanced`): `spec(op)` (an operation's metadata) and `validate(op, args)`, which
  parses the arguments and resolves the entity, and accepts an entity whose connection
  exists but is not running (§5.2); the `automation` contract type in
  `shelter_core.automation` and its value in `api.gen.ts`.
- **Architecture:** §4.4, §4.7, §5.2, §6.1.
- **v1:** `hub/shelter/automations/service.py` (`check_steps`), `core/values.py`
  (`AutomationValue`, `SceneValue`).
- **From slice 13a:** `self.hub` has no `catalog` yet; add it to core's `Hub` protocol and
  the kernel's `HubAccess` (`shelter.advanced`).
- **From slice 3:** `Operations.validate` resolves an entity through its running connection,
  so a step on an entity of a stopped connection fails with `ConnectionUnavailable`; saving
  must still work then (§5.2).
- **Done when:** kernel tests show `catalog.validate` refusing an unknown operation, bad
  arguments, an unknown entity and a wrong entity type, and accepting a step on an entity
  of a stopped connection; `typegen` exports the `automation` value.

### 19b. Automations: model, store and operations
- **Build:** the `automation` plugin (single) in `hub/src/shelter/automation/`: the one
  model (triggers, conditions, steps; no trigger is a scene, D14, D18); its tables and
  migration, and the way a plugin shipped with the hub reaches the hub's database (§4.7);
  `automation.save`, `delete`, `enable` and `run` with steps checked by `catalog.validate`
  and run through `hub.run`; an `automation` entity per automation; runs kept `keep_days`;
  its settings model for `config.toml [automation]`.
- **Architecture:** §4.7, §6.1, §7, D14, D18.
- **v1:** `hub/shelter/automations/` (`model.py`, `store.py`, `plugins.py`, the saving and
  step runner of `service.py`).
- **From slice 4:** the plugin's settings model for `config.toml [automation]` (location,
  `keep_days`; v1's `AutomationSettings`); the kernel passes the raw table from
  `Config.plugins`.
- **From slice 19a:** `catalog.validate` checks that a `connection` argument names a
  connection that exists, not that its plugin serves the operation: `notes.ping
  {connection: "library"}` would save and then fail on every run. Keep each known
  connection's plugin in `Operations` and refuse it if the step needs that.
- **Done when:** hub tests save, run, enable and delete an automation and a scene through
  the operations, a step on a stopped connection's entity saves, and runs older than
  `keep_days` are dropped.

### 19c. Automations: triggers and conditions
- **Build:** the minute ticker (time and sun triggers against local wall time, no replay
  of missed minutes, a repeated wall time fires once); state triggers indexed by entity;
  conditions; trigger references (`{entity}`, `{old.<path>}`, `{new.<path>}`, D15);
  `next_run` in the entity's value.
- **Architecture:** §6.1, D15, D18.
- **v1:** `hub/shelter/automations/service.py` (the engine), `sun.py` (ports as is).
- **From slice 19b:** saving checks steps and the sun's location only; check the entities
  of state triggers and conditions too (one of a stopped connection still saves). A fired
  run goes in a task of the connection's (`self.spawn`), not the caller's, so `stop()`
  ends it; `Automations._run(local, cause)` records the cause. `next_run` is still `None`.
- **Done when:** the morning automation and the k8s alert toast run (against doubles);
  DST tests pass.

### 19d. Automations UI
Split into 19d1 and 19d2: v1's UI is about 1700 lines with its styles, texts and tests, and
the editor needs what the wire does not offer yet (each automation's definition, the
operations a step may use with their argument schemas, a way for a UI to send `confirmed`).

### 19d1. Automations UI: the page and scene cards
- **Build:** the plugin's UI (`hub/src/shelter/automation/ui/`) and its `pages()`: the
  owners' Automations page (scenes and automations with their summaries, run, switch on and
  off), one automation's view (run, delete, its runs), scene cards on home; `Run` in the UI's
  `types.gen.ts`; the SDK's `call` sends `confirmed` for an operation the person agreed to
  (`automation.delete`).
- **Architecture:** §4.5, §5.4, §6.1, D14.
- **v1:** `hub/shelter/automations/ui/` (`AutomationsPage.tsx`, `Runs.tsx`,
  `SceneCard.tsx`, `automations.ts`, `i18n.ts`, `automations.module.css`).
- **From slice 19b:** the plugin has no `pages()` yet; `automation.runs` returns `Run`
  records: export it in `typegen` for the runs list.
- **Done when:** web tests show an owner running and deleting an automation and a scene
  from the page, switching an automation and seeing its runs, and a guest running a scene
  from home; hub tests show the page to an owner only, with the automations that have
  triggers (scenes stay on home).

### 19d2. Automations UI: the editor
Split into 19d2a, 19d2b and 19d2c: v1's editor is about 800 lines with its texts before
tests, and the wire offers neither an automation's definition nor the operations a step may
use.

### 19d2a. Core and automations: what the editor reads
- **Build:** `catalog.operations()` and `catalog.schema(op)` in core's `Catalog` and the
  kernel's `OperationCatalog`: every operation's spec, and its argument schema with the
  entities it may target (and the `connection` argument while its plugin has more than one
  running connection) as enums; the plugin's owner-only queries `automation.definition`
  (the saved model) and `automation.operations` (the actions a step may use, with their
  schemas: shown in forms, no confirmation, no kernel operation); both records in the
  UI's `types.gen.ts`.
- **Architecture:** §4.7, §5.4, §6.1.
- **From slice 19b:** `automation.save` takes the model in `shelter/automation/model.py`:
  export it in `typegen` for the editor.
- **From slice 7c:** an operation's schema adds the implicit `connection` argument (an enum)
  while its plugin has more than one running connection; build it here in `catalog.schema`
  and reuse it for the agent's tools.
- **Done when:** kernel tests show `catalog.schema` with entity and connection enums; hub
  tests show an owner reading an automation's definition and the step operations (no
  kernel operation, none that asks first, no query), and a guest refused; `typegen`
  writes the saved model and the step operation into the UI's `types.gen.ts`.

### 19d2b. Automations UI: steps and scenes
- **Build:** the editor's frame (name, save with consent, run, delete) and its steps (pick
  an operation, fill its arguments from its schema, waits, reorder, remove); routes for a
  new scene and for editing one from its view.
- **Architecture:** §5.4, §6.1, D14.
- **v1:** `hub/shelter/automations/ui/` (`StepsEditor.tsx`, `SceneEditor.tsx`,
  `automations.ts`, `i18n.ts`).
- **From slice 19d1:** the page is `automation.automations` (routes `[]` and
  `["automation", <local id>]`). An automation's view runs, switches and deletes it; add the
  editor there and a route for a new one. `fakeHost`'s `answer` does not see `confirmed`.
- **From slice 19d2a:** the page's queries `automation.definition {automation}` (a
  `SavedAutomation`; send it back to `automation.save` without `id`, with `automation` set)
  and `automation.operations` (`StepOperation[]`: `id`, `description`, `args` as a JSON
  Schema for `setupFields`) are in the UI's `types.gen.ts`. An entity of a stopped
  connection is not in a schema's enum: keep a step's stored value selectable. An enum
  may be empty (no entity of that type runs yet).
- **Done when:** web tests show an owner making a scene and editing its steps from the
  shell.

### 19d2c. Automations UI: triggers and conditions
- **Build:** the automation editor on 19d2b's frame: several triggers (time, sun, state;
  D18), conditions, the on/off switch; the list describes each automation in the UI
  language from its definition.
- **Architecture:** §6.1, D14, D18.
- **v1:** `hub/shelter/automations/ui/` (`AutomationEditor.tsx`, `automations.ts`
  `describe*`, `i18n.ts`).
- **From slice 19d1:** the list shows the hub's English `summary` until the editor has the
  definition to describe it in the UI language. v1's sun times (`/api/automations/info`)
  and "add the devices as they are now" for scenes are not ported yet.
- **From slice 19d2b:** the editor is `AutomationView` (route `["automation", <local id>]`)
  and `NewScene` (route `["new"]`) on one `Frame`; `useDraft` (`draft.ts`) keeps triggers
  and conditions as loaded and leaves `enabled` to the hub. Save is the consent (§5.4).
  Add a route for a new automation. Open nits: the 1800 s total of waits is checked only by
  the hub; text arguments are trimmed; edits made while a save runs look saved.
- **Done when:** web tests show an owner making an automation with two triggers and a
  condition and editing it from the shell.

### 20. Agent
Split into 20a, 20b, 20c and 20d: v1's agent is about 1250 lines of Python before tests, the
wire has no `agent` channel or agent operations yet, and the shell's chat, conversations and
Settings section still speak v1's REST and `agent_*` messages.

### 20a. Agent: the model and the store
- **Build:** `hub/src/shelter/agent/`: the `LLM` seam (a `Protocol`: messages and tools in,
  text pieces then one `Turn` out) and `OpenAICompatible`, a streaming chat-completions
  client over the hub's shared `httpx` client (server-sent events; no `openai` package); the
  `agent_sessions`, `agent_runs` and `agent_facts` tables and their migration; `AgentStore`
  (the current session after `session_idle_minutes`, runs, `runs_since`, pruning after
  `keep_days`, conversations, at most 50 facts).
- **Architecture:** §5.8, §7, D8.
- **v1:** `hub/shelter/agent/llm.py`, `store.py`, `db/models.py` (`AgentSession`,
  `AgentRun`, `AgentFact`).
- **Done when:** hub tests stream text and tool calls from an endpoint double
  (`httpx.MockTransport`) and turn its refusals, timeouts and bad answers into core errors;
  store tests keep a session until it idles, save and list runs and conversations, prune
  old ones, and refuse the 51st fact; the migration matches the tables.

### 20b. Agent: the loop and its tools
- **Build:** the run loop (rounds, run timeout, daily limit, history within a character
  budget, the confirmation gate in the hub, every run saved); tools from the operation
  catalog (`agent=True`, filtered by role, schemas from `catalog.schema`), cached until the
  topology changes; the core set (contract operations, `automation.run`, `show`, memory,
  `load_tools(plugin)`) and `load_tools` adding a plugin's operations and `guidance` for the
  rest of the conversation (D19); the system prompt listing the running plugins; the home
  snapshot from `EntityType.describe()`.
- **Architecture:** §4.3, §4.4, §5.2, §5.8, D19.
- **v1:** `hub/shelter/agent/agent.py`, `tools.py`, `prompt.py`, `events.py`.
- **From slice 7c:** an operation's schema for agent tools (and clients, if one needs it)
  adds the implicit `connection` argument (an enum) while its plugin has more than one
  running connection. §4.3 stands: `connection` is required only then. Slice 19d2a built
  it: `OperationSpec.json_schema(entities, connections=)`, as `OperationCatalog.schema`
  calls it.
- **From slice 20a:** `shelter.agent` has the `LLM` seam (`complete(messages, tools,
  max_tokens=, on_text=)` returns a `Turn`), `OpenAICompatible` (not built by the hub yet:
  build it from `[llm]`, none while `model` or `api_key` is unset) and `AgentStore`. The
  client does not retry. `add_fact` counts then inserts: serialize memory writes so two
  calls cannot race to the cap; check a fact's 300 characters in the memory tool. The
  one-run-per-client rule must hold before `current_session`, or two calls make two sessions.
- **Done when:** hub tests with a scripted model (the double at the `LLM` seam) run "play a
  movie and dim the lights" through `load_tools`, `media.*` and a light operation, wait for
  the person on an operation that asks first and honour a denial, show entities a guest may
  see only, remember and forget a fact, and save the run.

### 20c. Agent: the `agent` channel and its operations
- **Build:** the `agent` channel (a request, its events as they happen, decide, cancel, one
  run per client); the kernel's owner operations with `agent=False` for agent history and
  memory (runs, conversations, delete a conversation, facts, forget a fact) and the
  assistant's availability for a client; their records in `api.gen.ts`.
- **Architecture:** §5.4, §5.8.
- **v1:** `hub/shelter/api/routes.py` (`/api/agent/*`), `api/schema.py` (`agent_*`
  messages, `Agent*Out`), `api/serialize.py`.
- **From slice 20b:** `Hub.agent` is `Agent`: `run(Ask, emit)` returns the saved
  `AgentRun` and sends `AgentEvent`s (`started`, `text`, `step`, `confirm`, `show`, `done`)
  to `emit`; `decide(client, run, call, approve)` answers a `confirm`; `unavailable(role)`
  says why a role cannot ask. Refusals raise before the run starts (§5.8). Cancelling the
  run's task saves it as `cancelled`. `Hub.agent_store` is the `AgentStore`. Not yet
  tested: the run timeout and the history budget. A second cancel during the save leaves
  the shielded save running on its own.
- **Done when:** WebSocket tests show an owner asking on the channel and getting the run's
  events, approving a step, cancelling a run, and reading and deleting a conversation and
  a fact through the operations; a guest is refused while `[agent] guests` is off.

### 20d. Web: the chat on the `agent` channel
- **Build:** the shell's agent store (`web/src/core/agent.ts`) on the `agent` channel and
  the operations; the chat, conversations and the Settings assistant section on them.
- **Architecture:** §5.4, §5.8, §10.
- **From slice 8:** the shell's agent store (`web/src/core/agent.ts`) still sends v1's
  `agent_*` messages and calls `/api/agent/*`, and gets no messages; the Settings assistant
  section and conversations too. Drop the `Agent*` types from `web/sdk/src/v1.ts`.
- **From slice 20c:** the `agent` channel and its messages are in §5.4; their types are
  `AgentMessage` and `AgentRequest` in `api.gen.ts`. `done` carries the reply as `answer`;
  a step names its `operation` (v1: `action`). The status on open replaces `GET
  /api/agent`, `{do: "new"}` replaces `POST /api/agent/session`, and the `agent.*`
  operations replace the rest of `/api/agent/*`. The request's `locale` is gone: the agent
  speaks `[hub] locale`. A `new` sent while a run is in progress is refused quietly: the
  status that follows keeps the old session, so keep "new chat" disabled while busy.
- **Done when:** web tests show a chat run with a confirmation and a conversation read
  back; "play a movie and dim the lights" works by voice from the phone.

### 21. Push
Split into 21a and 21b: `self.routes` (§4.7) exists in neither core nor the kernel, and core
has no web framework to borrow one from; v1's push is about 300 lines before tests, plus
the shell's push on new routes.

### 21a. Core and kernel: plugin routes
- **Build:** `routes` in the `Scope` protocol and `Connection`: JSON `GET` and `POST`
  handlers of a single plugin, with the caller's client and role, owner-only unless a route
  says `guests`; the kernel serves them under `/api/<plugin>/…` while the connection runs,
  through the auth and the error map of the other routes.
- **Architecture:** §4.7, §5.4.
- **v1:** `hub/shelter/api/routes.py` (`/api/push*`, for the shape push needs).
- **Done when:** kernel tests show an owner's `POST` reaching a single plugin's route with
  its body and client, a guest refused an owner-only route, a route of a stopped connection
  answering 503, an unknown one 404, and a route of a plugin that is not single refused.

### 21b. Push
- **Build:** the `notify` plugin (single): VAPID key in the DB, subscriptions, `notify.push`,
  its routes under `/api/notify/` (the key and this client's subscriptions, subscribe,
  unsubscribe, test); a revoked client's subscriptions forgotten.
- **Architecture:** §6.4.
- **v1:** `hub/shelter/push.py` (the crypto ports as is), `api/routes.py` (`/api/push*`),
  `tests/test_push.py`.
- **From slice 8:** the shell's push (`web/src/core/push.ts`, Settings) calls v1's
  `/api/push*`; move it to the plugin's routes (`/api/notify/…`) and drop `PushInfoOut` from
  `web/sdk/src/v1.ts`.
- **From slice 21a:** register routes in the connection's `__init__` with
  `self.routes.get(path, handler, guests=)` and `post(path, handler, body=Model)`; a
  handler gets a `RouteCaller` (`client` id, `name`, `role`) and returns a model or `None`
  (204). Routes are owner-only by default and answer 503 while the plugin is not running.
  The plugin finds unpaired clients in the tables, not through a revoke listener (§6.4).
- **Done when:** hub tests with a push service double encrypt to RFC 8291's example, send
  to a subscription, forget a gone one, and run an automation step `notify.push`; web tests
  subscribe through the new routes; an automation step pushes to the owner's phone.

### 22. Deploy and cutover
Split into 22a and 22b: v1 runs the home, and the switch is done by hand, with v1 stopped,
once the build is ready. 22a builds and tests everything with doubles; 22b runs the
checklist on the live machine.

### 22a. Deploy: the service, backups and the launcher
- **Build:** the hub's systemd user service with `shelter service install|uninstall` and
  `make deploy`; `shelter service tailscale`; the nightly backup (`shelter backup`, its
  timer, `[backup]` in `config.toml`); the webOS launcher in `webos/` with `make tv`;
  `docs/soloist.md`; the cutover checklist `docs/cutover.md`.
- **Architecture:** §3, §7.
- **v1:** `hub/shelter/deploy.py`, `backup.py`, `cli.py` (`backup`, `service`), `webos/`,
  `Makefile` (`deploy`, `tailscale`, `tv`), `docs/soloist.md`.
- **From slice 20c:** at shutdown, a run its socket already cancelled is cancelled again
  during its shielded save; that save can outlast `AgentChannel.run` and meet a closed
  database. Have the channel wait for such saves before a clean stop matters.
- **From slice 4:** add v1's `[backup]` section (path, keep) to `Config`.
- **From slice 14a:** v1's `stop_hub_units` for `shelter service uninstall`: with the hub
  gone nothing stops its units (`SystemdRunner.owned` with `stop_except`).
- **From slice 6b:** when a background task in the lifespan (supervisor, persister, admin
  server) fails, uvicorn logs it and keeps serving HTTP without a kernel; make the process
  exit so systemd restarts it. The hub's `httpx` client is closed only by `Hub.running()`.
- **From slice 15b:** port v1's `docs/soloist.md` (install, API key, players, the 90-day
  build expiry) to v2's settings.
- **Done when:** tests with a fake user manager install and uninstall the units (the hub's
  own processes stopped, others left), a backup archives a live database and the config and
  prunes old archives, a failed background task stops the server, a run cancelled twice is
  saved before the agent stops, and the launcher opens the first hub that answers.

### 22b. Cutover: run the checklist
- **Runs after slice 23**, so the Tapo connection is set up per account from the start.
- **Build:** nothing new: run `docs/cutover.md` on the live machine. Stop v1 and its units
  (`shelter.service`, `shelter-backup.timer`, `shelter-spotify-pc.service`,
  `shelter-streams-go2rtc.service`), deploy v2, pair the phones and the TV again, set up the
  connections, re-enable push on each phone, and run every manual check the checklist lists.
- **From slice 15b:** v1's running Soloist unit `shelter-spotify-pc.service` is not this
  hub's, so v2 refuses it: stop it at the cutover. The first player keeps Soloist's own data
  dir, so it stays paired.
- **From slice 18c:** once v1's go2rtc is stopped, check by hand that the webcam plays on
  the phone (WebRTC, then MSE and MJPEG) and the TV, and a snapshot saves; this is also
  18b's owed check against a real go2rtc.
- **Closed by the owner:** v2 has run the home since 2026-11-21 and v1 is stopped. The
  owner closed the slice without ticking the part 4 checks one by one, and removed
  `docs/cutover.md`; `git show 53c4ef6:docs/cutover.md` has its last version.
- **Done when:** v2 runs the home and v1 is stopped.

### 23. Tapo per device
Split into 23a, 23d, 23b, 23c and 23e, built in that order. 23e reverses 23a's grouping. One Tapo device is one connection, and the light's card draws
only what the device reports. The slices land before the cutover (22b), so v2's empty
database (D17) needs no migration.

### 23a. Tapo: one device per connection
- **Build:** `TapoSettings` names one device: `username`, `password`, `mac`, an optional
  `host` to probe when broadcast misses it, `poll_seconds`. `start()` finds the device by MAC
  and adds the entity types its python-kasa modules call for; today only `tapo.light`, local
  id `light`. A device that refuses the login or does not answer fails the start, so the
  kernel's backoff replaces `rediscover`, the `KnownLight` store and `_log_refused`. A failed
  read finds the device again by MAC before it reports the failure (a DHCP change). The
  plugin's `suggestions` list the Tapo devices that answer a broadcast (model, address, MAC)
  for the `mac` field. Light-specific code stays in `light.py`, so a later device type adds
  files beside it. Update the `TapoSettings` example in §4.1 and the Tapo steps in
  `docs/cutover.md`.
- **Architecture:** §4.1, §5.1.
- **v1:** none.
- **Done when:** plugin tests with the fake kasa client show a connection finding its device
  by MAC, by `host` when broadcast misses it, and again after its address changes; a device
  that refuses the login or does not answer failing the start; the suggestions listing the
  devices found. Both lights work from the phone as two connections, also as a guest.

### 23d. Web: home rows by plugin
- **Build:** home draws one row per plugin, not per connection, titled with the plugin's
  name. Its cards follow the hub's connection order, then each connection's entity order. A
  connection's `name` on the wire is its plugin's name, without the `(<id>)` suffix
  (`view.py`); the connections screen already shows the id beside it. Rows keep their
  focus behaviour on the TV.
- **Architecture:** §5.4 (`name` in `sync` and `connection`); record that home groups by
  plugin.
- **v1:** none.
- **From slice 23a:** with one connection per device, rows per connection repeat "TP-Link
  Tapo" per light and show `(tapo_2)` in the title.
- **Done when:** web tests show two connections of one plugin in one row, in order, and an
  entity on a page left out; a kernel test shows a second connection's `name` without its
  id. Both lights sit in one "TP-Link Tapo" row on the phone and the TV.

### 23b. Core and kernel: entity ranges
- **Build:** `ranges` on entities beside `options`: integer bounds per key, given as
  `entities.add(…, ranges={"color_temp": (2500, 6500)})`, on `Entity`, `EntityOut` and the
  generated web types. `Range("key")` on an operation parameter bounds its value by the
  target entity's `ranges[key]`; `validate` checks it where it checks `Option` and refuses a
  value outside with `InvalidArguments`. A saved call whose entity's connection is down
  passes, as with options.
- **Architecture:** §4.1, §4.2, §4.3, §5.2; record `ranges` and `Range` there.
- **v1:** none.
- **Done when:** core and kernel tests show a value outside an entity's range refused, one
  inside passing, and `ranges` on the wire and in the generated types.

### 23c. Tapo: the card from the device
- **Build:** the connection publishes what python-kasa reports: `ranges` for `brightness` and
  `color_temp` (their features' minimum and maximum), `options.colors` from the device's
  colour presets (`Module.LightPreset`, as `#rrggbb`), `options.effects` as now. `set_light`
  takes `Annotated[int, Range("color_temp")]` instead of `Kelvin` and no longer clamps.
  `LightCard` reads only the entity: slider bounds and `kelvinTint` from `ranges`, the default
  white in the middle of the range, swatches from `options.colors`, a colour input when the
  device has no presets. No device constants stay in the UI. `index.tsx` picks the card by
  `entity.type`.
- **Architecture:** §4.2, §4.3.
- **v1:** none.
- **From slice 23b:** `ranges` and `Range`.
- **Done when:** UI tests draw the card from entities with different ranges and presets, and
  with none; plugin tests show ranges and colours from the fake device and an out-of-range
  temperature refused. The strip reaches its top white from the phone.

### 23e. Tapo: one connection per account
- **Build:** one connection holds every Tapo device its account can log in to. Each light
  stays its own entity, so the dashboard keeps one card per light. `TapoSettings`:
  `username`, `password`, `hosts` (addresses to probe when broadcast misses a device),
  `poll_seconds`, `rediscover_seconds`; `mac` and `host` go. `KasaLan` discovers every
  device that accepts the login, by broadcast and then each of `hosts`. The local id is
  `<model>_<last 6 hex of the MAC>` (`l530_d9f44f`), stable across address changes. One
  lock per device; `KasaLight` (23c) does the per-light work unchanged.
- **One light down, the rest up:** the store keeps each light seen (MAC, name, model). On
  start, a known light that is not found is added from the store and set `offline()`; its
  ranges and options come from the device once it answers. A failed poll marks only that
  light offline and raises, so the connection is `degraded`, not stopped. A `rediscover`
  job looks again for missing or unreadable lights and adopts new ones, which follows a
  DHCP change. The start fails only when no light is known and none is found: with
  "refused this login" when devices refused it, else "no Tapo lights found", both with the
  Third-Party Compatibility hint. A device that refuses the login is logged at debug level
  unless this connection knew it (a second account sees the first one's devices).
- **Settings form:** `suggestions` go; the connection finds the account's devices itself.
- **Docs:** D3's example back to "two Tapo accounts"; the `TapoSettings` example in §4.1;
  the Tapo steps in `docs/cutover.md` (one connection with the account; note each light's
  address only for `hosts`, if broadcast misses it); the checklist line "both lights work
  from the phone, also as a guest".
- **Architecture:** D3, §4.1, §5.1.
- **v1:** none; port from `git show 737766e^:plugins/tapo/src/shelter_tapo/__init__.py`
  (`KnownLight`, `rediscover`, `_log_refused`) onto 23c's `KasaLight`.
- **From slice 23a:** the per-device connection, its MAC lookup and its suggestions.
- **Done when:** plugin tests with the fake kasa client show one connection adding a light
  per device found, by broadcast and by `hosts`; a known light that is missing at start
  kept offline and adopted when `rediscover` finds it, also at a new address; one light
  failing a poll while the other stays online and the connection reports `degraded`; the
  start failing with no lights known and none found, and with a refused login; a device of
  another account not adopted. Both lights work from the phone in one connection, also as
  a guest.

### 23f. PipeWire: add a Bluetooth device
- **Build:** owners add a headset or speaker the hub has never paired, from the phone. The
  connection adds an owner-only `pipewire.bluetooth` entity, `{scanning, devices: [{address,
  name, paired, rssi}]}`, and a "Bluetooth" page that shows it. `pipewire.scan_bluetooth`
  lists the audio devices BlueZ knows, then runs `bluetoothctl --timeout <s> scan on` and
  sets the entity as each device appears, so the list fills over the socket. Audio devices
  are those whose BlueZ icon is `audio-*`; outputs already added are left out.
  `pipewire.add_bluetooth(address, name?)` pairs with `--agent NoInputNoOutput` (no PIN),
  trusts, appends the output with `save_settings` (no restart), adds its entity and
  connects it. A device BlueZ forgot since the scan is found again first. Both actions are
  owner-only and not agent tools. The page's Scan button shows the list as it fills; Add
  pairs one device at a time.
- **Architecture:** none; entities, actions, pages and `save_settings` as they are.
- **v1:** none.
- **Done when:** plugin tests with the fake `bluetoothctl` (BlueZ 5.88 output, colours
  included) show the list while the scan runs; a device added, paired, trusted, connected
  and kept after a restart; a paired device only trusted; a device out of pairing mode or
  refusing to pair adding nothing; an output's device refused; guests refused. UI tests
  show the list as it fills and one Add at a time. A new headset pairs from the phone.

## The UI redesign (slices 24–30)

`docs/ui.md` is the contract for these slices; "UI §n" below names its sections. Each slice
re-implements its area from that document; it does not patch the old look (U17). A slice that
changes a screen rewrites its local Playwright baselines. Plugin UIs not rebuilt yet stay outside
the `REBUILT` list (24c) and keep their CSS until their slice; in 30b every plugin is on it
and the list goes.

### 24a. UI: toolchain and tokens
- **Build:** Tailwind 3.4, PostCSS and `tailwindcss-animate` in the shell and the SDK.
  `web/sdk/src/theme.css` with shadcn's `neutral` dark tokens as RGB channels, plus
  `success`, `warning`, `info`. The preset `@shelter/sdk/tailwind`: colours from tokens only,
  Tailwind's palette removed. `components.json` in `web/sdk/` for the shadcn CLI pinned to
  its Tailwind 3 styles. Geist Sans and Mono through `@fontsource-variable`. The TV entry
  sets the root font size to 24px. `web/scripts/check-tv-css.mjs` (UI §3) runs in the build
  beside `check-tv-syntax.mjs`. `base.css`, `mobile.css` and `tv.css` shrink to what the
  current screens still need until their slices replace them; `tokens.css` goes.
- **Architecture:** UI §2, §3, §4.
- **v1:** none.
- **Done when:** a test feeds the CSS check each forbidden feature and sees it refused, and
  passes Tailwind 3 output of the preset; `make build` passes with the check on; the TV
  (`make tv`) draws the current screens in Geist with the new tokens.

### 24b. UI: SDK components and icons
- **Build:** the registry components of UI §6 in `web/sdk/src/components/ui/` through the
  CLI; Empty, Field, Kbd and Spinner ported from the Tailwind 4 registry. The compositions
  of UI §6 that have no media or data in them: `IconButton`, `ResponsiveDialog`,
  `ConfirmDialog`, `Page`, `PageHeader`, `Section`, `Stat`, `ValueRow`, `RangeSlider`,
  `ColourSwatches`, `Markdown`, `EmptyState`, `ErrorState`, `LoadingState`, and the layout
  primitives `Stack`, `Inline`, `Grid` and `Text`. Each interactive one is focusable through
  norigin. `lucide-react` replaces `icons.tsx`; every
  `Icon` use in the shell and plugins moves to lucide.
- **Architecture:** UI §2 (U10, U11), §4, §5, §6.
- **v1:** none.
- **Done when:** SDK tests show `IconButton` naming itself through its tooltip and
  `aria-label`, `ResponsiveDialog` as a Drawer below `md` and a Dialog above, `ConfirmDialog`
  passing `confirmed`, and a focusable component taking norigin focus; the CSS check passes
  on the SDK's CSS; `icons.tsx` is gone.

### 24c. UI: the plugin UI module
- **Build:** the `PluginUi` type (`sizes`, `icon`, `card`, `detail`, `page`, `idle`) in
  place of the slot function; the shell's slots read it, with fallbacks for missing slots.
  `pluginUi()` emits no CSS and fails on a `className` or `style` prop, a CSS import or a
  CSS file in the plugin's `src/`. The check covers the plugins named in the preset's
  `REBUILT` list; each plugin's slice adds it there. Every plugin's `index.tsx` exports a `PluginUi` object
  without changing its look.
- **Architecture:** UI §7; architecture §5.4 (`ui`) and D4 point to UI §7.
- **v1:** none.
- **Done when:** preset tests build fixture plugins and see each forbidden case refused and
  a styling-free one pass; shell tests draw a card, a detail and a fallback from a
  `PluginUi` module; every plugin builds.

### 25a. Shell: frame, navigation and screenshots
- **Build:** the frame of UI §8.1 for phone and desktop: Sidebar with the icon rail and
  tooltips, the phone's tab bar and pages Sheet, the header with title and actions, the main
  column as the one scroll region. `Page.icon` as a lucide name through `DynamicIcon`.
  Sonner replaces `Notices`; the connection banner moves under the header. Pairing, the
  splash and the approve page on the new components. The Playwright harness of UI §12: the
  scripted hub, the three sizes, the overflow and scrollbar checks, baselines,
  `make ui-baseline`, Playwright in `make check`. Home keeps today's rows, inside the new
  frame, until 25b.
- **Architecture:** UI §5, §8.1, §12.
- **v1:** none.
- **Done when:** web tests show the nav for an owner (Home, Chat, pages, Settings with the
  pending count) and a guest (Home, pages); Playwright passes at phone and desktop sizes for
  home, a page, settings and pairing, with no sideways overflow; `mobile.css` is gone.

### 25b. Shell: the dashboard
- **Build:** UI §8.2 and §8.3: the grid with react-grid-layout, the breakpoints, edit mode,
  the catalog sidebar (Sheet on the phone) with search, drag-in and add, first-run
  placement, new-entity marks, missing-entity placeholders, the per-breakpoint layouts
  derived from the next wider one, and the `localStorage` store read through zod. The card
  frame (shell) around the plugin's body, with the expand button opening the detail in a
  `ResponsiveDialog`. Home's rows on phone and desktop go.
- **Architecture:** UI §8.2, §8.3.
- **v1:** none.
- **Done when:** web tests show first-run placement in hub order, a new entity in the catalog
  only, a missing entity kept and returned, a bad stored value replaced, a layout derived for
  a narrower breakpoint, and sizes clamped to the type's min and max; Playwright shows the
  dashboard and edit mode at phone and desktop sizes. On the phone, cards can be added,
  moved and resized, and the layout survives a reload.

### 25c. Shell: mini-player and command palette
- **Build:** the mini-player of UI §8.1 (the players the client sees, a switcher, opens the
  player's detail) with the SDK's current player view until 28d. The command palette over
  pages, entities, scenes and "Ask…", filtered by role; ⌘K and the phone's header button.
  `NowPlayingBar` goes.
- **Architecture:** UI §8.1.
- **v1:** none.
- **Done when:** web tests show the mini-player for one and for two playing players and
  hidden in the chat, and the palette finding a page, an entity and a scene, with owner-only
  entries hidden from a guest; Playwright covers both at phone and desktop sizes.

### 25d. Shell: the TV and the launcher icons
- **Build:** UI §8.4: the rail, the shelves of tiles at default size, the detail Dialog with
  its focus boundary and Back, the idle screen and the full-screen player rebuilt with
  tokens and lucide. `tv.css` and `base.css` go. The brand SVG; `make-icons.py` is replaced
  by a script that renders `icon.png` and `largeIcon.png` from it with `@resvg/resvg-js`;
  the favicon and PWA icons come from the same SVG; `appinfo.json`'s `bgColor` is the
  `background` token.
- **Architecture:** UI §8.4.
- **v1:** none.
- **Done when:** TV tests show focus moving along and between shelves, OK opening a detail
  and Back closing it then reaching the rail; Playwright passes at 1920×1080 for home, a
  detail, idle and the player; `make tv` shows the launcher icon in the TV's app bar and the
  new home on the TV.

### 26. Settings and forms
- **Build:** `web/sdk/src/forms/`: JSON Schema to zod and to shadcn Form fields
  (`writeOnly` secrets, enums as Select, `suggestions`, nested objects as Sections), with
  react-hook-form. `setupForm.ts` goes. Settings as in UI §8.5: Connections (list, add,
  change, enable, remove, guest overrides, OAuth start), Devices, Pairing, Agent (facts,
  conversations), Language. Confirmations through `ConfirmDialog`.
- **Architecture:** UI §8.5 (U12); architecture §5.4 (admin operations) unchanged.
- **v1:** none.
- **Done when:** SDK tests turn fixture schemas into forms that validate, keep a stored secret
  when left empty and send only changed fields; web tests add, change and remove a connection
  and approve a pairing; Playwright covers each tab at phone and desktop sizes.

### 27a. UI: Tapo, PipeWire, weather and screen cards
- **Build:** each plugin's `sizes`, `icon`, `card` by size and `detail`, with no styling of
  its own (UI §7):
  the Tapo light (switch; brightness, temperature, swatches, effects as size grows), the
  PipeWire output (volume, mute; outputs in the detail), the weather card and its TV `idle`
  forecast (lucide weather icons; `WeatherIcon.tsx` goes), the screen's player card. Their
  CSS modules go and they join `REBUILT`.
- **Architecture:** UI §7, §8.3.
- **v1:** none.
- **Done when:** UI tests draw each card at its min, default and max size and its detail;
  Playwright shows them on the dashboard and the TV with no overflow; their builds pass the
  no-styling check.

### 27b. UI: LG TV
- **Build:** UI §11: `DPad` and `Rocker` in the SDK; the card by size and the centred
  physical-remote detail composed from them, with held keys repeating. `tv.module.css`
  goes; lgtv joins `REBUILT`.
- **Architecture:** UI §11.
- **v1:** none.
- **Done when:** UI tests press each key and see its `tv.remote` call, see a held key repeat,
  and see power and input on the card; Playwright shows the detail centred at phone, desktop
  and TV sizes.

### 27c. UI: webcam
- **Build:** the camera card (snapshot at small sizes, live `VideoView` from the default size)
  and its detail (live, full width, fullscreen `IconButton`). `VideoView` is restyled in the
  SDK. `camera.module.css` goes; webcam joins `REBUILT`.
- **Architecture:** UI §6, §7.
- **v1:** none.
- **Done when:** UI tests show snapshot and live by size and the detail's fullscreen; the
  CSS check passes on the TV.

### 27d. UI: Kubernetes
- **Build:** the cluster page on `Page`, `Section`, `Stat`, `DataTable` and
  `TimeSeriesChart` (shadcn Chart, chart tokens); the alerts card. `DataTable.tsx`,
  `TimeSeries.tsx`, `Stat.tsx` and `k8s.module.css` go; k8s joins `REBUILT`.
- **Architecture:** UI §6 (U14).
- **v1:** none.
- **Done when:** UI tests draw the page from fixture `SeriesData` and `TableData`, empty and
  failed queries included; Playwright shows the page at phone and desktop sizes with tables
  scrolling only inside their own area.

### 27e. UI: automations
- **Build:** the automations page and the editor on the forms of slice 26: triggers, `when`,
  steps and scenes as Form sections; scenes as dashboard cards (run as the primary action).
  `automations.module.css` goes; automations joins `REBUILT`.
- **Architecture:** UI §8.5; architecture §6.1 unchanged.
- **v1:** none.
- **Done when:** the editor's existing behaviour tests pass on the new components; UI tests
  run a scene from its card; Playwright covers the page and the editor at phone and desktop
  sizes.

### 28a. Core: media detail, home and player state
- **Build:** the contract changes of UI §10.1: `media.detail` and `media.home` on
  `media.Source` (with defaults that refuse), `MediaDetail` and `MediaSection`,
  `MediaItem.backdrop` and `saved`, `MediaPlayer.shuffle` and `repeat`. Typegen updates the
  web types.
- **Architecture:** §4.4 (the media contract), §5.4 (generated types); record the new
  operations and fields there.
- **v1:** none.
- **Done when:** core tests define a source with and without the new methods; kernel tests
  run `media.detail` and `media.home` through the registry for a guest; the generated types
  have the new fields.

### 28b. Jellyfin: detail, home and watched state
- **Build:** `media.home` (Continue watching, Next up, Latest per library), `media.detail`
  (overview, facts, people, seasons, episodes with progress), backdrops,
  `jellyfin.set_played`.
- **Architecture:** §4.4.
- **v1:** none.
- **Done when:** plugin tests with the fake Jellyfin HTTP server show each section, a movie's
  and a series' detail, and an item marked played and unplayed.

### 28c. Spotify: detail, home, queue and library
- **Build:** `media.home` (Recently played, Playlists, Saved albums, Liked songs),
  `media.detail` (album, playlist, artist with top tracks and albums), `spotify.queue`,
  `spotify.save` and `MediaItem.saved`, shuffle and repeat in each player's state (Soloist
  and Connect players).
- **Architecture:** §4.4.
- **v1:** none.
- **Done when:** plugin tests with the fake Web API and the fake Soloist socket show each
  section, each detail kind, the queue, saving and unsaving, and shuffle and repeat in the
  state after a change.
- **From slice 28a:** `shelter_spotify.driver.Repeat` duplicates `shelter_core.media.Repeat`;
  import the core type.

### 28d. SDK: media components
- **Build:** `MediaArt`, `MediaRow`, `MediaGrid`, `TrackList`, `NowPlaying`,
  `PlayerControls` (shuffle and repeat when the state has them), `SeekBar`, `VolumeControl`,
  `PlayerPicker`, and hooks for `media.home` and `media.detail`. `MediaBrowser` and
  `NowPlaying.tsx` go; the mini-player's detail and the screen card move to the new
  `NowPlaying`. (`MediaBrowser` stays until 28e and 28f: the source cards still use it.)
- **Architecture:** UI §6, §10.2.
- **v1:** none.
- **Done when:** SDK tests drive each control to its operation, show shuffle and repeat only
  when the state has them, and pick a player; the CSS check passes on the TV.

### 28e. UI: Jellyfin page and cards
- **Build:** the Jellyfin `Page` (guests allowed) and the page slot of UI §10.2 with its
  sub-routes; the source card of UI §10.3.
- **Architecture:** UI §10.2, §10.3; §4.5 for the page.
- **v1:** none.
- **Done when:** UI tests walk home → series → season → play on a chosen screen, resume and
  play from start, and mark watched; Playwright shows each view at phone, desktop and TV
  sizes.
- **From slice 28d:** `MediaBrowser` and its legacy `media-*` CSS stay while a source card
  still browses through it; of 28e and 28f, the one that lands second deletes them.
- **From slice 28f:** 28f did not delete them, as the Jellyfin card still used
  `MediaBrowser`; the merge of both slices deleted them. The SDK now has
  `useHubQuery(op, args)` for search, a TV-reachable `Input`, and `data-media-row`, which
  the screen check lets scroll sideways. 28f's `HostState.openPage` went in that merge:
  cards open a page with `useOpenPage`.

### 28f. UI: Spotify page and cards
- **Build:** the Spotify `Page` (guests allowed) and the page slot of UI §10.2; the player
  and source cards of UI §10.3.
- **Architecture:** UI §10.2, §10.3; §4.5 for the page.
- **v1:** none.
- **Done when:** UI tests search, open an album, play it shuffled, add a track to the queue,
  save it, and move playback to another device; Playwright shows each view at phone and
  desktop sizes.
- **From slice 28c:** `MediaItem.saved` is set only in `media.detail` and the Liked songs
  and Saved albums shelves; search and Recently played leave it None, so the save button
  belongs on the detail views. Only tracks and albums can be saved. Saving needs a login
  made after 28c (health asks for it). Shuffle and repeat are None on an idle player.
- **From slice 28d:** `MediaBrowser` and its legacy `media-*` CSS stay while a source card
  still browses through it; of 28e and 28f, the one that lands second deletes them. The
  player's detail passes its queue to `NowPlaying` as children. `PlayerControls` calls
  `<plugin>.shuffle(player, on)` and `<plugin>.repeat(player, mode)`, a contract by name;
  make them `@default` `media.shuffle` and `media.repeat` on `media.Player` (Spotify
  overrides them) and call those instead.
- **From slice 28e:** the Jellyfin UI no longer uses `MediaBrowser`, so 28f deletes it and
  its legacy `media-*` CSS. The SDK has `SearchField`, `MediaHero`, `useMediaBrowse` and
  `useMediaSearch` (a page at a time, with `more`), `useOpenPage` (a card opens its page at
  a place), and Tabs the TV remote can reach. On the TV a page's Back walks back through
  its places.

### 29. Chat on AI Elements
- **Build:** UI §9: the AI Elements components ported to Tailwind 3 in the shell, driven by
  the `agent` channel's events; tool steps collapsed; confirmations as cards; `show` cards;
  PromptInput with the microphone and read-aloud; suggestions; the conversation list as a
  Sheet or a left panel. `Chat.tsx` and `Conversation.tsx` are replaced.
- **Architecture:** UI §9; architecture §5.8 unchanged.
- **v1:** none.
- **Done when:** web tests replay a run's events and see the answer, a collapsed step that
  expands, a confirmation approved and denied, and a shown card; Playwright shows a long run
  with a wide table and a code block at phone and desktop sizes with no sideways overflow.

### 30. UI: finish
Split into 30a and 30b: a library's sort and filter change `shelter-core`'s `media.Source`
and Jellyfin besides the UI, and with them the slice was about 1400 lines, most of them
deletions of legacy CSS and components.

### 30a. Media: sort and filter a library
- **Build:** `media.browse` gets `sort: MediaSort | None = None` (`title`, `added`,
  `released`, `rating`: titles A to Z, the rest newest or highest first) and `unwatched:
  bool = False`. Jellyfin sends them as `SortBy`, `SortOrder` and `Filters=IsUnplayed` on a
  library's items and on a folder's children; its shelves and its top level refuse them
  with `invalid_arguments`, as Spotify does for every node. The query's description tells
  the agent both. Typegen updates the web types; `useMediaBrowse` takes them. The Jellyfin
  Libraries view gets a sort `Choices` (or Select) and an unwatched toggle, both reachable
  with the remote, kept in the page route so Back returns to them. UI §10.2's Libraries line
  loses "sort and filter wait for a `media.browse` argument".
- **Architecture:** §4.4 (the media contract); UI §10.2.
- **v1:** none.
- **Done when:** core tests validate the new arguments; plugin tests with the fake Jellyfin
  HTTP server show each sort and the filter in the request, and a shelf refusing them; a
  Spotify test sees them refused; a UI test changes the sort and the filter and sees
  `media.browse` asked with them; Playwright shows the Libraries view with its controls at
  phone, desktop and TV sizes.
- **From slice 28e:** the Jellyfin Libraries view lists a library in the server's order,
  with no sort or filter: `media.browse` takes neither.

### 30b. UI: finish
- **Build:** the `REBUILT` list goes (the check covers every plugin), and so does every CSS
  file but the token sheet and the Tailwind entries. No hand-drawn SVG is left. Architecture
  §3's `web/` line drops "UI changes come later" and §10 records the milestone done.
- **Architecture:** UI §2; architecture §3, §10.
- **v1:** none.
- **Done when:** a repository check finds no `.css` outside the allowed files and no `<svg`
  in TSX outside lucide; `make check` and `make tv` pass and every screen is checked on the
  TV once.
- **From the merge of 28e and 28f:** Spotify's `BrowseView` pages `media.browse` by hand
  and its `SearchView` asks `useHubQuery`; move them to `useMediaBrowse` and
  `useMediaSearch` (`MediaList` needs a `reload` for their Retry). Its search field is the
  plain `Input`: on the TV it neither pauses the remote while typed in nor sends on the
  keyboard's OK, as `SearchField` does. Give `SearchField` a placeholder and a `maxLength`
  and use it there, then check Spotify's search on the TV.
- **From slices 27e and 28f:** `web/src/styles/app.css` still holds legacy classes
  (`.panel`, `.card`, `.button`, `.slider`, `.chip`, `.muted`…) for the old SDK
  components `CardShell`, `Panel` and `ui/controls.tsx` (`Chips`, `Pressable`, `Slider`,
  `cx`), which nothing imports on 2026-11-21: delete them with the CSS. The automation
  editor's fields have no max width on desktop. A vitest test failed once in about 20 runs
  after the 28f merge, which one is unknown: find and fix it if it shows.
- **From slice 30a:** the flaky test is likely in `plugins/spotify/ui/src/index.test.tsx`: in
  one full `npm test` run a `getByRole("button", { name: /Feeling Good/ })` found nothing,
  and it passed alone five times out of five.
- **Found while splitting:** `web/src/dashboard/grid.css` restyles react-grid-layout for
  the browser-only dashboard, and `web/sdk/src/ui/Qr.tsx` draws its QR code as an `<svg>`
  from data, not by hand. Fold the first into the Tailwind entry or allow it by name, and
  draw the QR code without JSX `<svg>` (an `<img>` of generated SVG) or allow it by name;
  record the choice in UI §3 or U4.
- **Left for the cutover:** `make tv`'s package step passed; installing it and checking
  every screen on the real TV is a check in `docs/cutover.md` (22b).

## Agent state and alerts (slices 31–34)

The agent reads state as a client does, and automations compare numbers, so a weather alert
is an automation: a trigger `weather.home rain_peak_mm above 4`, a condition `rain_prob
above 50`, a step `notify.push {message: "{new.alert}"}`. These slices do not depend on
27–30 and may run before them. A slice that touches a UI not yet rebuilt changes only what
it needs there.

The rule behind 32 and 34: a value's top-level scalar fields are its summary, which the
agent's snapshot shows and a trigger compares. Nested data is detail, which the agent reads
with `state` and a trigger reaches with a dotted path.

### 31. Automations: thresholds and paths
- **Build:** `StateTrigger` gets `above` and `below` (numbers). Such a trigger fires when the
  value crosses the line: `above: 4` fires on a change from 4 or less (or no number) to more
  than 4, and not again until the value has gone back. Saving refuses `above` or `below`
  together with `was` or `to`. `field` in a state trigger and a state condition takes a
  dotted path (`current.temperature`, `daily.0.precip_prob`), resolved by the code that
  fills trigger references; a top-level key works as now. Saving checks the path against
  the entity's state, as it checks a key now. The run's cause shows the path and both
  values. The editor's state trigger gets "changes to", "rises above" and "falls below";
  its field input takes a path. `automation.save`'s descriptions for the model say both.
- **Architecture:** §6.1 (triggers, conditions, trigger references).
- **v1:** none.
- **Done when:** automation tests show a trigger above 4 firing on 3 → 5, not on 5 → 6, and
  again on 5 → 3 → 5; a trigger below firing on the way down; a non-number on either side
  as below the line; `above` with `to` refused on save; a dotted path in a trigger and in a
  condition, and one the value lacks refused on save; the cause naming the path. An editor
  test saves a trigger that rises above a number.

### 32. Weather: alert fields
- **Build:** the forecast gets the fields an alert needs, flat. `open_meteo.fetch` also asks
  for hourly `precipitation`, `snowfall` and `wind_gusts_10m`; `WeatherHour` gets
  `precip_mm`, `snow_cm` and `gust`. New top-level fields on `Forecast`: `temperature` and
  `code` (now), and over the next `alert_hours` hours (setting, 1–24, default 6):
  `rain_peak_mm` (the highest hourly precipitation), `rain_prob` (the highest probability,
  0 when the model gives none), `snow_cm` (the sum), `gust_max`, `thunder` (a WMO code
  95–99 in the window) and `alert` (one line, empty when the window is dry and calm: "Rain
  from 15:00, up to 6 mm/h (70%)", in the hub's locale). WMO codes are categories, not a
  scale, so no field is derived from a code's number. The guidance says what the snapshot
  shows and that the hours and days are in the full value. The `alert` line joins
  `describe()` until 34.
- **Architecture:** none.
- **v1:** none.
- **Done when:** plugin tests with a recorded Open-Meteo reply show each window field,
  including a window that crosses midnight, a missing probability, thunder from code 96,
  and an empty `alert` for a dry window; `alert_hours` changing the window. An automation
  test runs the example above against a forecast that turns wet.

### 33. Agent: the `state` tool and the prompt order
- **Build:** the agent's own tool `state(entities)` returns, for each id, the status and the
  full value as the state channel sends it, for entities the role may see; ids it may not
  see are refused as unknown. A value over 4000 characters is cut, and the result says so.
  The opening is reordered: the system prompt with the topology (ids, names, types), which
  changes only with the topology; the history; the run's messages; then the snapshot as the
  last message, rebuilt each round and never saved. The LLM client marks a cache point
  after the history (`cache_control`, as OpenRouter passes it to Anthropic models; check
  their docs first). The mark is a `[llm]` setting if a plain OpenAI-compatible endpoint
  refuses it. `describe()` stays.
- **Architecture:** a new decision, D20: the agent reads state as a client does, with
  `state`, and the snapshot is a summary. §5.8 (own tools, the opening, caching).
- **v1:** none.
- **Done when:** agent tests with the fake LLM show `state` returning a full value, a guest
  refused an owner-only entity, a long value cut and marked; the messages of a second round
  in the new order, with the earlier snapshot gone and the prefix before it unchanged; the
  cache mark in the request the client sends. Asked "will it rain at 15:00?", the agent
  answers from `weather.home`'s hours.

### 34. Agent: the snapshot without `describe()`
- **Build:** `EntityType.describe()` goes, with every override (core: audio, automation, tv,
  video, media; plugins: k8s, pipewire, tapo, weather; processes). The snapshot line is `id:
  {fields}` (the name and type are in the system prompt since 33), the value's top-level
  scalar fields as compact JSON; lists, objects, empty values and strings over 60
  characters are left out. A core `Timestamp` type (a float of epoch seconds, exported to
  TypeScript) is shown as local time, to the minute. Values that need a summary get flat
  fields: `k8s.alerts` `firing` and `critical`; a media player `title` (the item's name);
  the automation type's times as `Timestamp`. The `capture` example in §4.2 loses
  `describe`.
- **Architecture:** D20 and §4.2, §5.8 (the snapshot).
- **v1:** none.
- **Done when:** agent tests show the snapshot of a light, a TV, a playing player with its
  title, a forecast with its alert fields and an automation with a local next-run time, and
  a value with only nested data shown as `{}`. A repository check finds no `describe(`.
  With the hub's entities the snapshot is smaller than before (about 700 tokens on
  2026-11-21).

## Look: icons, flavours and tone (slices 35a–35c)

The owner compares two looks from the design canvas in the real app: "dusk" (a sky that
follows the time of day, translucent cards that glow in their device's colour) and "shadcn"
(shadcn tuned: a surface ramp, one "on" colour, tinted borders). The look is a **flavour**,
chosen at build time; components do not know which flavour draws them. The owner keeps one
flavour and deletes the other in a later slice: 35d keeps shadcn. Both looks use Phosphor
icons, so the icon set changes first.

### 35a. UI: Phosphor icons
- **Build:** `@phosphor-icons/react` replaces `lucide-react` in the shell, the SDK, every
  plugin UI and the hub's UIs (automation, screen); `lucide-react` leaves every
  `package.json`. A plugin still bundles the icons it uses. A one-off codemod (not kept)
  rewrites each import through a lucide-to-Phosphor table and fails on a name Phosphor does
  not export (House→House, Search→MagnifyingGlass, Settings→GearSix, ChevronDown→CaretDown,
  Trash2→Trash, Tv→Television, Music→MusicNotes, Film→FilmStrip, Loader2Icon→CircleNotch,
  TriangleAlert→Warning, Workflow→FlowArrow, MoreHorizontal→DotsThree, …). The SDK exports
  `IconType` (Phosphor's `Icon`) and uses it where `LucideIcon` was: `PluginUi.icon`,
  `IconButton`, `Icon`, `EmptyState`, `RangeBars`, `DPad`, `MediaArt`; plugins take the type
  from the SDK. Icons draw at Phosphor's `regular` weight; `fill` marks the active nav item
  (phone tabs, sidebar, TV rail). No `IconContext`: a plugin's copy of the library would not
  see it. Registry components change only their icon imports. `Page.icon` becomes a Phosphor
  name in kebab-case, drawn through a map in `web/src/host/PageIcon.tsx` (an unknown name
  draws `SquaresFour`); the hub and plugins change `workflow`→`flow-arrow`,
  `film`→`film-strip`, `music`→`music-notes`, `server`→`hard-drives`. `web/public/brand.svg`
  draws Phosphor's `house-fill`. The styling check refuses a `lucide-react` import and names
  Phosphor in its `<svg` message.
- **Architecture:** UI §2 (U10), §6 (`IconButton`, `Icon`, the registry rule gains "the icon
  set"), §7 (icons), §8.1 (`Page.icon`), §8.4 (brand); architecture §5 (page icons).
- **v1:** none.
- **Done when:** a repository check finds no `lucide` outside the lockfile's history;
  styling-check tests refuse a `lucide-react` import; shell tests draw a known page icon and
  the default for an unknown one; hub and plugin tests pass with the new page icon names;
  Playwright passes at the three sizes with rewritten baselines and no change but the glyphs.

### 35b. UI: build-time flavours
- **Build:** `SHELTER_FLAVOR` (`shadcn` by default, or `dusk`) chooses the flavour when the
  shell builds; Vite aliases `@shelter/flavor` to `web/sdk/src/flavors/<name>/index.ts` and
  refuses another name; `tsconfig.json` maps it to `shadcn` for type checks. The Makefile
  passes `FLAVOR` to `build`, `dev-web`, `ui-e2e`, `ui-baseline`, `deploy` and `tv`.
  Playwright keeps baselines per flavour (`e2e/baselines/<flavour>/…`), so two
  `make ui-baseline` runs give the same screens in both looks.
  - **A flavour** is `index.ts`, which imports its fonts and its sheet `flavor.css`. The
    sheet sets custom properties only, on `:root`, `html.tv`, `html[data-daypart=…]` and
    `[data-tone]` (35c). `theme.css` goes; its tokens move to `flavors/shadcn/flavor.css`.
    `app.css` stops importing it; `src/mobile/main.tsx` and `src/tv/main.tsx` import
    `@shelter/flavor` in place of their font imports.
  - **The properties** every flavour sets: the shadcn colour tokens as RGB channels, plus
    `on` (with `on-foreground`), the colour of what is on, and `offline`; `--radius`
    (shadcn 0.75rem, dusk 1.25rem); `--font-sans` and `--font-mono` (shadcn: Geist and
    Geist Mono with Commissioner for Greek; dusk: Commissioner); the surfaces as whole CSS
    values, so a flavour can make them translucent without `calc()` in `rgb()`:
    `--surface-app-color` and `--surface-app-image` (dusk: a sky per daypart),
    `--surface-chrome`, `--surface-card`, `--card-border`, `--card-shadow`,
    `--shadow-popover`.
  - **The preset** maps them to named utilities: `bg-on`, `bg-offline`, `bg-app`,
    `bg-chrome`, `bg-surface`, `border-card`, `shadow-card`, `shadow-popover`, and
    `fontFamily` from the font properties.
  - **Components** use them in every flavour: Card is `bg-surface border-card shadow-card`;
    the frame is `bg-app`, with the header, sidebar, tab bar and mini-player `bg-chrome` and
    no `bg-background` fill between them and the backdrop; a checked Switch and a Slider's
    range are `bg-on`; Popover, Dialog and Sheet are `shadow-popover`.
  - **Daypart:** `web/src/core/daypart.ts` sets `<html data-daypart>` to `morning`, `day`,
    `dusk` or `night` and renews it each minute. Dusk draws its sky from it; shadcn ignores
    it.
  - **Checks:** the styling check allows `web/sdk/src/flavors/*/flavor.css` in place of
    `theme.css` and refuses a declaration in a flavour sheet that is not a custom property.
    `make check` runs `check-tv-css.mjs` on every flavour's sheet, not only the built one.
    Neither flavour uses `backdrop-filter`.
- **Architecture:** UI §2 (U2 flavours, U4 flavour sheets, U15 fonts by flavour), §3 (the
  TV check covers every flavour), §4 (the properties, the utilities, daypart).
- **v1:** none.
- **Done when:** styling-check tests refuse a flavour sheet that sets `color` and pass one
  that sets only properties; daypart tests give each part at its boundary times; an unknown
  `SHELTER_FLAVOR` fails the build; both flavours build, pass the TV CSS check and pass
  Playwright at the three sizes with their own baselines; `make dev-web FLAVOR=dusk` draws
  the sky behind translucent cards.

### 35c. UI: entity tone
- **Build:** `PluginUi.tone?(entity) → Tone | null`, `Tone = {rgb: [r, g, b]; level?: 0–1}`:
  the colour of what the entity is doing, and how strongly. The SDK exports `hexTone(hex,
  level?)`, `kelvinTone(kelvin, level?)` (a white light's colour from its temperature) and
  `playerTone(entity)` (one fixed colour while a player plays, else `null`). When `tone`
  gives a value and the entity is not offline, `CardFrame` sets `data-tone` and the
  properties `--tone` (`r g b`) and `--tone-level` through `style` (custom properties
  carrying data, which U4 allows by a new clause), draws the header icon at `duotone` in
  `text-tone`, draws its border in the tone at 30% (`border-tone/30`), and adds one
  `aria-hidden` wash layer (`bg-tone-wash opacity-tone`). The theme sets the tone
  properties on `[data-tone]`, because a property that reads `--tone` must be declared on
  the element that sets it: `--tone-wash` (a faint wash from the top), `--tone-fg`, and
  `--on` remapped to the tone, so a toned card's switch and slider take its colour. The
  preset gains `bg-tone-wash`, `opacity-tone`, `text-tone` and `border-tone`. Tapo gives a
  light that is on its colour, or its white through `kelvinTone`, at its brightness;
  Spotify and the screen give `playerTone`. TV
  tiles use `CardFrame`, so they show tone too; the focus ring does not change.
- **Architecture:** UI §2 (a new decision U19: tone), §4 (tone properties), §7 (`tone`),
  §8.3 (the frame draws tone); architecture §5.4 (the `ui` export list).
- **v1:** none.
- **Done when:** SDK tests cover the tone helpers; shell tests show `CardFrame` setting
  `data-tone` and both properties for a light that is on, and none for one that is off or
  offline; Tapo tests give a tone from a colour, from a colour temperature, and none when
  off; the dashboard fixture has a light on and a player playing, and the baselines show
  them toned; on the dev server, changing the desk lamp's brightness and colour changes its
  card.

### 35d. UI: one look
- **Build:** shadcn is the one look; dusk goes with the flavour machinery.
  `web/sdk/src/flavors/` goes: the tokens move to `web/sdk/src/theme.css`
  (`@shelter/sdk/theme.css`), which `app.css` imports; `src/mobile/main.tsx` and
  `src/tv/main.tsx` import the fonts. `SHELTER_FLAVOR`, the `@shelter/flavor` alias,
  `scripts/flavor.mjs`, the Makefile's `FLAVOR` and the per-flavour baselines go.
  `daypart.ts` goes: only dusk read it. The surface indirection goes with it: `bg-app`,
  `bg-chrome`, `bg-surface`, `border-card` and `shadow-card` become `bg-background`,
  `bg-sidebar`, `bg-card`, a plain border and no shadow; `shadow-popover` stays. The
  styling check guards the theme in place of the flavour sheets.
- **Architecture:** UI §2 (U2 one look, U4 the theme, U15 fonts), §3, §4, §12.
- **v1:** none.
- **Done when:** no `flavo`, `dusk` or `daypart` is left in `web/`, the Makefile or the UI
  doc; styling-check tests guard the theme; the TV CSS check passes the theme; Playwright
  passes at the three sizes against one set of baselines.

### 35e. Shell: the installable app and the system bars
- **Build:** `web/scripts/pwa.mjs`, a Vite plugin, builds the web app manifest and the
  service worker from `web/src/sw.js` (UI §8.1) and sets `theme-color`, all from the
  theme's `sidebar` and `background` tokens. The worker keeps the build's assets and the
  phone's page in a cache named by the build, loads the page from the network first, and
  never touches `/api`. The phone's shell registers it on a secure origin.
  `brand-icons.mjs` renders a maskable icon; the hub serves it. Playwright blocks service
  workers.
- **Architecture:** UI §8.1 (system bars, installable app), §8.4 (the maskable icon).
- **v1:** none.
- **Done when:** script tests give the bar colours from the theme, the manifest, and a
  worker whose cache name changes with the build's files; the hub serves the maskable icon;
  Chromium reports no installability errors and opens the cached shell offline.

### 35f. UI: the light scheme
- **Build:** the theme gains a light set in `@media (prefers-color-scheme: light)` on
  `:root:not(.tv)`: zinc surfaces (a pale grey ground, white cards and popovers, a
  near-white sidebar), a near-black primary, status colours dark enough for text on white,
  a deeper amber `on`, lighter shadows. The TV stays dark. `color-scheme: light dark`; the
  preset's `darkMode` becomes `"media"`; Sonner follows the system; the dashboard's drag
  shadow becomes `--shadow-lift`. `themeColor.ts` keeps the `theme-color` tag on the live
  `sidebar` token, so the status bar follows the scheme. The manifest stays dark: Chrome on
  Android paints an installed app's navigation bar and splash from it, and ignores a dark
  override in it. The styling check allows that one media query in the theme. No setting.
- **Architecture:** UI §2 (U2, U4), §4, §8.1 (system bars), §12 (light projects).
- **v1:** none.
- **Done when:** a theme test finds the light set naming only dark tokens and kept off the
  TV; styling-check tests pass the light query and refuse another; Playwright sees
  `theme-color` follow the scheme, passes `phone-light` and `desktop-light` for the shell,
  cards and settings, and the dark baselines do not change.

## Live sound (slices 36a–36b)

A Soloist player's card shows its sound as bars while it plays, as in the visualizer
prototype. Frames come about 30 times a second, so they travel on a plugin channel, not in
entity state, and only while a card watches them.

### 36a. Core and SDK: topics on plugin channels
- **Build:** `ChannelClient.send(…, latest=key)` puts a channel message on the outbox's
  replace path. `shelter_core.Topics` is a channel handler for live streams: clients watch
  and unwatch topics, the plugin hears a topic's first and last watcher and publishes to its
  watchers. The shell's `TopicWatches` counts watches, sends them again after each `hello`
  and unwatches while the page is hidden; `HostState.watch` and the SDK's `useTopic` reach
  it. The SDK's `Spectrum` draws a topic's `bands` on a canvas.
- **Architecture:** §4.7 (clients), §5.4 (channels, topics); UI §6 (`Spectrum`), §7 (live
  streams).
- **v1:** none.
- **Done when:** an outbox test keeps only a key's newest unsent channel message; core
  tests watch, unwatch, close, publish and refuse topics; shell tests share, resend and
  pause watches; SDK tests see `Spectrum` watch while mounted and draw a bar per band.

### 36b. Spotify: a Soloist player's spectrum
- **Build:** `media_player` gains the `spectrum` capability. Spotify's Soloist players have
  it; `SpectrumFeed` serves `<connection>.spectrum`, running `pw-record` on the monitor of
  the player's sink while its topic is watched, and `Spectrum` (numpy) turns the sound into
  64 bands 30 times a second. `PlayerCard` shows `Spectrum` while such a player plays, as
  tall as the card leaves room for, in place of the position on a card two cells tall.
- **Architecture:** §4.4 (`spectrum`); UI §10.3.
- **v1:** none.
- **Done when:** analysis tests light a tone's band, read silence as zero and make a frame
  per 1/30 s; feed tests record only watched players and retry a failed recorder; a hub
  test with a fake `pw-record` delivers frames from the player's sink; `PlayerCard` tests
  show the bars only while a capable player plays.

## TV for playback, web-only plugin UIs (slices 37a–37d)

The TV is a screen: it plays what the phone sends it, a film or a camera. It has no home,
no pages and no plugin UIs, and the phone is its remote. The TV app becomes its own small
project in `webos/`, built for Chromium 87, with nothing shared with `web/` at run time.
`web/` and plugin UIs then serve phones and desktops only: no TV surface, no spatial
navigation, no Chromium 87 limit. 37a and 37b replace U8 and §8.4 of `docs/ui.md`; 37d
replaces U3.

### 37a. TV: the playback app
- **Build:** `webos/app/`, an npm workspace with its own Vite config (`chrome87`, the ES2021
  check), its own small stylesheet and no dependency on `web/` or `@shelter/sdk`. It holds:
  the hub socket with the `ping` channel and reconnects; pairing (the code and its QR); the
  `screen` channel client and the full-screen player; the idle screen (clock and date, and
  what plays on the screen when paused); the reload on a new build; the screensaver block.
  Port them from `web/src/core/{connection,pairing,screen,webos}.ts`,
  `web/src/tv/{Player,Idle,night,update}.tsx` and the pairing screen, without shadcn,
  Tailwind or norigin. The remote acts only on the player: OK pauses and resumes, left and
  right seek 10 s, Back stops; Back never closes the app. With nothing playing, a key shows
  "Use the Shelter app on your phone" for a few seconds. `shelter typegen` writes the wire
  types it uses into `webos/app/src/api.gen.ts`; `make typegen-check` covers it. The hub
  serves `webos/app/dist` at `/tv/` (`http/shell.py`), so the launcher and the
  reload-on-build stay as they are. `web/`'s `tv` entry stays until 37b.
- **Architecture:** §3 (repo layout: `webos/` is the TV app and the launcher), §5.4 (HTTP:
  `/tv/`), §6.3 (the TV app's path); UI §8.4 (the TV is a player), U8.
- **v1:** none.
- **Done when:** TV-app tests (Vitest) cover pairing, the `screen` requests and reports, the
  remote keys and idle; a hub test serves `/tv/` from the TV app's build; the build passes
  the ES2021 check; `make tv` pairs the TV, and a film picked on the phone plays, pauses,
  seeks and stops from the phone and from the remote, with its progress reaching Jellyfin.

### 37b. Web: no TV surface
- **Build:** `web/` drops the TV:
  - the `tv` entry, `web/src/tv/`, `Surface` and `SurfaceContext`, `html.tv`, the TV root
    size, `PluginUi.idle` and the `surface` prop of every slot;
  - norigin: `useFocusable`, `FocusOffContext`, the focus wiring in SDK components, and the
    TV branches in `SearchField`, `SeekBar`, `VideoView`, `ResponsiveDialog`, `DataTable`,
    `Stat`, `usePageRoute` and `useOpenPage`, and in the plugin UIs (Spotify's and
    Jellyfin's Back, the weather's idle forecast);
  - the Chromium 87 limit: `@vitejs/plugin-legacy`, `check-tv-css.mjs`,
    `check-tv-syntax.mjs` and their tests; `pluginUi()` builds for current browsers, drops
    `tvSyntax()` and stops sharing norigin;
  - the TV Playwright specs (`tv.spec.ts`, `pages-tv.spec.ts`, `jellyfin-tv.spec.ts`) and
    the 1920×1080 size.

  The LG TV detail keeps its remote: it acts on the TV from the phone. Bump the SDK major,
  since plugin UIs built for the old one import norigin from the shims. `make tv` builds
  `webos/app` and no longer builds `web/`.
- **Architecture:** §5.4 (the `ui` export list, the shared modules); UI U3 (the reason
  becomes "until 37d"), U8 and §3 go, §4 (scale by surface, focus), §5, §6 (focus rule,
  `FocusOffContext`), §7 (`idle`, `surface`), §8.4, §11, §12 (sizes). `docs/cutover.md`:
  the TV checks become playback checks.
- **v1:** none.
- **Done when:** a repository check finds no `norigin`, `useFocusable`, `Surface`,
  `chrome87` or `html.tv` in `web/` or a plugin UI; every plugin UI builds against the new
  SDK major; Playwright passes at phone and desktop sizes; a film still plays on the TV from
  the phone.

### 37c. Screen: a camera on the TV
- **Build:** `screen.watch(player, video: Ref[Video])` plays a `video` entity on a screen,
  as `media.play` plays an item: `tv.power` → `tv.open` → wait for the channel → `play
  {stream}`. `Stream` gets a `live` kind: no duration, no seek, no progress to a source;
  the player's state names the camera. The TV app plays a live stream over the `mse`
  socket (Chromium 87 has MSE); check this on the TV first, and if webOS refuses it, add an
  HLS route from go2rtc behind the same access check. A guest may watch a camera it may
  see. The SDK's `VideoView` gets a "Play on TV" `IconButton` with `PlayerPicker` over the
  screens, while one exists.
- **Architecture:** §4.4 (`Stream`), §5.7 (the route the screen uses), §6.3
  (`screen.watch`); UI §6 (`VideoView`).
- **v1:** none.
- **Done when:** screen tests with a fake TV client play a camera, refuse seek on it and
  send no progress; a guest is refused a camera it may not see; TV-app tests play a live
  stream; SDK tests show the button only while a screen exists. The webcam plays on the TV
  from the phone and stops from the remote.

### 37d. UI: Tailwind 4
- **Build:** the shell, the SDK and the preset move to Tailwind 4 and shadcn's current
  registry. The ports from the Tailwind 4 registry (Field, Empty, Spinner, Kbd) and the AI
  Elements ports go back to the registry's code; registry components are added again with
  the CLI and keep only the edits §6 still allows. Tokens may move from RGB channels to the
  registry's form. Plugin UIs write no styling (U5), so they change only through the SDK.
  The Chromium 87 workarounds 37b left go too: fixed sizes and padding for `aspect-ratio`
  (`MediaArt`, `MediaHero`, `VideoFrame`), `visualViewport` for `dvh`, the textarea
  that grows by script, and the registry edits that name Chromium 87.
- **Architecture:** UI U3, §3 (goes), §4 (tokens, preset), §6 (the registry rule), §9.
- **v1:** none.
- **Done when:** the styling check passes on Tailwind 4; no ported component keeps a
  Tailwind 3 rewrite; Playwright passes at phone and desktop sizes with baselines changed
  only where the registry's look changed.

Split into 37d1–37d4: the toolchain moves every class in the shell and the SDK, the registry
comes back as some 4000 generated lines, and the chat's ports are a third source. Together
they are far past one session.

### 37d1. UI: Tailwind 4 toolchain and tokens
- **Build:** the shell builds with Tailwind 4 through `@tailwindcss/vite`. The preset becomes
  CSS, `@shelter/sdk/tailwind.css`: `@theme inline` maps every colour to its token and drops
  Tailwind's palette, with the radii, fonts, `shadow-popover` and the tone's utilities; it
  names the SDK's sources. `tw-animate-css` replaces `tailwindcss-animate`. The tokens take
  the registry's form, a whole colour (`--background: rgb(9 9 11)`), so the code that read
  channels (`Spectrum`, the theme colour, `TimeSeriesChart`, the sidebar, the grid's sheet)
  reads the colour. The JS configs and the PostCSS config go. Tailwind's upgrade tool renames
  the classes whose scale or syntax moved (`shadow-sm`, `outline-none`, `break-words`,
  `[--x]`). `tailwind-merge` 3 follows Tailwind 4. `components.json` points the CLI at the
  CSS preset. The styling check allows the preset.
- **Architecture:** UI U3, U4, §3 (one entry), §4 (tokens, preset, motion).
- **v1:** none.
- **Done when:** the theme test reads whole colours and the preset's map; the styling check
  allows the preset and no other new sheet; the shell builds on Tailwind 4; Playwright
  passes at every size, with a baseline changed only where Tailwind 4 itself draws
  differently (its preflight, its gradients, `tailwind-merge` 3).

### 37d2. UI: the Tailwind 4 registry
- **Build:** every registry component in `web/sdk/src/components/ui/` is added again with
  the shadcn CLI from the Tailwind 4 registry (`new-york-v4`), Field, Empty, Spinner and Kbd
  among them, and keeps only the edits §6 allows. The edits that name Chromium 87 or
  Tailwind 3 go (Avatar, RadioGroup, Sidebar, Chart, Table). Compositions and the shell
  follow the registry's changed props and markup.
- **Architecture:** UI §6 (the registry rule, the list).
- **v1:** none.
- **Done when:** no file in `ui/` names Tailwind 3 or Chromium 87; the SDK's tests pass on
  the new components; Playwright passes with baselines changed only where the registry's
  look changed.

### 37d3. UI: no Chromium 87 layout
- **Build:** `MediaArt`, `MediaHero` and `VideoFrame` size by `aspect-ratio` in place of
  fixed sizes and padding; the app frame takes `h-dvh` in place of `visualViewport`
  (`web/src/host/viewport.ts` goes).
- **Architecture:** UI §3 (goes), §5 (heights), §6 (`MediaArt`).
- **v1:** none.
- **Done when:** no SDK composition or shell module names Chromium 87; the media and video
  tests pass; Playwright passes with baselines changed only where a shape changed.

### 37d4. UI: AI Elements from the registry
- **Build:** the chat's elements in `web/src/chat/elements/` go back to AI Elements'
  registry code, adapted to the `agent` channel as §9 says. PromptInput's textarea grows by
  `field-sizing` in place of script; the registry's Textarea already has
  `field-sizing-content`. `web/scripts/no-tv.test.ts` drops its `chat/elements/` exception.
- **Architecture:** UI §9.
- **v1:** none.
- **Done when:** no chat element names Tailwind 3 or Chromium 87; the chat's tests pass;
  Playwright passes with the chat's baselines changed only where the registry's look
  changed.

## Plugin styling and news (slices 38–39f)

U5 made plugin UIs unstyled: SDK props only, and an SDK component for every look a plugin
needs. That is too strict: a one-off look belongs to its plugin. Slice 38 lets a plugin
style its own components with the shell's Tailwind classes and with CSS of its own. The
news plugin then shows headlines from groups of RSS and Atom feeds: a card per group and
one page.

### 38. UI: plugins style their own components
- **Build:** a plugin styles its own elements with the shell's Tailwind classes and may
  import CSS files of its own (`*.module.css` for scoped classes). The shell's Tailwind
  entry names `plugins/*/ui/src` and `hub/src/shelter/*/ui/src`, tests left out, so a
  plugin's classes are in the shell's one sheet, in Tailwind's order. `pluginUi()` drops
  `noStyling` and runs no Tailwind; the plugin's own CSS files become its sheet, which the
  manifest lists and the loader already adds. A plugin with no CSS files emits no sheet. The
  SDK exports `cn`; `Stack`, `Inline`, `Grid` and `Text` take `className`, merged last.
  `check-styling.mjs` allows stylesheets under a plugin UI's `ui/src/` and refuses in them a
  selector that does not start with its own class (`<plugin>-…` in a plain sheet), hex, px and at-rules but media, supports,
  container and keyframes; its icon checks (U10) stay. The rule's comments in
  `web/sdk/vite.ts`, `components/index.ts` and `layout.tsx` change with it.
  - **Changed in the slice:** the first design gave each plugin a Tailwind sheet of its own.
    A plugin's copy of a shell utility then loaded after the shell's sheet and beat its
    variants (lgtv's `.hidden` over the sidebar's `md:flex`), so plugin classes moved into
    the shell's sheet.
- **Architecture:** §5.4 (`ui.css` is the plugin's own CSS); UI U4 (plugin sheets), U5 (a
  plugin styles its own components with the shell's tokens; a look several plugins share
  goes into the SDK), §4 (the entry scans plugin sources), §6 (the `className` rule, the
  layout compositions), §7 (Styling, Growing the SDK).
- **v1:** none.
- **Done when:** `vite.test.ts` builds a fixture plugin whose own CSS module and plain sheet
  reach the manifest's sheet with no Tailwind in it, and builds one with Tailwind classes
  and no CSS to no sheet; a test shows the shell's Tailwind entry scans every plugin UI's
  sources but its tests; layout tests show a `className` winning over the component's own
  class; the styling check accepts a plugin stylesheet of its own classes, refuses element
  selectors, hex, px and Tailwind at-rules in one, and still refuses `<svg>` and lucide;
  every plugin UI builds with no sheet; Playwright passes with no baseline changed.

### 39a. News: groups of feeds
- **Build:** `plugins/news` (`shelter-news`, plugin id `news`). Settings: `groups`, a list
  of `{name, feeds: list[{url: HttpUrl, name: str | None}]}` with at least one feed each and
  names unique by their slug; `poll_seconds` (default 900, 300–86400); `max_items` per group
  (default 30, 5–100). A `news.feed` entity per group, its local id the name's slug, visible
  to guests. Its value is `items: list[Article]`, newest first, and the flat fields `count`,
  `latest_title` and `latest_at`, set from `items` as `k8s.alerts` sets its counts. An
  `Article` is `id` (the entry's guid, else its link), `title`, `link`, `source` (the feed's
  `name`, else its own title), `published` (`Timestamp | None`), `summary` and `image`.
  `parse.py` wraps `feedparser` behind typed records, so its untyped API stays in one
  module. The summary is plain text from the sanitised HTML, cut to 300 characters. The
  image is the entry's `media:thumbnail`, an image `media:content` or an image enclosure.
  Only `http` and `https` links and images pass; an `http` image becomes `https`, since a
  hub served over HTTPS would show it as mixed content. A link is normalised before it is
  compared: no fragment, no `utm_*`, `fbclid` or `gclid` parameters, a lower-case host. A
  poll fetches every feed in a `TaskGroup`, each under `asyncio.timeout`, with
  `If-None-Match` and `If-Modified-Since` from the last answer and a generic `User-Agent`
  (`Shelter/<version> (feed reader)`). The body is read as a stream and refused past 5 MB. A
  feed that answers `429` or `503` with `Retry-After` is not fetched again until then; until
  then it keeps its entries and shows in health. `self.store` keeps each feed's validators
  with its parsed entries, so a `304` after a restart still has entries, and the time each
  entry was first seen. `published` is clamped to the fetch time; an undated entry takes the
  time it was first seen. A group's items are its feeds' entries, one per normalised link:
  first each feed's newest three, then the rest newest first, all of it sorted by date and
  cut to `max_items`. A feed that fails keeps its last entries and shows in `health()` ("2
  of 9 feeds fail: …"); a start where every feed fails fails. One page, `news` ("News",
  `newspaper`, for guests), lists the groups' entities. `news.refresh` (owner) polls at
  once. `guidance` tells the agent to read a group's headlines with its `state` tool.
- **Architecture:** none: a plugin on the basic tier.
- **v1:** none.
- **Done when:** parse tests read RSS 2.0, Atom and RDF fixtures into articles, take their
  images, strip HTML from summaries and drop `javascript:` links; hub tests against an HTTP
  double fill each group's entity, merge and cut items, keep a quiet feed's newest three
  beside a busy one, name a source by its feed's `name`, count a link with tracking
  parameters once, clamp a future date, date an undated entry by when it was first seen,
  send the stored validators and keep a feed's entries on `304` across a restart, wait out a
  `Retry-After`, refuse a body past 5 MB, send the `User-Agent`, keep the other feeds when
  one fails and report it in health, and fail the start when every feed fails; the settings
  refuse two groups with one slug.

### 39b. News UI: the page and the group cards
- **Build:** `plugins/news/ui`. `news.feed` sizes `min [2, 2]`, `default [4, 4]`,
  `max [8, 8]`; icon `Newspaper`. The card lists as many headlines as its height holds,
  each a link to the article with its source and age; from four cells wide a row shows the
  article's image. The detail lists the group's every item. The page has a tab per group
  and "All", the groups' items merged newest first; a row shows the image, title, source,
  age and the summary cut to two lines. Links open in a new tab (`noopener noreferrer`).
  Images load lazily with `referrerPolicy="no-referrer"`, and one that fails to load is
  not shown. Styled with Tailwind classes in the plugin (slice 38). Labels in English and
  Greek. `PageIcon` draws `newspaper`.
  - **Changed in the slice:** real feeds hide their pictures elsewhere, so `parse.py` also
    takes a `media:content` with no medium or type whose path is an image (The Guardian)
    and, last, the first `<img>` of the entry's HTML (ERT).
- **Architecture:** none.
- **v1:** none.
- **Done when:** UI tests show more rows on a taller card, images only from four cells
  wide, a tab per group and "All" in date order, links with `noopener noreferrer`, and no
  image after a load error; Playwright covers the page and a card at phone and desktop
  sizes.

### 39c. News: cleaner rows, read and new
Live feeds showed what the fixtures hid: rows jump sideways where a picture is missing, The
Guardian's pictures come at 140 px, and many summaries are noise.
- **Build:** `parse.py` takes the widest picture a feed lists (`media:thumbnail` and image
  `media:content` with a `width`) up to 1024 px, else the narrowest. A summary is dropped
  when links make up a third of it (Hacker News' "Article URL: …"), loses a title it starts
  with or ends with before at most the feed's name (Ναυτεμπορική repeats both), matched on
  word boundaries, and is dropped when what is left is under 20 characters. The cache
  records the parser's version; a start with an older one drops the stored validators, so
  the next poll parses every feed again and keeps each entry's first-seen time. `Article`
  gains `first_seen`. The UI gives every row a picture slot: without a picture, or when it
  fails to load, a tile with the source's initial on one of the five chart tokens, chosen by
  the source's name. Each device keeps, in `localStorage`, the links it opened and, per
  group, the newest `first_seen` it has shown (hub time, so clocks do not matter). An opened
  headline is dimmed. An item first seen after the group's last showing has a dot, and the
  card says how many are new. Showing a group on the page or in the detail records the
  showing; the dots stay until the person leaves.
- **Architecture:** none.
- **v1:** none.
- **Done when:** parse tests take the widest picture up to 1024 px, drop a link-heavy
  summary, cut one at the repeated title, and drop one that only repeats it; a hub test
  shows a start with an older parser version sends no validators and keeps the entries'
  first-seen times; UI tests show the initial tile for a missing and a failed picture, a
  dimmed headline after it is opened, dots and the card's count for items first seen
  after the last showing, and none once the group was shown; Playwright covers the page
  and a card with new and opened items.

### 39d. News: the desktop layout and freshness
- **Build:** from `lg` the page leads with the newest item that has a picture, large, then
  the rest as a grid of two or three columns (picture on top, title, source and age); a
  phone keeps the list, at a readable width. The page shows when its groups were last
  updated and, for the owner, a refresh button (`news.refresh`). A group whose feeds all
  fail says so on its card and its tab, from the connection's health, in place of "No
  headlines yet".
- **Architecture:** none.
- **v1:** none.
- **Done when:** UI tests show the lead and the grid from `lg` and the list below it, the
  update time, the refresh button for the owner only, and a failing group's message;
  Playwright covers the page at phone and desktop sizes.

### 39e. News: a source filter and feed discovery
- **Build:** a group's tab shows a chip per source; choosing chips narrows the list. The
  settings form takes a site address (`ertnews.gr`) in place of a feed's URL: the hub
  reads the page's `<link rel="alternate">` feeds and stores the first RSS or Atom one.
  Check that the settings form edits a list of groups, each with a list of feeds, and
  fix it where it does not.
- **Architecture:** §4.1 if discovery needs a settings hook.
- **v1:** none.
- **Done when:** UI tests narrow a group by its sources' chips; hub tests find a feed from a
  site's HTML and refuse a site with none; Playwright covers the settings form with two
  groups.

### 39f. News: a headline's sheet
Read the gist first, then open the article if it is worth it. The gist is the feed's own
summary; an LLM summary of the article would need the hub's LLM for plugins.
- **Build:** a plain click on a headline (card, page, detail) opens a sheet, the SDK's
  `ResponsiveDialog`: the title, its source and age, the picture or the source's tile, the
  summary in full, and "Read the article", a link that looks like the main button and
  opens the article in a new tab (`noopener noreferrer`). A click with a modifier key or
  the middle button opens the article as before. Opening the sheet marks the headline
  read. "Previous" and "Next", and the arrow keys, step through the list the headline came
  from, up to its ends. The hub keeps summaries up to 800 characters; rows still show two
  lines. The link takes the focus on open: `ResponsiveDialog` gains `initialFocus`, since
  Radix passes links over and would focus Previous, whose tooltip covers the summary.
- **Architecture:** none.
- **v1:** none.
- **Done when:** UI tests open the sheet with the summary and the link on a click, not on a
  ctrl-click; mark the headline read; step with the buttons and the arrow keys and stop at
  the ends; a parse test keeps an 800-character summary; Playwright covers the sheet at
  phone and desktop sizes.

## Every stream through the hub (slices 40a–40d)

A film plays on the TV, not on a phone or a laptop. The web shell becomes a screen too: an
open web client is a `media_player`, so the picker offers "This device" next to the TV, and
the mini-player, progress to Jellyfin, control from another device and the agent work as
they do for the TV. Every stream takes one path: the hub decides who gets it and hands out
its address, a `Stream` describes it, and in the web one component plays it.

- **Films go through the hub, the TV's too.** Jellyfin's URL carries its API key and is
  plain `http` on the LAN, which a page served over HTTPS refuses as mixed content. With the
  hub relaying every film, no client holds the key, and `stream_url` goes. Cameras already
  go through the hub's `/api/video/` routes; WebRTC's picture then flows from go2rtc to the
  browser directly.
- **Two entry points, one path.** `media.play` (an item) and `screen.watch` (a camera) stay
  apart, since `media.play` is Spotify's contract too; both load a `Stream` on the player
  the same way.
- **A camera on a card or a page is not a player.** It plays inline through the SDK's
  player, with no entity and no hub round trip; a dashboard may show several at once.
- **The TV app keeps its own copy of the player** (Chromium 87, no SDK: slice 37a). It plays
  the same `Stream` over the same channel.

The prototype on branch `proto/stream-relay` (974d1e0) relayed films through the hub and
measured it, on a Ryzen 7 7700, as a share of one core: two 40 Mbit/s films 0.9% over the
LAN and 1.4% over the tailnet's HTTPS; one film flat out 660 Mbit/s at 34%; the webcam's
libx264 encode about 10%, shared by its viewers. Scaled by single-core speed, a Pi 5 would
spend about 5% on two films and 40% on the camera; a Pi 4 encodes the camera in hardware.
Not measured: the network card and WireGuard, since the client ran on the hub's machine.

### 40a. Media: films through the hub
- **Build:** a hub-only `Source.relay(source, path, query, headers) -> Relayed` (status,
  headers, an async iterator of bytes, and `close`), refused by default as `stream` is. The
  kernel serves `GET /api/media/<source>/stream/<path>` to whoever may see the source, as
  the image route does. It passes `Range`, `If-Range` and `Accept` on, and `Content-Type`,
  `Content-Length`, `Content-Range`, `Accept-Ranges` and `Cache-Control` back. It streams
  the body without holding it and closes the upstream response when the client goes.
  `asyncio.timeout` bounds the wait for the headers and for each chunk, not the whole body.
  Jellyfin gives every player URLs under that route with no `ApiKey`: the file, the HLS
  playlists and segments, and external subtitles. Its `relay` serves only `videos/…` paths,
  in any case (Jellyfin writes transcode URLs lower-case). It adds the key, and drops
  `ApiKey` and `api_key` from the URIs of a playlist it passes on. `JellyfinSettings.stream_url`
  goes; a stored value is ignored. The TV app plays the relayed URLs from the hub's origin.
  The prototype's load script moves to `hub/scripts/bench_streams.py`, to run again on the
  hub's machine: two films and the camera at once, the CPU of the hub, `tailscaled`, go2rtc
  and ffmpeg.
  - **Changed in the slice:** the relay sends the plugin's session in its `Authorization`
    header, not `ApiKey`, so the key is in no URL, upstream either; it asks for
    `Accept-Encoding: identity`, so a passed-on length stays true. A path with an empty,
    `.` or `..` segment is refused, since httpx would resolve `videos/../Users`, and so is
    one with `%` or `\`, which Jellyfin would decode again. The kernel, not only the
    source, keeps the headers to the five listed, adds `nosniff`, and refuses a page, an SVG
    or a script: the bytes are served from the hub's origin.
- **Architecture:** §4.4 (the hub-only `relay`, URLs as hub paths), §5.4 (HTTP: the stream
  route), §5.7 (the rule: the hub hands out every stream's address).
- **v1:** none.
- **Done when:** kernel tests against a source double relay a byte range with its headers,
  refuse a guest a source it may not see, and close the upstream body when the client
  goes; Jellyfin tests against an HTTP double give URLs with no key for direct play, a
  transcode and a subtitle, add the key upstream, refuse a path outside `videos/`, and strip
  the key from a master and a media playlist; a film still plays on the TV from the phone,
  with its progress reaching Jellyfin.

### 40b. Screen: a web client is a player
- **Build:** `hello` gains `kind: "tv" | "web"` (default `tv`, so the TV app is unchanged).
  A `web` client is never matched to a TV: it is always its own player, named after the
  client (the `_own` path that `allow_any` uses today), with the `browser` profile. A web
  player is removed, not left offline, once its client has been gone 30 s, so a reload
  keeps it and a closed tab does not stay in the pickers. `{player}` tells the client which
  entity it is. A `play` the browser blocks for want of a tap is answered as done with the
  player `paused`; the client shows a play button. `screen.watch` plays a camera on a web
  player as on the TV.
- **Architecture:** §6.3 (`hello.kind`, web players, how long they stay).
- **v1:** none.
- **Done when:** screen tests with a fake web client make it a player even at a TV's
  address, ask the source with the `browser` profile, keep the player across a reconnect
  within 30 s and remove it after, and report a blocked play as paused; the TV's tests pass
  unchanged.

### 40c. SDK: one player for every stream
- **Build:** `StreamPlayer` in the SDK plays any `Stream` into one `<video>`. One interface
  outside: the stream, the events (state, position, duration, error) and a handle (play,
  pause, seek). Two engines inside, behind one small interface: the file engine (a file;
  HLS natively where the browser can, else `hls.js`, loaded only for a transcode;
  subtitles as `<track>`s) and the live engine (`media/stream.ts` as it is: WebRTC, then
  MSE, then MJPEG, remembered for the session, running only while on screen and the page
  is visible). `liveStream(entity)` makes a camera's `live` `Stream`. `VideoView` is rebuilt
  on `StreamPlayer` with the same look and props.
- **Architecture:** UI §6 (`StreamPlayer`, `VideoView`), §10 (playing a stream).
- **v1:** none.
- **Done when:** SDK tests play a file, an HLS transcode natively and through `hls.js`, and
  a camera through each live method with its fallback; `VideoView`'s tests pass unchanged;
  Playwright shows the webcam's card and page with no baseline changed.

### 40d. Web: the player
- **Build:** the shell opens the `screen` channel with `hello {profile: "browser", kind:
  "web"}` and keeps it open while the app runs; port `webos/app/src/screen.ts` to
  `web/src/player/`. The player covers the whole app while something plays, on
  `StreamPlayer`: title, `SeekBar`, play and pause, back and forward 10 s, audio and
  subtitle choice, full screen and close. Close stops. Keys: space pauses, arrows seek, Esc
  closes. The Media Session API gives the lock screen the title, art, play, pause and seek.
  The SDK learns this client's player from the host (`useOwnPlayer()`): `PlayerPicker`
  names it "This device" and lists it first; `ItemView`'s Play, when it plays here, unlocks
  the shell's `<video>` within the tap (iOS refuses `play()` outside one), then calls
  `media.play`. `VideoView`'s "Play on TV" becomes "Play on…" and its picker leaves this
  device out, since the picture already plays inline. Labels in English and Greek.
  - **Changed in the slice:** no unlocking of the `<video>` within the tap. iOS grants sound
    per element, and `StreamPlayer` makes one per stream; keeping one element for every
    stream is a change to `StreamPlayer` that could not be tried on an iPhone here. A start
    the browser blocks shows a large play button, and one more tap starts it.
- **Architecture:** §6.3 (the web client on the channel); UI §6 (`PlayerPicker`,
  `VideoView`), §8 (the player in the shell).
- **v1:** none.
- **Done when:** web tests cover the channel's hello on each new socket, a `play` that
  loads, plays and reports, a blocked play that shows the play button, seek, track changes,
  stop on close, a live camera, and "This device" first in the picker; Playwright covers
  the player at phone and desktop sizes; a film picked on the phone plays on the phone and
  its progress reaches Jellyfin, the laptop pauses it, and the desk camera plays on the
  laptop from the phone.

### 41. Webcam: watch through the player
The web app had two ways to watch a camera: `VideoView` with its own sound, full screen and
"Play on…", and the player (40d). Watching goes through the player alone; `VideoView` only
shows the picture where it sits.
- **Build:** `VideoView` is the picture: live (`StreamPlayer`, muted, the LIVE badge, the
  failure note with "Try again") or a still renewed every 30 s. A click on it (or Enter)
  plays the camera on this device (`screen.watch` with `useOwnPlayer()`), so the player
  opens; with no player of its own it is no button. Its sound and full-screen buttons, its
  full-screen copy over the app, the iPhone's player and "Play on…" go; `Frame` loses
  `full`. The player gets "Play on…" in its top bar: a `PlayerPicker` over the other players
  that can play what plays here (the screens for a camera, the source's players for an
  item), this device left out; picking one plays it there (`screen.watch`, or `media.play`
  from where it was) and closes the player here. The webcam plugin has no page: `pages()`,
  `CameraPage` and the shell's `camera` page icon go; its detail keeps the picture, the
  camera's status and "Take a photo".
- **Architecture:** §6.3 (a play waits for the screen's queued events); UI §6 (`VideoView`,
  `PlayerPicker`), §8.6 (the player's "Play on…").
- **v1:** none.
- **Done when:** SDK tests show `VideoView` with no sound, full-screen or "Play on…" button,
  a click that calls `screen.watch` on this device's player, and no button without one;
  web tests show "Play on…" in the player listing the other screens and sending a camera
  and a film there, then closing; webcam tests show no page; Playwright opens the player
  from the camera's card.
  - **Changed in the slice:** the review found three faults. The player opened under a
    modal detail, so it now closes the detail as it opens. Its keys acted inside the "Play
    on…" popover, so they leave other dialogs alone. And a resume elsewhere raced the stop
    here: a play on a screen now waits until the screen's queued events and progress have
    gone out (§6.3), and a hub test sends the stop and the play over one socket.

### 42. Agent: every tool from the start
`load_tools` hid each plugin's own operations until the model loaded the plugin, with only
its name in the prompt. A camera never reached the TV: `screen.watch` sat behind "screen",
and its guidance showed only once loaded. Each load also changed the tools and the prompt,
so the next round missed the cache.
- **Build:** a run gets every operation its role may call (`Toolset.tools`); `load_tools`,
  the core set and `Run.loaded` go. The system prompt lists each running plugin with its
  `guidance`, and a rule names `show` and `screen_watch` for a camera. The webcam's
  guidance no longer says to `show` it only.
- **Architecture:** D19, §5.8.
- **v1:** none.
- **Done when:** hub tests show a plugin's own tool and guidance in the first round, the
  same tools and system prompt in a later round, and a guest without an owner-only tool.

## Forms from the hub (slices 42a–42f)

A connection's settings and a step's arguments are forms that the SDK reads from JSON Schema
in the browser (slice 26). The reader gives every field of today's plugins an input, but it
stops short of the rest of what pydantic can say, and some of what it does is wrong:

- A union, a map, a tuple, a list of choices and a number enum become a JSON text box. A
  recursive model overflows the stack, and the page fails.
- A `default_factory` default is not in the schema, and an empty list always means "the
  default", so Kubernetes' `ignore_alerts` cannot be emptied.
- An optional secret cannot be cleared, so an LG TV cannot pair again.
- A hub error is one toast, not a message on its field.
- Suggestions come for top-level fields only, all before the form opens.
- Nested data is drawn as boxes in boxes.

The hub now compiles a model's schema into a small, closed form spec, and the SDK draws the
spec with one module per node kind. Each slice moves its part of this design into
`docs/architecture.md` or `docs/ui.md` in the commit that changes the code.

**The hub compiles, the SDK draws.**
- `FormJsonSchema`, a pydantic `GenerateJsonSchema`, generates the schema of a settings
  model and of an operation's arguments. Its `get_default_value` calls a `default_factory`
  that takes no data, so the form shows the real default. Its `field_title_should_be_set`
  is false, so only an explicit `title` reaches the form. The markers (below) add
  `x-shelter-*` keys.
- `compile_form(schema) -> FormSpec` (`hub/src/shelter/forms/`) turns that schema into a
  tree of nodes. A shape it does not know becomes a `json` node for that part only, with its
  subschema. If the compiler fails, the root becomes one `json` node and the hub logs why:
  the form always opens.
- `FormSpec` is a wire model, so typegen gives the SDK a discriminated union. The SDK's
  registry of kinds is a mapped type over `kind`: a kind without a module does not compile.
- The agent keeps plain JSON Schema. U12 changes: zod schemas come from the form spec.

**Nodes.** Every node has `label`, `help` and `nullable`. `FormSpec` is `root` (an object
node) and `defs` (named nodes, for recursive models).

| Kind | Holds |
|---|---|
| `text` | `format` (plain, multiline, code, url, email, ip, path, date, time, datetime, duration), lengths, `pattern`, `suggest` |
| `number` | `integer`, bounds (inclusive and exclusive), `multiple_of`, `unit` |
| `boolean` | nothing more |
| `choice` | `options`: a value (string, number or boolean) and a label |
| `secret` | `multiline`, `managed` |
| `object` | `fields`: slots |
| `list` | `item`, `min_items`, `max_items`, `unique` |
| `tuple` | `items` |
| `map` | `key` (a text node), `value` |
| `union` | `tag` (the discriminator, or none), `variants`: a tag value, a label and a node |
| `ref` | `name`, into `defs`: a recursive model compiles once |
| `const` | `value`: not shown, sent when its slot has a value (stored, or required) |
| `json` | `schema`, `reason`: the fallback |

A slot is a field of an object: `name` (the wire key, the alias), `node`, `required`,
`default` (absent, or a value, which may be null), `group` (a title, and whether it starts
collapsed) and `placeholder` (the first of `examples`).

**Compile rules.**

| Python | Node | Drawn as |
|---|---|---|
| `str` | text | an input; a combobox with `suggest` |
| `str` with `Multiline()` | text, multiline or code | a textarea that grows, monospace for code |
| `HttpUrl`, `IPv4Address`, `EmailStr`, `Path`, `date`, `timedelta` | text with a `format` | an input of that type, checked in the browser |
| `int`, `float` | number | an input with the unit inside and the range under it |
| `bool` | boolean | a switch; `bool \| None` is Default, On or Off |
| `Literal`, `Enum` (several values) | choice | a toggle group up to 4 options, a Select up to 15, a searchable Combobox above |
| `Literal` (one value) | const | nothing |
| `Secret[str]` | secret | its state, with Replace and Clear |
| a model | object | its fields (layout below) |
| `list[str \| int \| float]`, `set[...]` | list of text or number | a chips input |
| `list[Literal]` | list of choice | a checkbox group, or a multi-select Combobox when long |
| `list[Model]` | list of object | rows (layout below) |
| `tuple[...]` | tuple | its inputs in one row |
| `dict[str, X]` | map | key and value rows |
| `A \| B` with a discriminator | union with a tag | a toggle group or a Select, then the variant's fields; each variant keeps its draft |
| `A \| B` models, no discriminator | union without a tag | the same; a stored value picks the variant whose keys it has |
| `int \| str` | union of plain values | one input; each member is tried in declared order |
| `X \| None` | X, `nullable` | the slot's states (below) |
| a model that holds itself | ref | one screen per level |
| anything else | json | the fallback |

**Field states.** The slot owns whether a value is there; a kind owns only the value.
- `unset`: the default applies. It shows faded, with a "Default" badge. An edit makes it a
  value, and reset makes it unset again. An unset field is not sent, so it follows the
  plugin's default when a later version changes it. An empty list is a value, not unset.
- `null` for a nullable field, `value` otherwise.
- A secret's draft is keep, set (typed text) or clear (`null`, for a nullable secret). The
  hub already keeps a secret that is left out and clears one sent as `null`.
- A `Managed()` field (an OAuth refresh token, a TV's pairing key) shows whether it is set
  and offers Clear. Nobody types it.
- A stored key that the schema lacks shows in a notice ("Removed on save: …") and is not
  sent.

**Fallbacks.** The person can always see every stored value and finish the form:
1. A shape the compiler does not know is a `json` node for that part only.
2. A stored value that its kind cannot hold (a plugin changed a field's type) opens that
   field as JSON, with the value and a note. It is not reset.
3. Every compound kind (object, list, map, union, tuple) has "Edit as JSON" in its menu.
   Going back to the widgets works when the JSON fits; otherwise the field stays JSON.
4. The JSON editor is monospace, with a Format button and parse errors by line and column.
   Its placeholder is a skeleton of the required keys from the subschema.
5. The browser checks part of the rules, the hub checks all of them. Every hub error lands
   on a field, or in the form's alert when its path is unknown.

**Errors.**
- `InvalidArguments` carries `issues`: `loc`, `type`, `message` and `ctx`, from pydantic's
  `errors()`. `ErrorOut.issues` sends them.
- The SDK's `locate(spec, loc)` turns a loc into a form path: it skips a tagged union's tag,
  turns a map key into its row and follows refs. A model validator's error lands on its
  object (a list row, a section), or in the form's alert at the root.
- Messages come from pydantic's `type` and `ctx` through SDK i18n keys (`string_too_short`
  gives `form.minLength`). A plugin's own `ValueError` shows as written.
- A failed save focuses the first error and opens what hides it: a collapsed group, a list
  item's screen, a union variant.

**Layout: no box in a box.**
1. A screen edits the fields of one object. The dialog's first screen is the root. A nested
   item opens as the next screen in the same `ResponsiveDialog` (`size="fixed"`, with
   `scrollKey`), with a back button and the item's name as its title.
2. The one bordered box is a `List` of text rows. Inputs never sit in a bordered box, and no
   box holds another.
3. Groups are headings and spacing, with a `Separator` between them. A collapsed group is a
   heading row that opens in place; closed, it shows how many of its fields changed or are
   wrong.
4. One column at every width.

| Shape | Drawn as |
|---|---|
| a model of plain values | its fields in place, under a small heading |
| a model with lists or models in it | one row that opens its screen |
| a list of plain values | a chips input |
| a list of small models (two plain fields or fewer) | rows of inputs with a remove button: side by side from `md`, stacked on a phone |
| a list of larger models | a `List`: a title, a summary line, an error count and a chevron; its last row adds one |
| a map | key and value rows, as small models |
| a union | a toggle group above the fields; the fields follow it |
| a recursive model | one screen per level |

- A list item's title is its first required text field (`id`, `name`, `url`), else "Item 3".
  Its summary line is the next one or two plain values. The menu on its screen moves it up
  or down, duplicates it or removes it. Save stays in the footer of every screen and saves
  the whole form; going back keeps the draft.
- A field is its label (with a dot and a reset button when changed), its control, then one
  muted line with the help and the limits ("10–600 s · default 10"). An error replaces that
  line. A switch sits at the right of its row. A secret is one line: "Password · Saved
  [Replace]"; a managed one is "Account · Connected [Disconnect]".
- Sections: fields without a group come first, in declared order; then groups, in the order
  of their first field; collapsed groups last.
- Labels: the `title`, else the name in sentence case with acronyms kept (`ca_cert` gives
  "CA cert"; id, url, ip, mac, api and fps upper case). Help: the field's `description`; a
  model's docstring for its section or list; the settings class's docstring at the top of
  the form.

**Markers for plugins** (`shelter_core.forms`). All are optional. A widget follows from the
type; no plugin names one.
- `Group(title, collapsed=False)` puts a field in a section. `ADVANCED = Group("Advanced",
  collapsed=True)` is the shared one. A field is in one group only.
- `Multiline(code=False)`, `Unit(symbol)`, and `Labels({value: label})` for a choice.
- `Suggest(source)`: the plugin suggests values, from `Plugin(suggest={source: fn})`.
- `Managed()`: a top-level field that the plugin's own flow sets.

**Suggestions on demand.** `Plugin(suggest=...)` replaces `suggestions=`. A source is
`async (SuggestRequest(path, draft)) -> Sequence[Suggestion(value, label, detail)]`.
`connections.suggest` runs it when a combobox opens, with what is typed so far and, for a
stored connection, its secrets filled in; within 3 s, else there are no suggestions.

**Order.** 42a and 42b do not depend on each other. 42c needs both. 42d and 42e need 42c and
do not depend on each other. 42f comes last. 42a2 needs 42a1. 42c1, 42c2 and 42c3 come in
that order, and so do 42d1, 42d2 and 42d3.

### 42a. Core and kernel: the form spec
- **Build:** `shelter_core.forms` with the markers (`Group`, `ADVANCED`, `Multiline`,
  `Unit`, `Labels`, `Suggest`, `Managed`), each adding its `x-shelter-*` key through
  `__get_pydantic_json_schema__`. `Settings` refuses `Managed` below the top level, as it
  refuses a nested `Secret`. `hub/src/shelter/forms/`: `FormJsonSchema`, the spec's wire
  models, and `compile_form` with every rule, the fallbacks and the label rule above.
  `connections.plugins` gives `form` beside `settings`, and `StepOperation` gives `form`
  beside `args` (both old fields go in 42c). typegen exports the spec. `make typegen` also
  writes `web/sdk/src/forms/corpus.gen.json`: the spec and valid stored values of every
  shipped plugin's settings and of a set of edge-case models kept with the hub's tests;
  `make check` fails when it is out of date.
- **Architecture:** §4.1 (the markers, the form spec), §5.4 (`connections.plugins`).
- **v1:** none.
- **Done when:** hub tests compile every shipped plugin's settings and every operation's
  arguments with no `json` node; the edge-case models give a union with a tag, a union
  without one, a union of plain values, a map, a tuple, a list of choices, a choice from an
  `IntEnum`, a const, and a ref with its def for a recursive model; a `default_factory`
  default is in the spec and pydantic's own titles are not; each marker reaches its node or
  slot; an unknown shape gives a `json` node with its subschema; a compiler failure gives a
  root `json` node; every corpus value validates against its model.

Split into 42a1 and 42a2: the markers, a compiler of thirteen kinds with every rule and
fallback, its edge-case models and their tests come to some 1100 lines; the wire fields,
typegen and the corpus add some 300 more. The compiler stands alone, so the wire follows it.

### 42a1. Core and kernel: the form compiler
- **Build:** `shelter_core.forms` with the markers (`Group`, `ADVANCED`, `Multiline`,
  `Unit`, `Labels`, `Suggest`, `Managed`), each adding its `x-shelter-*` key through
  `__get_pydantic_json_schema__`. `Settings` refuses `Managed` below the top level, as it
  refuses a nested `Secret`. `hub/src/shelter/forms/`: `FormJsonSchema`, the spec's wire
  models, and `compile_form` with every rule, the fallbacks and the label rule above. The
  edge-case models live with the hub's tests, each with valid stored values, for 42a2's
  corpus.
  - **Changed in the slice:** `Settings` also refuses `Managed` on a field that is not a
    `Secret`, and now reads `Annotated[Secret[str], …] | None` as a secret (it refused it as
    nested). A union of choices and consts is one choice (streams' `Encoder |
    Literal["auto"]`). A `json` node's `reason` is a code for i18n: `unknown`, `any` (a
    value of any JSON) or `failed`; its subschema carries the `$defs` it refers to. A slot's
    `default` is `{value}` or null, since the hub sends every field. A field is labelled by
    its own title, never its model's. An operation shown in forms (`ui=True`) has no `json`
    node; `automation.save` (`ui=False`) has `any` ones at a step's `args` values.
    `form_of(model)` generates and compiles in one call. The edge-case models are
    `hub/tests/form_cases.py` (`CASES`, importable as `form_cases`).
- **Architecture:** §4.1 (the markers, the form spec).
- **v1:** none.
- **Done when:** hub tests compile every shipped plugin's settings and every operation's
  arguments through `FormJsonSchema` with no `json` node; the edge-case models give a union
  with a tag, a union without one, a union of plain values, a map, a tuple, a list of
  choices, a choice from an `IntEnum`, a const, and a ref with its def for a recursive
  model; a `default_factory` default is in the spec and pydantic's own titles are not; each
  marker reaches its node or slot; `Settings` refuses a nested `Managed`; an unknown shape
  gives a `json` node with its subschema; a compiler failure gives a root `json` node.

### 42a2. Kernel: the form on the wire
- **Build:** `connections.plugins` gives `form` beside `settings`, and `StepOperation`
  gives `form` beside `args` (both old fields go in 42c); a step's form keeps the entity and
  connection choices that `Catalog.schema` adds. typegen exports the spec. `make typegen`
  also writes `web/sdk/src/forms/corpus.gen.json`: the spec and valid stored values of every
  shipped plugin's settings and of 42a1's edge-case models; `make check` fails when it is
  out of date.
  - **Changed in the slice:** a step's form comes from `catalog.schema(op,
    generator=FormJsonSchema)`: `OperationSpec.json_schema` and `Catalog.schema` take an
    optional `generator` (core's public API, §4.3). An enum the catalog fills carries
    `x-shelter-choice`, so one entity is still a choice (not a const) and none is an empty
    choice (not JSON). The edge-case models moved from `hub/tests/form_cases.py` to
    `shelter.forms.cases`, so `shelter typegen` imports them; the shipped plugins' stored
    values (secrets included) are `SHIPPED_VALUES` in `shelter.forms.corpus`. The corpus is
    `{description, plugins: {id: {form, values}}, cases: {model name: {form, values}}}`.
    A node is `FormNode` in TypeScript, not `Node`, the DOM's global.
    `typegen.mjs` writes a `.json` path as it is; its `render` and `stalePaths` are tested
    in Vitest. `connections.plugins` compiles each form once, at start. The web's fixtures of
    `PluginOut` and `StepOperation` carry an empty form until 42c reads it.
- **Architecture:** §5.4 (`connections.plugins`, `StepOperation`).
- **v1:** none.
- **Done when:** kernel tests: `connections.plugins` gives each plugin's form; a step
  operation's form has its entities as choice options; the generated SDK types hold
  `FormSpec` with its kinds as a discriminated union; the corpus holds every shipped plugin
  and every edge-case model; every corpus value validates against its model; typegen's
  check fails on a stale corpus.

### 42b. Kernel: errors by field
- **Build:** `InvalidArguments(message, issues=())` in `shelter-core`. An `Issue` is a `loc`
  (names and indexes), pydantic's `type`, its `message`, and its `ctx` as JSON (an exception
  in `ctx` becomes its text). `ErrorOut` gains `issues`, empty for every other error, in
  the kernel's one map. Settings in `connections.add` and `connections.change`, and an
  operation's arguments, fill them from the `ValidationError`. The message stays as it is.
- **Architecture:** §5.2 (errors carry issues), §5.4 (`ErrorOut.issues`).
- **v1:** none.
- **Done when:** kernel tests: settings with a list item whose model validator fails give
  an issue at that item (`outputs.0`); a bad nested value gives its full loc, type and ctx;
  a model validator at the root gives an empty loc; an operation's bad argument gives its
  issue; any other refusal gives none; the messages are unchanged.

### 42c. SDK: forms from the spec
- **Build:** `web/sdk/src/forms/` rebuilt on `FormSpec`: `SchemaForm({form, stored,
  secretsSet, onSubmit, …})`, the slot with its states, and the kind modules for text,
  number, boolean, choice, secret, const, object (in place), lists of plain values (chips)
  and of choices, and json. Each module is a draft, a zod schema from the draft to JSON,
  and a widget. Groups and `ADVANCED`, the field as laid out above, the stale-key notice,
  and the fallbacks; the kinds 42d builds show as JSON until then. The SDK's call error
  carries `issues`; `locate` and the messages place them on plain paths; a failed save
  focuses the first error and opens its group. The Connections dialogs and the automation
  editor (a step's arguments and a wait) use it; the editor's entity names and its kept
  stored value move from its JSON Schema to the spec's choice options. The JSON Schema
  reader, `PluginOut.settings` and `StepOperation.args` go. Labels in English and Greek.
  `automation.save` passes a step's issues on with the step's place in front of each `loc`
  (42b fills issues for a direct call only; `automation/checks.py` rewraps the error).
  The refusals that `Operations.validate` makes after parsing (a value an entity does not
  offer, a value outside its range) give an issue at that parameter, so they land on its
  field.
- **Architecture:** §5.4 (`PluginOut.form`); UI U12, §8.5 (forms, field states, fallbacks,
  errors).
- **v1:** none.
- **Done when:** SDK tests through `SchemaForm`: each kind's widget, draft and value; unset,
  null and value, with reset; a secret kept, replaced and cleared; a managed secret cleared;
  a stored value that its kind cannot hold opens as JSON and is not lost; the stale-key
  notice; a hub issue on its field and an unknown one in the alert; an error in a collapsed
  group opens it; every corpus value that 42c's kinds cover comes back unchanged through
  draft and save; LG TV's pairing key can be cleared and Kubernetes' `ignore_alerts`
  emptied; a step's bad argument refused by `automation.save` lands on that step's field;
  a value an entity does not offer or outside its range lands on its parameter; the add and
  change dialogs and the step editor work as before.

Split into 42c1, 42c2 and 42c3. The SDK module alone (a slot with its states, ten kind
modules of a draft, a zod schema and a widget each, the field layout, groups, the notices
and the fallbacks) comes to some 1200 lines with its tests; the two consumers, the wire's
old fields and the fake hub's forms add some 500; errors by field (the call error, `locate`,
the messages, focus, and the kernel's two sources of issues) some 600. The module stands
alone, as 42a1's compiler did, so the consumers follow it, and the errors follow both.

### 42c1. SDK: the form spec drawn
- **Build:** `web/sdk/src/forms/` gains `SchemaForm({form, stored, secretsSet, onSubmit,
  …})` on `FormSpec`: the slot with its states (unset, null, value; reset), the kind
  registry (a mapped type over `kind`), and the kind modules for text, number, boolean,
  const, object (in place) and json. Each module is a draft, a zod schema from the draft
  to JSON, and a widget. Every other kind shows as JSON until its slice (secret, choice
  and lists in 42c2; the rest in 42d). The field as laid out above, groups and `ADVANCED`
  (a collapsed group shows how many of its fields changed), the stale-key notice, and the
  fallbacks of a JSON node (Format, a parse error by line and column, a skeleton
  placeholder) and of a stored value its kind cannot hold. The old JSON Schema form stays,
  renamed `JsonSchemaForm`, for the two consumers until 42c2. Labels in English and Greek.
  - **Changed in the slice:** a const is sent when its slot has a value (stored, or
    required as a union's tag), not always: an optional const left out follows its default,
    so a stored value comes back unchanged. A stored const that differs gives the node's
    value. "Changed" (the dot, reset and a collapsed group's count) means the slot has a
    value of its own and a default to go back to. A required nullable field with no stored
    value starts null. Emptying a nullable field gives null, or unset when null is its
    default; `bool | None` is Default, None, On or Off (Default alone when null is the
    default, None alone without a default). A nullable object cannot be set to null in
    place: 42d's screens give it that. A datetime and a duration are text inputs checked by
    pattern: the browser's `datetime-local` drops the zone. A stored date or time that its
    input cannot show (a zone, microseconds) opens as JSON. A form whose root is JSON edits
    the whole value. The stale-key note names nested keys by path (`first.extra`). Slot
    names reach react-hook-form as escaped keys, so a wire key may hold dots, brackets and
    quotes. An object's fields sit in a `FieldSet` under its legend, not a heading, so
    nesting needs no heading levels. `Choices` gains `labelledBy` and `describedBy` for a
    form field. `secretsSet` comes with the secret kind in 42c2. The JSON Schema reader moved
    to `web/sdk/src/forms/jsonschema/`. The corpus test brings back every value, the kinds
    drawn as JSON included.
- **Architecture:** UI U12, §8.5 (forms, field states, fallbacks).
- **v1:** none.
- **Done when:** SDK tests through `SchemaForm`: each of its kinds' widget, draft and
  value; unset, null and value, with reset; an unset field not sent; a stored value that
  its kind cannot hold opens as JSON and is not lost; a JSON node's parse error and Format;
  the stale-key notice; a collapsed group opens and counts its changed fields; every corpus
  value whose kinds 42c1 covers comes back unchanged through draft and save.

### 42c2. SDK: secrets, choices and lists; the forms in use
- **Build:** the kind modules for secret (keep, Replace, Clear; a managed one shows its
  state and Clear; `SchemaForm` takes `secretsSet`), choice (a toggle group up to 4 options,
  a Select up to 15, a searchable Combobox above) and lists of plain values (chips) and of
  choices (a checkbox group, a multi-select Combobox when long). The Connections dialogs and
  the automation editor (a step's arguments and a wait) use `SchemaForm`; the editor's
  entity names and its kept stored value move from its JSON Schema to the spec's choice
  options. The JSON Schema reader (`JsonSchemaForm`, `schemaFields`), `PluginOut.settings`
  and `StepOperation.args` go. The webcam's camera suggestions ride on `PluginOut.settings`:
  they go with it and come back on demand in 42e. The fake hub in `web/e2e/hub.ts` sends
  each plugin's form from the corpus and each step operation's form. Labels in English and
  Greek.
  - **Changed in the slice:** the shared modules grew, without a change of shape: a draft
    may be a list's items or a `SecretDraft` (`held`, and the text typed, null to keep);
    `Kind.layout` sees the draft; a kind's schema may give undefined to leave its slot out
    (a kept secret); `WidgetProps.clear` makes a nullable slot null even when null is its
    default; a kind with `ownState` (the secret) shows no Default badge, dot or reset, and a
    collapsed group counts it only once replaced or cleared; the layout `line` puts a state
    and its buttons at the right of the label's row, named by the label. A held secret is
    "Password · Saved [Replace] [Clear]" with the label on the left; Replace left empty
    keeps it. `Settings` refuses a `Managed` field without a default: nobody types it, so a
    required one could never be saved. A choice's default on the muted line reads as its
    option's label. A list of nullable items, like a list of models, is JSON until 42d; a
    nullable list cannot be set to null in place (an empty list is a value; reset gives the
    default). The step editor passes only the arguments its form has, so no stale-key note
    shows, and adds the rest back on save; an operation that is gone has an empty form.
    `Plugin.suggestions` stays in core, unread, until 42e; the webcam's test calls it
    directly. The forms' test builders moved to `web/sdk/src/forms/fixtures.tsx`. The add
    dialog's plugin and id are shadcn `Field`s, as the form's own. Playwright adds the add
    dialog (Weather, for a choice) beside the change dialog and the step dialog.
- **Architecture:** §4.1 (`suggestions` no longer reach the form), §5.4 (`PluginOut.form`,
  `StepOperation.form` only); UI §8.5.
- **v1:** none.
- **Done when:** SDK tests through `SchemaForm`: each of these kinds' widget, draft and
  value; a secret kept, replaced and cleared; a managed secret cleared; LG TV's pairing key
  can be cleared and Kubernetes' `ignore_alerts` emptied; every corpus value whose kinds
  42c covers comes back unchanged through draft and save; the add and change dialogs and
  the step editor work as before, with an entity's name on its choice and a stored entity
  that is gone kept; Playwright shows the add and change dialogs and the step dialog at
  phone and desktop sizes.

### 42c3. Kernel and SDK: errors on their fields
- **Build:** the SDK's call error carries `issues` (the shell's `CallFailed` moves into
  the SDK). `locate(spec, loc)` and the messages (pydantic's `type` and `ctx` through SDK
  i18n keys; a plugin's own `ValueError` as written) place them on plain paths; an issue
  with an unknown path, or at the root, shows in the form's alert. A failed save focuses
  the first error and opens its group. The Connections dialogs show a refused save in the
  form, not a toast. `automation.save` passes a step's issues on with the step's place in
  front of each `loc` (42b fills issues for a direct call only; `automation/checks.py`
  rewraps the error), and the editor opens that step's dialog with them. The refusals that
  `Operations.validate` makes after parsing (a value an entity does not offer, a value
  outside its range) give an issue at that parameter, so they land on its field. Labels
  in English and Greek.
  - **Changed in the slice:** `CallFailed` is `web/sdk/src/errors.ts`, exported by the SDK.
    `SchemaForm` shows any rejection of `onSubmit`: a `CallFailed`'s issues on their fields,
    and the rest, or the error's message, in an alert ("Not saved") above Save; it also takes
    `issues` to show as it opens (the step dialog). `locate` gives the slots a loc passes
    through: a kind not drawn in place (a list, a map, JSON) takes the rest of the loc
    ("Item 2: …", "0.sink: …"), and a stored value shown as JSON takes the issues inside it.
    A type without an SDK key shows pydantic's message. A value an entity does not offer is
    the hub's own type `not_offered`; one outside its range uses pydantic's
    `greater_than_equal` or `less_than_equal`, from `shelter/limits.py`. An edit removes
    the hub's error on its own field, the fields it holds and the objects that hold it; the
    other fields keep theirs, also when the browser checks the form again. `issues` is read
    once, as the form opens. A closed group also counts its fields with errors. The
    Connections dialogs send add and change through the store's `query`, which shows no
    toast; offline, the form says so. The automation editor keeps the store's toast and also
    opens the refused step.
- **Architecture:** §5.2 (the refusals' issues), §6.1 (a step's issues); UI §8.5 (errors).
- **v1:** none.
- **Done when:** kernel tests: a value an entity does not offer and one outside its range
  give an issue at the parameter; `automation.save` gives a step's issue at
  `steps.<n>.args.<param>`. SDK tests: a hub issue on its field and an unknown one in the
  alert; a message from `type` and `ctx`, and a plugin's own as written; an error in a
  collapsed group opens it and takes the focus; a step's bad argument refused by
  `automation.save` lands on that step's field.

### 42d. SDK: nested data on screens
- **Build:** screens inside `SchemaForm`, by the layout rules above: a back button, the
  item's name as the title, the footer and the draft kept. The kind modules for a list of
  models (rows with a title, a summary and an error count; add; move, duplicate and remove
  in the item's menu; small models as rows of inputs), map, tuple, union (with a tag,
  without, of plain values; a draft per variant) and ref; a model with lists or models in
  it as a row; a nullable model can be set to null (42c1 cannot, in place). "Edit as JSON"
  on every compound kind. `locate` through union tags, map keys and refs; a failed save
  opens the screens, group and variant on the way to the first error.
- **Architecture:** UI §8.5 (layout: no box in a box).
- **v1:** none.
- **Done when:** SDK tests: every corpus value comes back unchanged through draft and save;
  a list item opens, is edited, moved, duplicated and removed; switching a union's variant
  and back keeps both drafts; a recursive model opens level by level; "Edit as JSON" and
  back; an issue inside a list item opens its screen and focuses the field; no bordered box
  sits inside another in any corpus form; Playwright shows PipeWire's, News' and Spotify's
  forms and an edge-case form at phone and desktop sizes.

Split into 42d1, 42d2 and 42d3. Screens (the form giving its dialog a title with a back
button and a footer, a model as a row, a ref, a nullable model's None, "Edit as JSON",
`locate` and the reveal through screens, the two consumers) come to some 850 lines with
their tests; lists of models (rows, small models as inputs, the item's menu) and the
Playwright forms some 650; map, tuple and union, with a draft per variant, some 750.
Screens stand alone, so the lists that open them follow, and the other compound kinds reuse
both.

### 42d1. SDK: form screens
- **Build:** screens inside `SchemaForm`, by the layout rules above. The form gives the
  `ResponsiveDialog` around it (`size="fixed"`) its title and its footer: a nested screen
  shows a back button and the item's name as the title, its body starts at the top
  (`scrollKey`), Save stays in the footer and saves the whole form, and going back keeps the
  draft. A model with lists or models in it is a `List` row (its name, a summary line, an
  error count and a chevron) that opens its screen; a model of plain values stays in place
  under its heading. A ref is one screen per level. A model has a menu, the one every
  compound kind gets: "Edit as JSON" and back to the fields (back works when the JSON fits;
  otherwise the field stays JSON), and for a nullable model, None and back. `locate`
  follows refs and models on screens; a failed save opens the screens and the group on the
  way to the first error, and that field takes the focus. The Connections dialogs and the
  step dialog draw their forms on screens. Labels in English and Greek.
  - **Changed in the slice:** `FormDialog` (SDK) is the `ResponsiveDialog` around a form:
    `SchemaForm` reports its screen's title, back action and an open count to it through
    context and portals Save and Cancel into its footer (Save submits by its `form`
    attribute); outside a `FormDialog` the form draws them itself. `ResponsiveDialog` gains
    `back`; `ListRow` gains `onOpen`, a button with a chevron, and `describedBy`.
    `Kind` gains `compound` (the menu) and `opens` (the object a row opens), and
    `resolve(node, defs)` gives a ref as its def; a ref's blank level is `{}`, drafted when
    its screen opens or the form is checked, so it does not recurse. The menu sits on the
    field's own row (its legend, label row or the `List` row), not on the screen's header.
    A model that is null, or unset with a null default, shows None in place of its fields
    and in its row's line; "Fill in" brings back its draft. Escape on a nested screen goes
    back (`ResponsiveDialog`'s `back` is a callback), and the step's action Select stays
    outside the keyed form, hidden on a nested screen (`useNestedScreen`), so it keeps the
    focus; so do the add dialog's plugin and id. "Edit as JSON" leaves out a field that does not check out; on an unset field it
    shows the default and stays unset until edited. JSON with a key the fields lack does
    not fit: "Edit the fields" is disabled, with a note. `staleKeys` follows refs. The box
    test counts a `border` that is not `border-transparent` (a badge, a switch), opens the
    collapsed groups and each row's screen, and adds a nested and a recursive spec of its own:
    no corpus form opens a screen until 42d2.
- **Architecture:** UI §8.5 (layout: no box in a box; screens).
- **v1:** none.
- **Done when:** SDK tests: a model with a model in it opens its screen, is edited, and
  going back keeps the draft; Save on a nested screen saves the whole form; a recursive
  model opens level by level; "Edit as JSON" and back on a model, and JSON that does not fit
  stays JSON; a nullable model set to None and back; an issue inside a nested model opens
  its screen and focuses the field; no bordered box sits inside another in any corpus form;
  the add and change dialogs and the step dialog work as before.

### 42d2. SDK: lists of models
- **Build:** the list kind for every item but plain values and choices: models, nullable
  items, lists. A small model (two plain fields or fewer) is a row of inputs with a remove
  button, side by side from `md` and stacked on a phone. A larger item is a row of a
  `List`: its title (its first required text field, else "Item 3"), a summary line (the next
  one or two plain values), an error count and a chevron that opens its screen; the last
  row adds one. The item's screen menu moves it up or down, duplicates it or removes it. A
  nullable list can be set to None. "Edit as JSON" on a list. `locate` goes into a list's
  items; a failed save opens the item's screen. Playwright opens PipeWire's, News' and
  Spotify's change forms and an item's screen. Labels in English and Greek.
  - **Changed in the slice:** every list is compound, so a list of plain values or choices also
    has "Edit as JSON", and a nullable one None (42c2 could not set it to null). A list's items
    are slot drafts (`$outputs.draft.0`, a bare index), and an item checks as a required slot
    without a default. An item drawn as one field (a nullable plain value, a list, and for now a
    map, a tuple, a union or JSON) is a row of inputs too, labelled "Item 2"; a small model is a
    non-nullable one. An item stored in a shape its model cannot hold is a `List` row without a
    screen, with Remove, kept as it is. An item's screen starts with its place ("Outputs: 2 of
    3"), its menu and its own error; its title follows its title field as it is typed; Duplicate
    opens the copy's screen; a move keeps the screen and the focus (`Screen` gains `item` and a
    `key`, `Screens` gains `swap`). Add and Duplicate are disabled at `max_items`. Removing the
    last row of inputs gives the focus to the row before it, or to Add. The count of items is
    checked before the items, so its message stays the list's own. An issue at an item past the
    list's end lands on the list. `staleKeys` follows list items (`outputs.0.extra`). `Field`
    takes `at` (a path other than its name gives), and its update and focus moved into
    `useUpdate` and `useFocusOn` for the item's menu and rows; `plain` moved to
    `kinds/shape.ts`. The Default badge no longer makes a label row taller, so a row's inputs
    line up. The fake hub's `forms` option lists PipeWire, News and Spotify with their fullest
    corpus values; Playwright also shows a News group's screen, with its feeds as rows of
    inputs.
- **Architecture:** UI §8.5 (layout: lists).
- **v1:** none.
- **Done when:** SDK tests: a list item opens, is edited, moved, duplicated and removed,
  and one is added; a small model's rows are added and removed; a recursive model (`Folder`)
  opens level by level; "Edit as JSON" and back on a list; an issue inside a list item opens
  its screen and focuses the field, and its row counts the item's errors; PipeWire's,
  News', Spotify's and `Folder`'s corpus values come back unchanged with no JSON field;
  Playwright shows PipeWire's, News' and Spotify's forms and a list item's screen at phone
  and desktop sizes.

### 42d3. SDK: maps, tuples and unions
- **Build:** the kind modules for map (key and value rows, as small models; a larger value
  opens its screen, as a list item does), tuple (its inputs in one row) and union. A union
  with a tag is a toggle group or a Select above the variant's fields; one without a tag is
  the same, and a stored value picks the variant whose keys it has; one of plain values is
  one input, each member tried in declared order. Each variant keeps its draft. "Edit as
  JSON" on each. `locate` skips a tagged union's tag and turns a map key into its row; a
  failed save opens the variant on the way to the first error. Playwright shows an
  edge-case form. Labels in English and Greek.
  - **Changed in the slice:** a map's draft is a list's items: each row a small model of a
    Key and a Value (`mapRows` in `kinds/shape.ts`), drawn by 42d2's `ItemsWidget`, so a row
    of inputs, a larger value's screen (titled by its key) and the item's menu (move,
    duplicate, remove) come from the list; a key given twice is refused. `Draft` gains
    `UnionDraft` (`pick` and a draft per variant, at `draft.variants.<i>`); a union is drawn in
    place, never on a screen of its own, and a model variant's help shows above its fields. A
    variant is sent with its tag, also when its tag slot is unset (a tag with a default):
    pydantic needs the tag. One input holds a union of text, numbers, choices and consts only;
    a union with another plain kind (a boolean) is a toggle group. A stored plain value that
    its text does not give back ("80" for `int | str`) opens as JSON. Emptying the one input is
    not None; None is in the menu. A tuple's items are labelled by their place ("Item 1"), and
    stack at every width when one is not plain. `locate` takes `rowOf` (the map's row for a
    key, from the drafts; `Target` gains it) and reads `[key]` after a key as the key's own
    field; a union without a tag takes the rest of the loc (pydantic names each member), and
    one of plain values drops the member's name. A ref variant is drafted as it shows. Without
    a tag, a model whose const differs from the stored value's is ruled out, a tie goes to the
    first declared, and an object no model fits opens as JSON. `plain` counts a union only when
    it is one input. A map's key may be empty unless its own node refuses it. `SchemaForm` reads
    a suggestion's loc along the form (`locOf(form, path, look)`): a map's row gives its key, a
    variant nothing; the suggest context takes the draft path. A union drawn as one input offers
    its text member's suggestions. The fake hub's `cases` option lists `Unions` and
    `Collections` as plugins without a UI;
    Playwright shows each form and a second screen of each, scrolled to `Backup` and `Origin`.
- **Architecture:** UI §8.5 (layout: maps, tuples, unions).
- **v1:** none.
- **Done when:** SDK tests: each kind's widget, draft and value; switching a union's
  variant and back keeps both drafts; a stored value without a tag picks its variant; a
  plain value is tried member by member; an issue at a map key's value lands on its row,
  and one inside a variant opens it; "Edit as JSON" and back on each; every corpus value
  comes back unchanged through draft and save, with no JSON field but `Odd`'s; no bordered
  box sits inside another in any corpus form; Playwright shows the `Unions` and
  `Collections` forms at phone and desktop sizes.

### 42e. Kernel and SDK: suggestions on demand
- **Build:** `Plugin(suggest=...)` replaces `suggestions`, and `Plugin` refuses a `Suggest`
  marker whose source it lacks. `connections.suggest(plugin, path, settings, connection?)`
  (owner, `agent=False`) finds the field's source by its path (an index matches any item),
  fills in a stored connection's secrets, and runs the source within 3 s; a failure or a
  timeout gives no suggestions and a log line. A text field with `suggest` is a combobox
  that asks when it opens, with the draft; it shows a spinner meanwhile and "No
  suggestions" for none, and free text stays. The webcam moves its cameras to `suggest`;
  PipeWire suggests its sinks for `outputs[].sink` and its Bluetooth devices for
  `outputs[].bluetooth`.
  - **Changed in the slice:** the operation takes the connection as `id`, as
    `connections.add` does: `connection` is the implicit argument of an operation without a
    `Ref`. `Plugin` also refuses a source that no marker names; it reads the markers from
    the settings' JSON Schema, as the kernel's form does, and skips the check for settings
    without a schema. `Suggestion`, `SuggestRequest` and `SuggestSource` are in
    `shelter_core.forms`; the wire's `SuggestionOut` gives the value as the label when the
    plugin gives none. The kernel finds the source in the plugin's compiled form, so it also
    follows a tuple, a map's values and each variant of a union. The draft is the root's
    slots that pass their checks in the browser; a slot that does not is left out. The field
    stays an input, with a Suggestions button at its end that opens the list (Popover and
    Command, as the choice's Combobox): a Combobox's button could not keep free text or edit
    a stored value. The list takes the focus, so arrows and Enter pick, and the input takes
    it back. `SchemaForm` takes `suggest` and provides it around the root's fields only, so
    42d's screens must provide it too. PipeWire suggests the wired sinks only (a Bluetooth
    output is found by its address) and the Bluetooth audio devices the machine knows,
    without a scan; its sources are `shelter_pipewire/sources.py`. `CommandLoading` joins
    the SDK's command pieces. Playwright adds the webcam's add dialog with its suggestions
    open.
- **Architecture:** §4.1 (`suggest`, `Suggest`), §5.4 (`connections.suggest`); UI §8.5.
- **v1:** none.
- **Done when:** kernel tests run a source for a nested path with the draft and the stored
  secrets, refuse a `Suggest` without a source, and give nothing for a slow or failing
  source; SDK tests open a combobox that asks once per opening, pick a suggestion and keep
  free text; webcam and PipeWire tests give their suggestions against their command
  doubles.

### 42f. Plugins: settings forms
- **Build:** every shipped plugin's settings use the markers, titles and examples. Groups
  for Spotify (Account, Soloist players, Other devices) and Kubernetes (Cluster,
  Monitoring); `Managed` for Spotify's `refresh_token` and LG TV's `client_key`; `ADVANCED`
  with a `Unit` for every polling interval, and `ADVANCED` for LG TV's `devmode_token`; a
  collapsed "Picture" group for the webcam's size and frame rate; `Multiline(code=True)`
  for Kubernetes' `ca_cert`; °C and °F for the weather's unit; a `title` where the name
  reads badly; `examples` in place of examples written into descriptions; no JSON examples
  or command hints in descriptions. Stored settings do not change.
  - **Changed in the slice:** the single plugins (automation, notify, screen, streams) read
    `config.toml` and have no form in the UI, so their settings stay as they are. A list's
    example of plain values gives the placeholder its items, joined by commas
    (`shelter/forms/labels.py`): a chips input shows "spotify.pc", not `["spotify.pc"]`.
    Every polling interval is titled "Poll interval" ("Alerts poll interval", and Tapo's
    `rediscover_seconds` "Search interval"). The weather's latitude and longitude take "°" and
    `alert_hours` "h". Spotify's `refresh_token` is titled "Spotify account" and LG TV's
    `client_key` "Pairing"; each managed field reads as its title followed by "· Connected
    [Disconnect]". Spotify's `name` stays above its groups, and Kubernetes' `ignore_alerts`
    is in Monitoring. PipeWire's `outputs` has no description: its help is the output model's
    docstring. Other titles: Jellyfin's
    "Server URL"; Kubernetes' "API server" and "CA certificate"; LG TV's "Address", "MAC
    address" and "Developer Mode token"; PipeWire's "Wired sink" and "Bluetooth address";
    Spotify's "Soloist program", "Show as players", "Ignored devices", "Data folder" and
    "PipeWire node"; Tapo's "Email" and "Addresses"; the weather's "Time zone" and "Alerts
    ahead"; News' "Headlines per group"; the webcam's "Camera" and "Frame rate". The
    fake hub's `forms` option lists a connection of each plugin a person adds; Playwright
    shows each add form (`settings-add-<id>`, in place of `settings-add-connection`) and
    each change form (`settings-form-<id>`, and Spotify's Account section as
    `settings-form-spotify-account`), and checks that none has a JSON field or a bordered
    box inside another, with its collapsed groups closed and then open.
- **Architecture:** §4.1 (a list's placeholder).
- **v1:** none.
- **Done when:** compile tests show each plugin's groups, managed fields, units and labels;
  the plugins' tests pass with their stored settings unchanged; Playwright shows every
  plugin's add form and a change form at phone and desktop sizes with no JSON field and no
  box in a box.

## Media pages: primitives and plugin pages (slices 43a–43f)

The Spotify and Jellyfin pages work, but they read as a first draft. Search is a tab, so a
person leaves what they look at to find something. Navigation differs per plugin: Jellyfin's
Back goes to the page's top, Spotify keeps its trail in a `useRef` that a reload loses, and
neither shows where the person is. A library sits behind a "Libraries" tab and two rows of
`Choices`. Lists page with a "More" button, show no count, and start again from page 1 after
a detail. A spinner replaces the view while it loads.

- **The SDK gives primitives; the plugin composes them.** A primitive draws what the media
  contract means for every source: art, titles, shelves, grids, tracks, players, places. A
  concept of one plugin (Jellyfin's watched marks, Spotify's saved state and its devices) is
  the plugin's component, put into a primitive's slot. The SDK draws the watched marks
  today, and Spotify turns them off at three call sites.
- **Search is a field in the page's toolbar**, with hits as the person types, recent searches
  and a results place; it is no longer a section of the page.
- **One way to move through a page.** Back goes to the previous place, also after a reload.
  Breadcrumbs name the way there. A list and the scroll position stay as the person left
  them.
- **Lists load as the person scrolls**, with skeletons and a count. A "Load more" button
  stays for the keyboard and the TV.
- **A clickable mockup comes first.** Before 43c, an HTML mockup of both pages with sample
  data settles the look: the toolbar, the search popover, a library, a search's results, a
  detail with breadcrumbs, the player picker, at phone and desktop widths. 43c–43f follow
  it.

### 43a. SDK: plugin marks through slots
- **Build:** `MediaArt` loses `marks` and gains `overlay`: a node drawn in a layer over the
  artwork, which the SDK sizes and the plugin fills. `MediaTile`, `MediaRow` and `MediaGrid`
  take `overlay(item)` and pass it on. `MediaHero` draws its `children` under the subtitle.
  `progressOf` and the `media.played` and `media.progress` strings leave the SDK. Jellyfin
  gets `WatchedMarks` (the played check and the progress bar) and puts it into its shelves,
  grids and hero. Spotify's `ItemView`, `NowPlaying` and `PlayerCard` drop `marks={false}`.
- **Architecture:** UI U20 (new: an SDK primitive draws what the media contract means for
  every source; a plugin draws its own concepts through the primitive's slots), UI §6
  (`MediaArt`, `MediaRow`, `MediaGrid`, `MediaHero`).
- **v1:** none.
- **Done when:** SDK tests show a played, started item with no overlay drawn with no mark, an
  overlay on each tile of a `MediaRow` and a `MediaGrid`, and a hero's children; Jellyfin
  tests show the check and the progress on a tile and on the hero; Spotify's tests pass
  unchanged; Playwright shows the Jellyfin page as before.

### 43b. Media: totals, reverse sort and search by kind
- **Build:**
  - `MediaPage.total: int | None`: the items in the whole list; None when the source does
    not know.
  - `media.browse` gains `reverse: bool = False`: the sort's own order the other way (title
    Z to A, oldest first). It is refused with `invalid_arguments` where `sort` is.
  - `media.search` gains `kinds: tuple[MediaKind, ...] | None = None`. None searches every
    kind the source has. A kind the source never has gives no items and no error.
  - Jellyfin: `total` from `TotalRecordCount`; `reverse` as `SortOrder`; `kinds` as
    `IncludeItemTypes` (`movie`, `series`, `episode`, `collection`). A search with none of
    them left gives an empty page and asks nothing.
  - Spotify: `total` for a folder (playlists, albums, liked) and for a search of one kind;
    None for `recent` and for a search of several kinds, where each kind has its own total.
    `kinds` as `type` (`track`, `album`, `artist`, `playlist`).
  - SDK: `useMediaSearch(source, query, kinds?)`, `BrowseOrder.reverse`, and
    `MediaList.total` from the first page.
- **Architecture:** §4.4 (`media.browse`'s `reverse`, `media.search`'s `kinds`,
  `MediaPage.total`).
- **v1:** none.
- **Done when:** core tests show the contract's new parameters; Jellyfin tests against an
  HTTP double send `SortOrder` and `IncludeItemTypes`, read the total, and ask nothing for a
  kind it does not have; Spotify tests show a folder's total, a one-kind search's `type`
  and total, and no total for several kinds; SDK tests send `kinds` and `reverse` and read
  the total.

### 43c. SDK: places, back and the media toolbar
- **Build:**
  - `PageRoute.back(fallback)`. The shell marks each history entry with its page and its
    depth in it. `back` goes back in history while the entry before is the same page, and
    else replaces the entry with `fallback` (the place's parent, which the plugin names),
    so a reload or a link from outside still has a way back. Jellyfin's `BackButton` to the
    top and Spotify's `useTrail` go.
  - The shell keeps the main column's scroll position per history entry and restores it
    once the view has drawn, for every page.
  - A list cache in a context the shell gives each page: the loaded pages of each
    `media.browse` and `media.search` list, so a list after a detail shows at once at the
    length it had. It keeps the last 20 lists for 5 minutes; `reload` drops one.
  - `Breadcrumbs` from the registry: the places on the way, as links through
    `route.href`. The last is the current place. With more than three, the middle ones
    fold into a menu.
  - `PageHeader` takes `crumbs` and `back` for a sub-view: the breadcrumbs above the title
    and a Back `IconButton` before it.
  - `MediaToolbar`: the page's sections on the left, as links with the current one
    underlined (`aria-current`); `search` and `end` (the player picker) on the right. It
    stays at the top while the page scrolls. Sections that do not fit go into a menu, so
    nothing scrolls sideways. Below `md`, the search is an `IconButton` that opens the
    field across the toolbar.
- **Architecture:** UI §5 (the toolbar stays at the top; sections fold into a menu), §6
  (`Breadcrumbs`, `PageHeader`, `MediaToolbar`), §7 (`PageRoute.back`), §8.1 (history
  marks, scroll restore, the list cache).
- **v1:** none.
- **Done when:** web tests show Back to the previous place, to the fallback on a reloaded
  or linked entry, and the scroll restored after Back; SDK tests show a cached list after a
  detail with no new call, folded breadcrumbs, and sections that fold into the menu;
  Playwright shows the toolbar at phone and desktop sizes with no sideways scroll.

### 43d. SDK: search, lists and the player picker
- **Build:**
  - `MediaSearch`, a field for `MediaToolbar`, on the registry's Command and Popover:
    - a search icon, the text, a clear button and a search button; `/` focuses it from
      anywhere but another field; Enter or "See all results" calls `onSubmit(text)`.
    - While the person types (two characters or more, 250 ms after the last key), the
      popover shows the plugin's `Hits` component for the text. `SearchHit` is one row of
      it: small art, title, subtitle and kind, reached with the arrow keys.
    - Focused and empty, it shows the last 8 searches on this page and device
      (`localStorage`, read and written in `try`), each with a remove button.
  - `MediaGrid` is a CSS grid of `auto-fill` columns at the tile's width. The art fills its
    cell at the shape's aspect ratio, so a row has no ragged gap at its end.
  - `MediaGrid` and `TrackList` take `more`, `loading` and `total`. The next page loads when
    the end comes within one screen (`IntersectionObserver`). While it loads, skeletons fill
    the last row and one more. "Load more" stays under the list for the keyboard and the
    TV. A count reads "120 of 1,432", or "120" with no total.
  - Skeletons in place of `LoadingState` for a shelf, a grid, a hero, a track list and a
    detail, at the size of what comes.
  - `MediaRow`: "See all" as a text button in place of the caret; from `md`, with a fine
    pointer, back and forward `IconButton`s that scroll the shelf by its width and turn off
    at its ends.
  - `PlayerPicker` is a button that names the chosen player and its state ("Living room ·
    playing"). It opens a Popover (a Drawer below `md`) that lists the players with their
    state and what plays. "This device" is first. `rowAction(player)` is the plugin's slot
    for an action on one row.
- **Architecture:** UI §6 (`MediaSearch`, `SearchHit`, `MediaGrid`, `TrackList`,
  `MediaRow`, the skeletons, `PlayerPicker`), §10.2 (search, lists, the picker).
- **v1:** none.
- **Done when:** SDK tests show hits after the pause and none for one character, the arrow
  keys and Enter, `/` focus, recent searches kept and removed and a page that works with
  storage refused, the next page asked as the end comes into view and by "Load more", the
  count, the shelf's buttons turned off at its ends, and a picker row's action; Playwright
  shows the search popover, a full grid row and a loading grid at phone and desktop sizes.

### 43e. Jellyfin: the page on the new primitives
- **Build:**
  - The toolbar's sections: Home, then each library (from `media.browse` at the top) in the
    server's order. The "Libraries" tab and its `Choices` go.
  - Places: `[]`, `["library", id, sort?, "reverse"?, "unwatched"?]`,
    `["search", text, kind?]`, `["item", id, season?]` and `["browse", id]`. Each has a
    fallback for Back and its breadcrumbs (Films › Aguirre; Shows › Series › Season).
  - A library's bar, on one line: the count ("1,432 films") on the left; on the right a
    sort menu (Title, Date added, Release date, Rating), a reverse `IconButton` and an
    "Unwatched" toggle button.
  - Search: up to six hits in the popover. The results place has kind chips (All, Films,
    Shows, Episodes, Collections). All shows each kind as a shelf with "See all", which picks
    its chip. One kind is a paged grid with its total.
  - Home: the hero and the shelves, with skeletons.
  - An item's detail: breadcrumbs, Back, and the watched marks from 43a. `PageHeader`'s
    `back` replaces the `BackButton` in `nav.tsx`, which 43c moved onto `PageRoute.back`.
  - `MediaDetail.parents`: the places above an item (library, series, season), from
    Jellyfin's ancestors, for the breadcrumbs and Back after a reload.
  - `PageRoute.replace`: the bar, the chips and the season tabs change the place without a
    history entry each.
- **Architecture:** §4.4 (`MediaDetail.parents`), UI §5 (the toolbar spans the main
  column), §7 (`PageRoute.replace`), U16 and §10.2 (Jellyfin's places, toolbar, search).
- **v1:** none.
- **Done when:** Jellyfin UI tests cover a library from the toolbar with its sort, reverse
  and filter in the route, a search's hits and its results by kind, Back from a detail to
  the library at its scroll position, and the breadcrumbs of an episode; Playwright shows
  Home, a library, search results and a series at phone and desktop sizes.

### 43f. Spotify: the page on the new primitives
- **Build:**
  - The toolbar's sections: Home, Library and Queue. Library has chips for Playlists, Albums
    and Liked songs, each a paged list with its total. Followed artists are left out: they
    need the `user-follow-read` scope and a new sign-in.
  - Devices go into the `PlayerPicker`: its `rowAction` is "Play here" (`spotify.activate`)
    on a player that is not playing. The Devices view and its route go; an old
    `["devices"]` link opens Home.
  - Places: `[]`, `["library", folder?]`, `["queue"]`, `["search", text, kind?]`,
    `["item", id]` and `["browse", node]`, each with a fallback and breadcrumbs (Home ›
    Artist › Album).
  - Search: the popover shows up to four songs, then albums, artists and playlists. The
    results place has chips (All, Songs, Albums, Artists, Playlists). All shows a top
    result, five songs as a `TrackList`, and a shelf of each other kind with "See all". One
    kind is a paged list through `kinds`, with its total.
  - `MediaDetail.parents` (43e): an album's first artist, a track's first artist and album.
- **Architecture:** §4.4 (Spotify's `parents`), UI U16 and §10.2 (Spotify's places,
  toolbar, search, devices in the picker).
- **v1:** none.
- **Done when:** Spotify UI tests cover Library's chips with paging, "Play here" from the
  picker, a search's hits and its results by kind with paging, an old devices link, and
  Back from an album to the artist; Playwright shows Home, Library, search results and an
  album at phone and desktop sizes.
