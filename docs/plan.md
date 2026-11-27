# Build plan — v3

The build order for `docs/architecture.md` ("the architecture" below). One slice per
session (`/slice`). A slice ends with `make check` green, a review with no must-fix
findings, and its commits. Slices run in order; each one builds on the ones before.

## Rules

These held for every slice of the port; the reviewer checked them. They and "How the port
works" below are the port's history. For the slices after it, the Rules are those of
`CLAUDE.md`.

1. **Done means all of it.** The plan is done only when every line of v2 has been ported
   or deliberately removed, `v2/` is gone, no stale code or compatibility layer is left,
   and the system works as `docs/architecture.md` says. A slice that leaves something
   behind writes it into a later slice's entry.
2. **No function is dropped.** v3 does everything v2 does, for a person, the agent and a
   plugin. The only removals are the code with no caller that the architecture §11 lists.
   A slice's "done when" names the v2 tests that must pass; a v2 test is ported, or its
   behaviour is shown to be in §11, never silently lost. Slice 38 audits this.
3. **Clear over clever.** Code is written to be read: plain control flow, full names,
   standard patterns of the language and its libraries. Longer and obvious beats shorter
   and dense. No metaclass, descriptor or decorator trick where a function or a class
   does the job.
4. **The code is the documentation.** No comment or docstring that says what the code
   says. A comment gives only a reason the code cannot show: a constraint, a workaround,
   an order that matters. This applies to ported code too: a slice removes the redundant
   comments of what it moves.

## How the port works

- **The branch.** v3 is built on the branch `v3`. `main` stays v2 and runs the home until
  slice 39. `main` gets fixes only; a fix that v3 also needs is made again in its slice.
- **The quarry.** Slice 0 moves the whole v2 tree into `v2/`. A slice takes what it ports
  out of `v2/` with `git mv`, into its v3 place, and reshapes it there. Nothing in `v2/` is
  edited, built or checked. When `v2/` is empty, the port is done. v2's root build files
  are there too (`Makefile`, `pyproject.toml`, `package.json`, `vitest.config.ts` and both
  lockfiles); a slice that adds a dependency takes its version from v2's lockfile.
- **The gate covers the v3 tree only**: the root `pyproject.toml`, `package.json` and
  `Makefile` name `core`, `kernel`, `interfaces`, `plugins`, `web` and `webos`. A part joins
  the gate in the slice that ports it.
- **Leaf code keeps its behaviour** (device and service clients, parsers, the go2rtc
  engine, the agent loop, triggers, push crypto, UI components). A slice moves it, removes
  its redundant comments (rule 4) and untangles what is hard to read (rule 3), under its
  own tests. It rewrites a plugin's top layer into `connection.py`, `settings.py` and
  `entities.py` (the architecture §4.8).
- **No name of v2 survives by accident.** A slice leaves no alias, re-export or adapter
  for an old name (`Ref`, `Contract`, `hub.run`, `self.streams`, `single`).
- **Tests move with their code** and are reshaped to the v3 call (`call(target, op, args)`)
  and the v3 harness. A test of behaviour that v3 keeps is ported, not rewritten.
- **A change to an interface or a decision** goes into `docs/architecture.md` in the
  commit that changes the code. A change to the UI contract goes into `docs/ui.md`.

Sizes are estimates from v2's line counts, not measurements: **S** under 300 changed
lines, **M** 300 to 800, **L** near the limit of one session and likely to split.

## Status

| # | Slice | Size | Status |
|---|---|---|---|
| 0 | The branch and the quarry | S | done (ef900be) |
| 1 | Core: errors, settings, state and entities | M | done (93a8839) |
| 2 | Core: operations and the plugin | M | done (4c6c221) |
| 3 | Core: the connection and its protocols | M | done (a2effda) |
| 4 | Kernel: config, database and the store | M | done (0a395af) |
| 5 | Kernel: the registry | M | done (1fea743) |
| 6 | Kernel: operations and proxies | M | done (badb097) |
| 7a | Kernel: the supervisor and the hub door | L | done (23e6a0a) |
| 7b | Kernel: the operation tests on the real supervisor | M | done (17a361e) |
| 8 | Kernel: clients and pairing | S | done (88d1216) |
| 9 | Kernel: sessions and the wire | M | done (9040e24) |
| 10 | Kernel: channels | S | done (a4bdc9f) |
| 11 | Kernel: processes | S | done (8838353) |
| 12 | Kernel: admin operations and setup actions | M | done (f3daa9b) |
| 13 | Kernel: HTTP, connection routes and plugin UIs | M | done (615d230) |
| 14a | Kernel: the app, the admin socket and the CLI | M | done (e7b8c51) |
| 14b | Kernel: typegen | M | done (621e9f8) |
| 15a | SDK: the host, typed calls and the Vite preset | M | done (6e7878f) |
| 15b | SDK: components and forms | M | done (16183fb) |
| 16a | Shell: the store, the loader, slots and pages | M | done (f463b62) |
| 16b | Shell: the dashboard, navigation, the screens and the build | M | done (86c7f25) |
| 16c | Shell: the Playwright fake hub and the screen tests | M | done (61daac4) |
| 17 | Shell: settings and setup actions | M | done (6b47834) |
| 18 | Weather (tracer bullet) | M | done (fe5e723) |
| 19 | Automations: model, triggers and runs | L | done (89e1b3d) |
| 20a | Automations: operations, the entity's operations and the catalog's events | M | done (446fd4f) |
| 20b | Automations: the plugin UI, its page and the editor | M | done (a5d67be) |
| 20c | Automations: scenes in the palette and the screen tests | S | done (2f55017) |
| 21 | Notify | M | done (161bb99) |
| 22a | Agent: the model, the store and the snapshot | M | done (46f439b) |
| 22b | Agent: the loop, tools and the confirmation relay | M | done (2656b95) |
| 23a | Agent: the channel and the history operations | M | done (8deddaa) |
| 23b | Chat: the agent store and the hub's wiring | M | done (a12adfd) |
| 23c | Chat: the view | M | done (1deb749) |
| 23d | Settings: the Agent tab | S | done (87a00a3) |
| 24 | Tapo | M | done (eaf86f6) |
| 25 | Kubernetes | M | done (452c2c5) |
| 26 | News | M | done (7a8bd8e) |
| 27 | Interfaces: `shelter-media` | M | done (edba7b4) |
| 28a | Interfaces: `@shelter/media`, the module | L | done (c496a63) |
| 28b | Interfaces: the shell serves and loads `@shelter/media` | M | done (3fcc5f2) |
| 29 | LG TV | M | done (d424d5e) |
| 30 | PipeWire | M | done (84fd164) |
| 31 | Media: the byte proxy | M | done (1276e39) |
| 32a | Media: the engine, MJPEG and the snapshot | L | done (b321260) |
| 32b | Media: WebRTC and MSE over GET | M | done (c072582) |
| 33a | Media: the SDK members the screen needs | M | done (466e236) |
| 33b | Media: the screen on a TV | L | done (992eebc) |
| 33c | Media: the screen in a web client | M | done (788cfa7) |
| 34a | Media: the player and the mini-player in the shell | L | done (2ff739c) |
| 34b | Media: the TV app | L | done (4093e71) |
| 34c | Media: typegen of the media connection's operations and the screen's messages | M | done (1cd73db) |
| 35a | Jellyfin: the library | M | done (50bd701) |
| 35b | Jellyfin: the page and the card | M | done (1df1969) |
| 36a | Spotify: the account, the library, the players and the spectrum | L | done (e969644) |
| 36b | Spotify: the page and the cards | M | done (0442ae5) |
| 37 | Webcam | S | done (92652d8) |
| 38a | The audit: nothing dropped | L | done (1b76f92) |
| 38b | The audit: nothing stale, and `v2/` goes | M | done (aab9fc1) |
| 38c | The audit: as described | M | done (29d9565) |
| 39a | Cutover: `shelter import-v2` | M | done (2a98bab) |
| 39b | Cutover: the checklist, `deploy`, and the run on the home | S | done (8c2bfce): the checklist ran on the home on 2026-11-25 and every check passed |
| 44a | Media: a sound feed | S | done (40b3ef0) |
| 44b | PipeWire: an output on a screen | M | done (918b8a0): the check on the home waits for the owner |
| 44c | The TV: the screen off while sound plays, and what plays | M | todo |
| 45 | Tapo: the plug | L | done (1f4ad6a): the check on the home waits for the deploy |

41 slices. L slices are expected to split when they are sized (`/slice` step 2), so the
count will grow, as v2's did.

---

## Start

### 0. The branch and the quarry
- **Build:** the branch `v3`. `git mv` of `core`, `hub`, `plugins`, `web` and `webos` into
  `v2/`. New empty packages `core/` (`shelter-core`) and `kernel/` (`shelter`), each with a
  smoke test. The root `pyproject.toml`, `package.json` and `Makefile` cover the v3 tree
  only; the JavaScript steps of `make check` are skipped while no workspace exists.
  `CLAUDE.md`, the `slice` skill and the `reviewer` agent name `docs/architecture-v3.md`,
  `docs/plan-v3.md` (now `docs/architecture.md`, `docs/plan.md`) and `v2/` (read-only, as
  v1 was), and carry the four rules above.
  A test in the gate reads every module's imports and fails on a dependency the
  architecture §3 forbids: the kernel on a plugin or an interface package, a plugin on
  another plugin or on the kernel, `@shelter/sdk` on `@shelter/media`.
  The Makefile keeps `install`, `check`, `lint`, `fmt` and `test`. v2's other targets
  need code still in `v2/` and return with it: `tailscale` in 14; `typegen` and
  `typegen-check` in 15; `build`, `dev-web`, `ui-e2e`, `ui-baseline`, the Playwright
  install and the styling check in 16; `tv` in 34b; `deploy` in 39.
- **Architecture:** §2 (V18), §3 (repo layout), §10.
- **Done when:** `make check` is green on the two empty packages; nothing outside `v2/`
  imports from it; the dependency test fails on a forbidden import written to try it.

## Core (the SDK)

### 1. Core: errors, settings, state and entities
- **Build:** the error hierarchy, `Settings` and `Secret`, the value types (`Percent`,
  `Color`, `Timestamp`, `Range`), `State`, `Entity[S]` (id, name, types, status, guests,
  `state`, `update`, `offline`), type ids, `Event` and `emit`, `OneOf` and `Within`, `Call`
  and `capture`.
- **Architecture:** §4.2.
- **From v2:** `core/…/errors.py`, `settings.py`, `values.py`, `entities.py`, `forms.py`
  (settings need `Managed`), `steps.py` (as `call.py`).
- **Done when:** tests set, merge and refuse state; list an entity's types most specific
  first; emit a declared event and refuse an undeclared one; refuse a nested secret.

### 2. Core: operations and the plugin
- **Build:** `@action` and `@query` on entity and connection methods, with their metadata
  (`guests`, `confirm`, `timeout`, `agent`, `setup`). Reading a method into a spec: the id,
  the argument model, the JSON Schema with `OneOf` and `Within`, a parameter typed as an
  entity class. Abstract and optional methods of an interface. `Plugin` with `types`, and
  its static catalog.
- **Architecture:** §4.1, §4.3.
- **From v2:** `core/…/operations.py`, `plugin.py`. `contract.py` is not ported. The
  `Plugin(suggest=)` tests of v2's `core/tests/test_forms.py` (in git at `c392d2d`;
  slice 1 moved the rest): a source for each `Suggest` marker, nested ones too; a marker
  without its source and a source no marker names are refused; settings without a JSON
  Schema have no sources. Decide how a helper base or a mixin (`TapoDevice(Entity[S])`, a
  private `_KasaBase`) stays out of `types` and the catalog: slice 1 gives every entity
  subclass a type id.
- **Done when:** tests read specs from an entity class, an interface and a connection; a
  subclass that leaves out an abstract operation fails when the `Plugin` is defined; an
  undecorated method has no spec.

### 3. Core: the connection and its protocols
- **Build:** `Connection[S]` with every member of §4.1. The protocols the kernel
  implements: the hub door, `Store` and `Collection`, channels (`ChannelHandler`,
  `ChannelClient`), routes (the caller, the request, the response), `Processes`. The
  helpers: `Topics`, `OAuthLogin`, `OpenUrl`, `Pkce`.
- **Architecture:** §4.1, §4.4–§4.7. Settles the route handler's signature (§13).
- **From v2:** `core/…/connection.py`, `hub.py`, `topics.py`, `routes.py`, `processes.py`,
  `oauth.py`. Slice 2 made `core/…/connection.py` with the bare `Connection[S]` class
  that `Plugin` needs; port v2's members into it. Port the `TestConnection` tests of v2's
  `core/tests/test_plugin.py` (in git at `92ea320`; slice 2 moved the rest), and test that
  a decorated `stop` is refused as a member of `Connection` (`connection_operations`).
- **Done when:** pyright strict passes on the public API with no `Any`; tests run `Topics`
  and `OAuthLogin` (state used once, PKCE kept, a foreign state refused) against doubles
  of the protocols.

## Kernel

### 4. Kernel: config, database and the store
- **Build:** `config.toml` with machine settings only. The database with v2's migrations
  and a new one: it adds `records` and adds the type ids to `last_states`. It leaves v2's
  plugin tables for slice 39 to copy from. The store: key-value and collections (`put`, `get`, `list` by group and
  time, `count`, `delete`).
- **Architecture:** §4.6, §5.7. Settles the collection API (§13).
- **From v2:** `hub/…/config.py`, `db/`.
- **Done when:** a v2 database migrates and keeps its connections and clients; collection
  tests cover each query of v2's `automation/store.py`, `agent/store.py` and
  `notify/store.py`.

### 5. Kernel: the registry
- **Build:** entities by id and type, state and status, events, watchers (by type, by
  entity, for entities coming and going), encode once per change, restore and the 30 s
  flush.
- **Architecture:** §5.2.
- **From v2:** `hub/…/state.py`, `persister.py`, `connection_entities.py`. The registry
  implements `EntityHost` (slice 1). v2's `update` merged into a `restored` value; an
  entity object holds only the state its plugin set, so decide whether `attach` gives it
  the restored state.
  Slice 4's `LastStates` keeps each entity's `types`, not its name; if `hub.entities`
  needs the name of an entity whose connection is down, add a column with a migration.
- **Done when:** tests watch a state change, an event and an entity leaving; restore a
  value as `restored`; drop a saved value whose type is gone.

### 6. Kernel: operations and proxies
- **Build:** `call(target, op, args, caller, confirmed)` with every check of §5.3, the
  catalog (also for a connection that is down), `validate` for a saved call, and the typed
  proxies of `hub.get` and `hub.all`.
- **Architecture:** §4.4, §5.3.
- **From v2:** `hub/…/operations.py`, `limits.py`, `caller.py`. Slice 4 moved
  `validation.py` to the kernel. Slice 5's `Registry` gives the parts: `entity(id)` is the
  live object (None while its connection is down: `ConnectionUnavailable`), `entities(type
  id)` and `record(id)` the known ones, also restored.
- **Done when:** tests call an entity's and a connection's operation; refuse a guest, an
  unconfirmed call, a value outside `OneOf` and `Within`; time a call out; call through a
  proxy and get `ConnectionUnavailable` for a stopped connection; the catalog's schema of
  an entity operation lists the ids of the entities it may target now (v2's
  `test_schema_lists_the_given_entities`).

### 7a. Kernel: the supervisor and the hub door
- **Build:** stored connections to running ones: start under a timeout, `every` and
  `spawn`, stop, backoff, health, `save_settings`, guest overrides, discovery by entry
  point. The connection's context with every member of §4.1 (`ConnectionHost`), and the
  hub door (`state`, `entities`, `get`, `all`, `watch`, `call`, `catalog`, `clients`,
  `public_url`). A connection adds only entities whose class is in its plugin's `types`,
  so the static catalog is complete (v2 refused an operation's entity type that the
  plugin did not list).
- **Processes** (built in slice 11, wired here): each start gets a new
  `ConnectionProcesses(runner, id, <runtime dir>/processes/<id>)`, its `sweep()` after the
  start (a failure is logged), `close()` on stop; health takes `problems(states())`
  (failed is `error`, restarting is `degraded`). After the load, `stop_except` stops the
  units of connections that are gone or off; disabling or removing a connection stops its
  units. A settings change keeps the units: the next start ensures the new spec (v2
  §5.6). The runner arrives through the constructor (`NoProcesses` without one). The
  hub-level forms of v2's `test_processes.py` run here: a fatal exit makes health `error`
  and a restart `degraded`; a refused unit fails the start; the sweep after the load stops
  a gone and a disabled connection's units and keeps an enabled one's;
  `set_enabled(False)` and `remove` stop the units; `connections.change` keeps a kept unit
  and restarts one whose spec changed; a broken user manager fails the connection, the hub
  still runs and the failed load-time sweep is logged; a hub without a runner gives the
  connection status `error` with "player: this hub runs no processes".
- **Registry** (built in slice 5, wired here): `Persister.restore()` before connections
  start, with every installed plugin's types by type id; `Persister.run()` in the hub's
  TaskGroup (it flushes once more when cancelled). `ConnectionHost.add` calls
  `registry.add`, `remove` calls `registry.remove`; a stop calls `registry.stopped`, a
  complete start `registry.started`. Disabling a connection, and the load for each
  disabled row, call `registry.disabled`; enabling it calls `registry.enabled` before it
  starts. Removing a connection calls `registry.forget` before `ConnectionRows.remove`
  (v2 `connections.py:203`: a flush between would write its last states back). The load
  and each guest change give `registry.override_guests` the row's overrides, for disabled
  connections too. The hub door maps a class to its type id for `entities`, `all` and
  `watch` (a helper class has none), and removes a stopped connection's watchers. A guest
  override is no registry `Change`: the connection listener tells the sessions, as v2.
- **Architecture:** §5.1, §4.4.
- **From v2:** `hub/…/supervisor.py`, `supervised.py`, `connections.py`, `scope.py`,
  `advanced.py`, `health.py`, `backoff.py`, `discovery.py`.
- **Done when:** the tests of v2's `test_supervisor.py`, `test_connections.py` and
  `test_advanced.py` that v3 keeps pass against inline plugins; a stopped connection loses
  its watchers.
- **Clients** (built in slice 8 as `PairedClients`, wired here): the hub door's
  `clients.watch_revoked` registers through the connection, and the connection calls the
  returned remover on stop. A test shows that a stopped connection's revocation watcher is
  not called.
- **Operations** (built in slice 6, wired here): the supervisor implements
  `shelter.operations.Connections`: `plugins()` maps every connection it knows (running,
  stopped or disabled) to its plugin id, and `running(id)` gives the object of a running
  one. The supervisor builds `Proxies(registry)` and `Operations(installed plugins, registry,
  supervisor, proxies)`, since operations need it (architecture §5.1). The hub door's `get` and `all` are `proxies.get` and
  `proxies.all`, `catalog` is `operations.catalog`, and `call` is `operations.call` with
  the caller `Caller("owner", <connection id>)` when none is given. Moving the operation
  tests onto the real supervisor is slice 7b.
- **Kernel namespaces:** `shelter.operations.KERNEL_NAMESPACES` lists them; `Operations`
  refuses a plugin with such an id. Discovery reads the same constant and skips (and logs)
  such a plugin, as v2 `discovery.py:43`; port v2's `test_discovery.py:117`.
- **Attached once:** v2's `test_a_connection_is_attached_once` (Operations) becomes: the
  registry refuses an entity added twice (slice 5), and the supervisor refuses to start a
  connection that runs; test the second here.
- **Split:** 7a builds everything above and tests the hub door's members directly, with
  the tests of v2's `test_advanced.py` that are about the door (reading and following
  entities, calls as the hub, a stopped connection's watchers). Channels (`channel`) and
  routes (`route`, `public_route`) are members of the host that slices 10 and 13 wire.

### 7b. Kernel: the operation tests on the real supervisor
- **Build:** no new code. `kernel/tests/test_operations.py`, `test_catalog.py` and
  `test_proxies.py` use `kernel/tests/hub_assembly.py` (`TestHub`, a stand-in for the
  supervisor); move them onto the real supervisor of slice 7a, with inline plugins, and
  remove `TestHub` and `hub_assembly.py`.
- **From v2:** the catalog tests of `hub/tests/test_advanced.py` that v3 keeps (validate a
  call, the operations without the kernel's, the targets in a schema, an entity of a
  stopped connection, a connection whose plugin lacks the operation), unless
  `test_catalog.py` has each already; then remove the file. Slice 7a ported its door tests
  into `kernel/tests/test_door.py` (reading and following entities, a call as the hub, a
  stopped connection's listeners). Its channel tests are slice 10's; its stream and
  progress test is `hub.stream` and `hub.progress`, which §11 removes (the media plugin's
  slices test the same with `StreamSource`).
- **Helpers:** `kernel/tests/supervision.py` runs a real supervisor on a temporary
  database (`supervising(tmp_path, plugins)`), as slice 7a's tests do.
- **Architecture:** §4.4, §5.3.
- **Done when:** the operation, catalog and proxy tests pass on the real supervisor;
  `hub_assembly.py` is gone; each catalog test of v2's `test_advanced.py` is ported or
  shown to be in `test_catalog.py`.

### 8. Kernel: clients and pairing
- **Build:** paired clients, hashed tokens, roles, pairing with approval, revocation.
- **Architecture:** §5.5.
- **From v2:** `hub/…/auth/`, `db/clients.py`; moved, not reshaped.
- **Done when:** v2's `test_clients.py` and `test_pairing.py` pass; the HTTP forms of
  `test_pairing.py` are in slice 13.

### 9. Kernel: sessions and the wire
- **Build:** the wire models, the WebSocket session, the outbox, the per-role view,
  `sync`, `connection`, `state`, `event`, `result` and `call`. An event goes to every
  client that sees its entity (settles §13).
- **Architecture:** §5.4.
- **From v2:** `hub/…/sessions.py`, `outbox.py`, `view.py`, `wire.py`, `http/ws.py`.
  Slice 5 put the `state` message in `shelter/registry/registry.py` (`StateMessage`); move
  it to the wire models. A session watches the registry and sends `registry.state(id)
  .encoded`.
  Slice 8 renamed the kernel's `Clients` to `PairedClients`, its `paired(client)` to
  `is_paired` and `on_revoke` to `watch_revoked`, which returns its remover.
  Slice 7a: a connection's status and health are `shelter.supervisor.RunStatus` and
  `Health` (a frozen dataclass); make the wire's models from them. The sessions hear of a
  connection's change (status, settings, guest overrides) through `Supervisor.watch`, and
  read it with `Supervisor.get` and `Supervisor.health`.
- **Done when:** v2's `test_ws.py` and `test_outbox.py` pass on the v3 messages; a guest
  gets no event of an entity it may not see.
- **Names:** the wire models take the names of the SDK's hand-written
  `web/sdk/src/wire.gen.ts` (slice 15a), so typegen regenerates it with no rename:
  `HelloMessage`, `SyncMessage`, `ConnectionMessage`, `StateMessage`, `EventMessage`,
  `ResultMessage`, `ChannelMessage`, `CallMessage`, the unions `HubMessage` and
  `ClientMessage`, and `ClientOut`, `ConnectionOut`, `Health`, `UiOut`, `PageOut`,
  `EntityOut`, `ErrorOut`, `IssueOut`. Where the kernel's model and that file differ, the
  file follows the model.

### 10. Kernel: channels
- **Build:** `self.channel`, request and reply, `latest`, and the kernel's `pairing` and
  `ping` channels.
- **Architecture:** §4.5, §5.4.
- **From v2:** `hub/…/channels.py`, `pairing_channel.py`, `ping_channel.py`.
- **Host** (slice 7a): `shelter/supervisor/host.py` raises `NotImplementedError` for
  `channel`; wire it to the channels as `<connection>.<name>`, registered through the
  hub door's `Removers` so the channel goes when the connection stops (v2's
  `ScopeClients`). Port v2's `test_advanced.py` channel tests (in git at 979f1f3) here:
  `test_a_connection_talks_with_clients_on_its_channel` (without `broadcast`, §11) and the
  channel half of `test_a_stopped_connection_s_channel_and_listeners_are_gone` (the
  channel is free to register again).
- **Done when:** v2's channel tests pass with channels named `<connection>.<name>`.
- **Sessions** (slice 9): `shelter/sessions/session.py` parses a client's `channel`
  message and drops it; hand it to the channels, give each session a `SocketClient` on its
  outbox (its `address` needs the socket's peer, so `Socket` gains `client`), and tell the
  channels when the session ends. v2's `hub/tests/test_ws.py` and `test_outbox.py` stay in
  the quarry for their channel tests (`SocketClient` with `latest`, requests, the `pairing`
  and `ping` channels); port them, then remove both files. `PendingOut`,
  `PairingNotice` and `pending_out` were in v2's `wire.py` (in git at `979f1f3`); add them
  to `shelter/wire.py`.
- **Pairing notices** (from slice 12): v2's `test_admin_ops.py` showed that `pairing.approve`
  and `pairing.deny` reach the owners on the `pairing` channel before the call's result
  (`Pairing.on_change`); test it here.

### 11. Kernel: processes
- **Build:** systemd user units, adoption by spec hash, the sweep. A connection gets
  `ensure`, `keep` and `directory`.
- **Architecture:** §5.6, §11 (`stop` and `state` are not ported).
- **From v2:** `hub/…/processes/`; moved, not reshaped.
- **Done when:** v2's `test_processes.py` passes as module tests of the kernel's
  `processes`; its hub-level forms are in slice 7a.

### 12. Kernel: admin operations and setup actions
- **Build:** `connections.plugins|list|add|change|set_enabled|remove|set_guests|suggest`,
  `clients.list|revoke`, `pairing.pending|approve|deny`. The owner's view of a connection
  in `connections.list` lists its setup operations as `setup: [{op, description}]`; the
  socket's `ConnectionOut` does not carry them, so a guest never sees them. The form spec
  compiler, which `admin_ops.py` and `suggest.py` import.
- **Architecture:** §4.7, §5.3, §11 (`connections.get` is not ported).
- **From v2:** `hub/…/admin_ops.py`, `suggest.py`, and `hub/…/forms/` but `corpus.py`
  (slice 14b), with `hub/tests/test_forms.py`, `test_form_fields.py`,
  `test_form_plugins.py` and `form_nodes.py`.
- **Wire** (slice 9): `shelter/wire.py` has the socket's models only. v2's `SettingsOut`,
  `ConnectionAdminOut`, `PluginOut` and `SuggestionOut` (in git at `979f1f3`) return
  there; `ConnectionAdminOut` drops `single` (V14) and adds `setup`, `PluginOut` drops
  `single` (V14) and `oauth` (§11), and `OAuthStartOut` does not return (§11). The owner's `ConnectionOut` of a connection is the `View`'s
  (`shelter.sessions`): add the method v2 had, `connection(info)`.
- **Operations** (slice 6): `Operations.add_kernel(namespace, handlers)` registers a
  handler class's `@action` and `@query` methods; it refuses one for guests or the agent,
  a namespace not in `KERNEL_NAMESPACES`, and a namespace added twice. A kernel operation's
  target is its namespace. `hub.catalog` does not list them (v2's `KERNEL_NAMESPACES`);
  `OperationCatalog.find` gives their specs to the kernel.
- **Supervisor** (slice 7a): the `connections.*` operations call `Supervisor.list`, `get`,
  `add`, `change`, `set_enabled`, `remove`, `set_guests` and `health`, and add themselves
  to `Supervisor.operations`. `ConnectionInfo` has no `single` (V14); v2's tests of single
  plugins are not ported (§11). `Supervisor.get` stays for the kernel's own use.
- **Done when:** v2's `test_admin_ops.py` and the form tests above pass; an owner's view
  of a connection names its setup operations, and a guest cannot call one; a stopped
  connection's setup action is `unavailable` (the rest of v2's
  `hub/tests/test_oauth.py`, removed in slice 3).
- **Plugin forms:** `test_form_plugins.py` tests the shipped plugins' forms; none is
  installed yet, so it stays in `v2/` for slice 18 and the plugin slices.

### 13. Kernel: HTTP, connection routes and plugin UIs
- **Build:** the pairing routes, `/c/<connection>/<path>` with the auth, origin and role
  checks, `public` routes, the bound and the error mapping. Static files. Plugin UI
  bundles and their manifests, with `pages`.
- **Architecture:** §4.5, §5.4 (HTTP), §8.
- **From v2:** `hub/…/http/`, `routes.py`, `uis.py`. `http/media.py` and `http/video.py`
  stay in the quarry for slices 31 and 32b. Slice 3 moved `http/oauth.py` into `OAuthLogin`,
  and the status map of `http/errors.py` into core's `http_status`, which the kernel uses.
- **Pairing routes** (`http/pairing.py`, `http/auth.py`; slice 8 ported `auth/`): `git mv`
  `v2/hub/tests/test_pairing.py`, which slice 8 left in the quarry, to
  `kernel/tests/test_pairing_routes.py` (slice 8's module tests of `Pairing` are
  `kernel/tests/test_pairing.py`). Its HTTP tests run here:
  `test_a_client_pairs_end_to_end` (the `approve_url`, the HttpOnly `SameSite=Strict`
  cookie, the bearer token),
  `test_a_browser_gets_no_token_in_the_body`, `test_an_unpaired_caller_is_refused`,
  `test_a_finished_request_can_be_collected_once` (404, one client),
  `test_a_wrong_secret_does_not_collect` and `test_a_non_ascii_secret_does_not_collect`
  (404), `test_a_denied_request_creates_no_client`, `test_a_request_expires` (404),
  `test_pending_requests_are_capped` (403), `test_a_cross_origin_pairing_is_refused`,
  `test_the_hub_s_own_origins_may_pair`, `test_a_revoked_client_is_refused` (401) and
  `test_a_paired_client_s_cross_origin_post_is_refused`.
- **Host** (slice 7a): `shelter/supervisor/host.py` raises `NotImplementedError` for
  `route` and `public_route`; wire them to the routes, removed when the connection stops.
- **Health:** v2's `with_ui_problem` (in `hub/…/health.py`, in git at `0592b55`; slice 7a
  moved the rest into `shelter/supervisor/health.py`) returns: a connection whose plugin's
  UI is broken is `degraded` with the UI's problem.
- **Done when:** a test plugin serves bytes and a streamed body through a route; a guest
  is refused an owner route; a public route answers without a token; an `OAuthLogin`
  finishes a login through its route; the pairing routes pass the tests above.
- **Sessions** (slice 9): slice 9 moved `http/auth.py` and `http/ws.py` (`ws_router`)
  into `shelter/http/`, with `Auth` unchanged. Its `View` takes a `shelter.sessions.Uis`
  (`out(plugin) -> UiOut | None`, with every page) and gives a guest only the pages for
  guests; `PluginUis` implements it. The UI's problem on the wire is the health the `View`
  reads from `Supervisor.health`.
- **From 15a:** a UI's manifest is `{entry, css, sdk, pages}`; `sdk` is 3 (`SDK_MAJOR` in
  `web/sdk/vite.ts`), and each page is `{id, title, icon, guests}`. A guest gets only the
  pages with `guests`.
- **From 16a:** the shell reads the pairing routes' answers as `PairStartOut` and
  `PairCheckOut` (with `PairingStatus`), and the `pairing` channel's body (slice 10) as
  `PairingNotice` of `PendingOut`, written by hand into `web/sdk/src/wire.gen.ts` from v2's
  models. The kernel's models take these names, so typegen (slice 14b) writes them with no
  rename.

### 14a. Kernel: the app, the admin socket and the CLI
- **Build:** the hub's assembly and its `running` life. The admin socket serves the
  operation entry point as an owner. The CLI: `serve`, `clients`, `backup`, `service`.
- **Architecture:** §5, §11.
- **From v2:** `hub/…/hub.py`, `app.py`, `admin.py`, `cli.py`, `backup.py`, `service.py`,
  `tailscale.py`, with `test_hub.py`, `test_admin.py`, `test_serve.py`, `test_backup.py`,
  `test_service.py` and `test_issues.py`.
- **Done when:** `shelter serve` runs an inline plugin; `shelter clients approve` pairs the
  first owner through the socket; every `shelter clients` command calls an operation.
- **Processes:** `serve` picks `SystemdRunner(run_command, hub=hub_key(data_dir))`, or no
  runner for `SHELTER_PROCESSES=off`. `test_service.py` uses `kernel/tests/fake_systemd.py`.
- **Makefile:** `tailscale` returns (`shelter service tailscale`).
- **Sessions** (slice 9): the assembly builds `View(plugins=, supervisor=, registry=,
  uis=)` and `Sessions(view=, supervisor=, registry=, clients=, version=, locale=)`, runs
  inside `async with sessions.running():` (it watches the registry, the supervisor and
  revocation with `PairedClients.watch_revoked`), and mounts `ws_router`. Port v2's
  `test_revoking_over_the_admin_socket_closes_the_client_s_sockets` (`test_ws.py`, in git
  at `979f1f3`) with the admin socket.
- **Supervisor** (slice 7a): the assembly builds `Supervisor(plugins, database, registry,
  clients, http, clock=, hub=config.hub, processes_dir=paths.runtime_dir / "processes",
  runner=)` with `shelter.discovery.installed()`, and runs inside `async with
  supervisor.supervising():`, which restores the last states, starts the connections and
  runs the persister (architecture §5.1). `supervisor.operations` is the one `Operations`.
- **HTTP** (slice 13): `shelter.http.install_http(app, pairing=, clients=,
  routes=supervisor.routes, uis=supervisor.uis, public_url=)` installs pairing, `/c/`, the
  plugin UIs and the static files, and returns the `Auth`. The app factory makes
  `FastAPI(lifespan=…)`, calls it, then includes `ws_router(sessions, clients, auth)` with
  that `Auth`. `kernel/tests/hub_http.py` serves an app in process or on a socket.
- **Plugin UIs** (slice 13): the assembly passes `supervisor.uis` (`PluginUis`, which
  loads in `supervising()`) to `View(uis=)`; its `served(plugin, role)` gives the wire's
  `UiOut` with the pages that role may see. `Supervisor.health` carries a broken UI's
  problem.
- **Kernel operations** (slice 12): the assembly calls `shelter.admin.add_admin_operations(
  supervisor, view, clients, pairing)` once, with the sessions' `View`.
- **Channels** (slice 10): the assembly calls `add_kernel_channels(supervisor.channels,
  pairing)` with the one `Pairing`, which serves `ping` and `pairing` for the hub's life.
- **Issues** (from slice 12): v2's `hub/tests/test_issues.py` returns with the wire's
  error map: a refused `connections.add` or `connections.change` gives `ErrorOut.issues` at
  the item, the nested field (with its type and ctx) or the root (an empty loc); an
  operation's bad argument gives its issue; any other refusal gives no issues.

### 14b. Kernel: typegen
- **Build:** `shelter typegen` writes each package's state types and operations, the wire's
  models and the forms corpus.
- **Architecture:** §5.4, §8 (typed calls).
- **From v2:** `hub/…/typegen.py`, `forms/corpus.py`, `web/scripts/typegen.mjs`,
  `typegen.d.mts` and `typegen.test.ts`, with `test_typegen.py`.
- **Done when:** typegen prints the wire models and a plugin's operations; `make lint` fails
  on a stale generated file.
- **Makefile:** `typegen` and `typegen-check` return with `web/scripts/typegen.mjs` and its
  test (moved from slice 15a: they need `shelter typegen`); `lint` runs `typegen-check`
  again. Typegen replaces the hand-written `web/sdk/src/wire.gen.ts` of slice 15a, and
  writes each UI package's `src/types.gen.ts` with its operations map (`{"<op id>": {args,
  result}}`, as the SDK's `operations<Ops>()` reads it). `json-schema-to-typescript`
  returns as a devDependency of `web/package.json`, which slice 16a brought back without
  it.
- **Forms corpus:** `hub/…/forms/corpus.py` comes with `typegen.py` (slice 12 ports the
  rest of `forms/`). Typegen writes `web/sdk/src/forms/corpus.gen.json` again from it, and
  `typegen-check` covers it.
- **Wire:** typegen reads `HubMessage` and `ClientMessage` from `shelter.wire`.
- **Typegen** of operations: the plugins' specs are `operations.catalog.operations()`; the
  kernel's are not in it, so read them with `OperationCatalog.find` or add a lister.
- **Kernel operations** (slice 12): typegen writes their results for the shell (slice 17):
  `ConnectionAdminOut` (a `ConnectionOut`), `SetupOut`, `PluginOut`, `SettingsOut` and
  `SuggestionOut` from `shelter.admin.models`, and `ClientOut` and `PendingOut` from
  `shelter.wire`.

## The web on v3

### 15a. SDK: the host, typed calls and the Vite preset
- **Build:** `web/sdk` returns from the quarry with what a plugin UI runs on: the wire's
  messages, `HostState` on the v3 wire, `call(target, op, args)` and `useQuery` typed from
  a package's generated operations, `useEvent`, `routeUrl`, the `PluginUi` shape of §8,
  i18n, tones, the test host, and the Vite preset with pages in the manifest. Exports that
  nothing imports are dropped. The wire's types are one module, `web/sdk/src/wire.gen.ts`,
  written by hand to §5.4 in the shape typegen emits, until slice 14b generates it.
- **Architecture:** §5.4, §8, §11. Updates `docs/ui.md` §7.
- **From v2:** `web/sdk/`: `package.json`, `vite.ts`, `tsconfig.plugin.json`, and of `src/`
  `host.ts`, `hooks.ts`, `source.ts` (as `useQuery`), `errors.ts`, `http.ts`, `i18n.ts`,
  `time.ts`, `tone.ts`, `testing.tsx`, `test-setup.ts`, with their tests.
- **Makefile:** the root `vitest.config.ts` returns from `v2/`, and the root `test` script
  (`vitest run`) runs it. Its projects are globs (`web`, `web/sdk`, `interfaces/*/ui`,
  `plugins/*/ui`, `webos/app`, the launcher) so each UI joins the run when its slice
  brings it back, with no edit. `make check` runs `npm test` and the typecheck once a
  workspace exists. The npm versions come from `v2/package-lock.json`. `typegen` and
  `typegen-check` need `shelter typegen`, so they return in slice 14b.
- **Done when:** the SDK's own tests pass; a wrong argument to `call` is a type error in a
  test fixture; a plugin UI's build lists its pages in its manifest.

### 15b. SDK: components and forms
- **Build:** the design system returns: `components/ui`, the compositions of
  `components/shelter` that are not media (slice 28), `forms/` with its corpus,
  `ui/markdown`, `Qr`, `steps`, `lib/utils`, the theme and the Tailwind preset.
  `RangeSlider` and `ColourSwatches` read a `Range` and a list from the entity's state (V5)
  where v2 read `ranges` and `options`; `DataTable` and `TimeSeriesChart` draw the state of
  `useQuery`; `stepLabel` labels a `Call` (`{target, op, args}`). Exports that nothing
  imports are dropped (§11).
- **Architecture:** §8, §11. Updates `docs/ui.md` §6.
- **From v2:** the rest of `web/sdk/` but `src/media/` and the media components.
- **Done when:** their tests pass; the Vite preset's test builds a fixture that draws SDK
  components.
- **From 15a:** `useQuery` does not check a result's `kind`, so `DataTable` and
  `TimeSeriesChart` refuse data of another kind and a reply that is not data (v2's
  `source.test.tsx`: "data of another kind is an error", "a reply that is not data is an
  error"). `i18n.ts` keeps `useSdkT`, the strings of these components. `DialogSize` is in
  `plugin-ui.ts`; `ResponsiveDialog` takes it from there. The form spec's types, and
  `SeriesData` and `TableData` with their parts, join `wire.gen.ts` by hand from v2's
  `api.gen.ts`, as slice 15a wrote the wire's; typegen replaces them (slices 14 and 25).
- **Package:** slice 15a left these out of `web/sdk/package.json` (v2's file, in git at
  `0f29c11`), and this slice puts them back: the exports `./ui/*`, `./shelter/*`,
  `./lib/utils`, `./tailwind.css` and `./theme.css`, and the dependencies `radix-ui`,
  `recharts`, `react-hook-form`, `zod`, `cmdk`, `sonner`, `vaul`, `clsx`,
  `class-variance-authority`, `tailwind-merge`, `qrcode-generator`, `tailwindcss`, `tw-animate-css` and `postcss`, at v2's versions.
  `hls.js` goes to `@shelter/media` (slice 28). `embla-carousel-react` does not return:
  Carousel had no caller (architecture §11).
- **Components:** of `components/shelter/`, this slice takes `Breadcrumbs`, `Choices`,
  `ColourInput`, `ColourSwatches`, `ConfirmDialog`, `DataTable`, `TimeSeriesChart`,
  `QueryCard`, `focus.ts`, `IconButton`, `Icon`, `layout`, `List`, `Markdown`, `Page`,
  `Photo`, `RangeBars`, `RangeSlider`, `repeat.ts`, `ResponsiveDialog`, `media-query.ts`
  (a CSS media query, which `ResponsiveDialog` uses), `ScrollRegion`, `states`, `values`
  (`Stat`), and the tests `data`, `List`, `shelter` and `Photo`. Slice 28 takes
  the rest. Of the mixed tests, this slice takes the cases of its own components:
  `parts.test.tsx` but `PlayerCard`, `places.test.tsx` but `MediaToolbar`, and
  `remote.test.tsx`'s `IconButton` and `repeat` cases. `SearchField`, `ValueRow`, Avatar
  and Carousel had no caller and do not return (architecture §11), nor do
  `media-pages.test.tsx`'s `SearchField` cases.

### 16a. Shell: the store, the loader, slots and pages
- **Build:** the `web` workspace returns with what draws a plugin UI: the store on the v3
  messages, the socket, the loader of every plugin UI in view, the card, detail and page
  slots with the fallback by type, the card frame, and the pages this client sees from the
  connections' manifests. Each page shows while a connection of its plugin runs, once per
  such connection, and gets that connection; a guest sees only `guests` pages. A slot
  binds `useOpenPage` to its entity's or page's connection.
- **Architecture:** §5.4, §8. Updates `docs/ui.md` §7 and §8.1–§8.3.
- **From v2:** `web/package.json`, `tsconfig.json`, `tsconfig.node.json`,
  `vite.config.ts`; of `web/src/core` all but `agent.ts` and `speech.ts` (slice 23),
  `push.ts` (slice 21), and `mount.tsx`, `worker.ts` and `themeColor.ts` (16b); of
  `web/src/host` all but `expose.ts`, `sources.ts`, `Connection.tsx` and
  `scrollMemory.ts` (16b); `web/scripts/check-styling.*`, `no-tv.test.ts`,
  `theme.test.ts`.
- **Makefile:** `lint` runs the styling check (`web/scripts/check-styling.mjs`).
- **Done when:** the unit tests of `core` and `host` pass; an entity with no card of its own
  type draws its interface's.
- **From 15a:** the store implements the SDK's `HostState`: `entities` with each one's state
  from the `state` messages, `call` and `query` with a target, `watch` for topics and
  `watchEvents` for `event` messages. A `connection` message keeps the known state of each
  entity it still lists until that entity's next `state` message, so a card does not
  blink. The root `vitest.config.ts` moves from `web/sdk/tsconfig.node.json`'s
  `include` to `web/tsconfig.node.json`'s, as in v2.

### 16b. Shell: the dashboard, navigation, the screens and the build
- **Build:** the dashboard, the frame, navigation, the command palette, the approve
  screen, the toasts and the entry; the build (the shims, the web app manifest and worker,
  the brand icons). The palette lists the scenes once slice 20 brings the automations
  back; until then it lists pages and entities.
- **Architecture:** §5.4, §8. Updates `docs/ui.md` §8.1 and §8.2.
- **From v2:** the rest of `web/src/core` and `web/src/host` named in 16a, `web/src/dashboard`,
  `web/src/mobile` but `settings/` (slice 17) and `MiniPlayer` (slice 34),
  `web/src/styles`, `web/src/sw.js`, `web/index.html`, `web/public`, and of `web/scripts`
  `build-shims.mjs`, `pwa.*`, `brand-icons.mjs` and `entry.test.ts`.
- **Package:** slice 16a left these out of `web/package.json` and `web/vite.config.ts`
  (v2's files, in git at `067d9da`), and this slice puts them back at v2's versions: the
  scripts `dev`, `build` and `preview`; the dependencies `@dnd-kit/core`,
  `@dnd-kit/utilities`, `@fontsource-variable/geist`, `@fontsource-variable/geist-mono`,
  `@fontsource/commissioner`, `react-grid-layout`, `sonner` and `zod`; the dev dependencies
  `@resvg/resvg-js`, `@tailwindcss/node`, `@tailwindcss/oxide` and `@tailwindcss/vite`; and
  in the Vite config the `tailwind()` and `pwa()` plugins and the dev server's `/api` proxy
  to the hub. `qrcode-generator` does not return to the shell: only the SDK's `Qr` imports
  it. `use-stick-to-bottom` is the chat's (slice 23).
- **Makefile:** `build` and `dev-web` return.
- **Done when:** the unit tests of the dashboard, the frame, navigation, the palette, the
  approve screen and the history marks pass; `npm run build` builds the shell;
  `build-shims.mjs` writes the shims under `SDK_BASE` (`/sdk/v3`) from `SHARED_MODULES` in
  `web/sdk/vite.ts`.

### 16c. Shell: the Playwright fake hub and the screen tests
- **Build:** the Playwright fake hub on the v3 wire. No plugin UI is in the repository
  before slice 18, so the fake hub serves a fixture UI of its own.
- **Architecture:** §5.4, §8. Updates `docs/ui.md` §12.
- **From v2:** `web/playwright.config.ts`, `web/e2e` (the shell, dashboard and cards specs
  and their helpers; each other spec goes with its slice).
- **Package:** the scripts `e2e` and `e2e:baseline`, `tsc -p e2e/tsconfig.json` in
  `typecheck`, and the dev dependency `@playwright/test`, at v2's versions (in git at
  `067d9da`).
- **Makefile:** `ui-e2e` and `ui-baseline` return; `install` installs Playwright's
  Chromium again; `check` runs `ui-e2e`. Baselines stay git-ignored, as v2's. The port
  comes from the environment, so worktrees do not clash.
- **Done when:** the e2e shell, dashboard and cards specs pass against the fake hub.
- **From 16b:** the specs go to these slices: `shell`, `dashboard` and `cards` here, with
  `checks.ts`, `hub.ts` and `tsconfig.json`; of `player.spec.ts`, "the command palette finds
  an entity" here (the palette is 16b's), opened from Home, and the rest in 34;
  `settings` in 17; `automations` in 20; `chat` in 23; `cluster` in 25; `news` and
  `news.ts` in 26; `media` and `gallery.ts` in 28; `jellyfin`, `jellyfin.ts` and
  `film.webm` in 35b; `spotify` and `spotify.ts` in 36b. v2's `cards.spec.ts` drew the
  plugins' cards; here it draws the fixture UI's at each size, and each plugin's cases
  return with its slice. `gallery.ts` shows how to write a UI module against the shell's
  shared modules, as the fixture UI is.

### 17. Shell: settings and setup actions
- **Build:** the Connections screen (forms, suggestions, enable, remove, guest overrides)
  with each connection's setup actions as buttons, clients, pairing. The buttons come from
  `setup: [{op, description}]` in `connections.list` (slice 12); a button's text is the
  operation's description.
- **Architecture:** §4.7, §8. Updates `docs/ui.md` §8.5.
- **From v2:** `web/src/mobile/settings/`.
- **Done when:** the settings tests and e2e spec pass; a setup action that returns
  `OpenUrl` opens it.
- **From 16b:** until this slice the `settings` route draws the not-found state and its
  header says so; the navigation and the palette already link to it, with the pending
  count. `Settings` and its title return in `web/src/mobile/App.tsx` (v2's, in git at
  `c676429`). `RoleChoice` is in `web/src/mobile/RoleChoice.tsx`, for the approve screen;
  `Pairing.tsx` imports it and drops its own copy.
- **From 16c:** the fake hub answers the `pairing` channel with no request; the e2e spec's
  pending requests, clients, connections, plugins, suggestions and the `forms` and `cases`
  corpus return to `web/e2e/hub.ts` from v2's (in git at `e7a791c`), each `call` with its
  namespace as target.
- **From 14b:** `web/sdk/src/wire.gen.ts` has `KernelOperations`, the map of the kernel's
  operations with their results (`ConnectionAdminOut`, `PluginOut`, `SuggestionOut`,
  `ClientOut`, `PendingOut`); the settings call them through
  `operations<KernelOperations>()`.

### 18. Weather (tracer bullet)
- **Build:** the first plugin end to end, in the layout of §4.8: the connection, the
  forecast entity, its card. It proves the SDK, the kernel, the wire and the shell
  together before the rest is ported.
- **Architecture:** §4, §4.8, §8.
- **From v2:** `plugins/weather/`.
- **Forms:** v2's `hub/tests/test_form_plugins.py` moves to `kernel/tests/` (slice 12 left
  it in `v2/`: no plugin was installed). Here come its tests over every installed plugin
  (settings compile without JSON, operations are JSON only where any value goes, no help
  holds an example) and weather's cases; each later plugin slice adds its own cases and
  its id to `test_every_shipped_plugin_is_installed`. v2's filter of `single` plugins goes
  (V14). Slices 19 and 22b came first: add `automation` and `agent` to that test, and drop
  `test_its_settings_form_has_no_json` of `plugins/automation/tests/test_automation.py`,
  which the test over every plugin covers.
- **Done when:** its tests pass in a real hub; the card shows in the shell from a running
  `shelter serve`; anything the tracer had to change in core or the kernel is in the
  architecture.
- **From 16a:** `web/scripts/no-tv.test.ts` checks the shell's and the UIs' paths as one
  set, since no plugin UI was in the repository. With weather's UI back, it checks each
  pathspec again (`it.each`, v2's form), with `interfaces/*/ui/*` joining in slice 28.
- **From 16c:** the fake hub serves the fixture plugin only. It serves each plugin's UI
  build again from here, as v2's `web/e2e/hub.ts` did (`UI_DIRS`, in git at `e7a791c`).
  Each later slice whose e2e spec needs a part of v2's fake hub (its entities, pages,
  results, channels and routes) takes that part back from the same file onto the v3 wire.
- **From 16c:** v2's `web/e2e/cards.spec.ts` draws the forecast card (`weather.home`) at
  each size; it returns here, on the fake hub of slice 16c, with its entity in `SIZED`.
- **From 14b:** the SDK's form tests read the shipped plugins' forms from `shippedForms`
  (`web/sdk/src/forms/fixtures.tsx`): the generated corpus's, and v2's frozen copies in
  `web/sdk/src/forms/unported-plugins.json` for the plugins not ported yet. Each plugin
  slice deletes its plugin's entry there (slice 19 did for `automation`, so this one does
  for `weather`): `make typegen` writes it into
  `corpus.gen.json` from `SHIPPED_VALUES` (`shelter/forms/corpus.py`). Weather's
  `ui/src/types.gen.ts` (its state types and `WeatherOperations`) comes from `make typegen`
  once `plugins/weather/ui/src` exists.

## Agent, automations and notify

These come before the device plugins: they use the hub door, the catalog and collections
hardest, so they find what the SDK lacks while it is cheap to change.

### 19. Automations: model, triggers and runs
- **Build:** the model, the store on collections, state, time and sun triggers, the new
  event trigger, conditions, references, runs through `hub.call`.
- **Architecture:** §7.3.
- **From v2:** `hub/…/automation/` (all but the operations and the UI), into
  `plugins/automation/`: the plugin id stays `automation` (architecture §4.8).
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (slice 18 moves the file).
- **Store:** the collections of `kernel/tests/test_store.py`. Each store call is its own
  transaction: keep a run before anything that refers to it, and delete an automation
  before its runs, so a crash leaves only orphan runs, which nothing lists and the next
  prune drops (runs first could leave an automation that fires again after a restart).
- **Done when:** v2's `test_automation.py`, `_triggers.py` and `_thresholds.py` pass; an
  emitted event fires an automation.
- **Built:** the plugin `automation` (`plugins/automation/`). Its `automation` entity has
  its state only, so each automation's summary, next run and last run show. `save`,
  `delete`, `enable`, `run`, `runs` and `definition` are plain methods of the connection;
  the tests call them and parse `save`'s arguments as an operation will. v2's tests of
  what only an operation does wait for slice 20.

### 20a. Automations: operations, the entity's operations and the catalog's events
- **Build:** `save`, `operations` and `events` as the connection's operations; `run`,
  `enable`, `delete`, `runs` and `definition` as the `automation` entity's.
- **Architecture:** §4.4, §7.3.
- **From v2:** the decorators and descriptions of the operations, and `step_operations` and
  `StepOperation` of `steps.py`, in git at `86f6f9e` (`v2/hub/src/shelter/automation/`);
  `hub/tests/test_automation_editor.py`.
- **Operations:** the connection's plain methods become operations, and the entity gets
  those that act on one automation (`run`, `enable`, `runs`, `definition`, `delete`).
  The plugin's tests then call the operations, and these cases of v2's
  `test_automation.py` return: saving and deleting need a person, guests run scenes only,
  an automation runs a scene, an automation cannot run itself, and the metadata of
  `save`, `delete` and `run`.
- **Result of `save`:** the entity id, a string (v2 returned `{"saved": id}`).
- **Events** (§13): `hub.catalog.types()` lists each entity type with its events and their
  JSON Schema (core, the kernel's catalog), so saving checks an event trigger's type and
  `match` fields; the `events` query gives them to the editor.
- **Forms:** `test_a_step_s_arguments_are_json_at_their_values` of v2's
  `test_form_plugins.py`. A step's form is `catalog.form(op)`: the form spec moves into
  core (`shelter_core.form_spec`), and the kernel compiles it, since a plugin uses the SDK
  only.
- **Steps** (slice 6): `StepOperation.targets` is `catalog.schema`'s `x-shelter-targets`
  (the running ones, as v2's `serving`). The kernel's operations are not in the catalog, so
  `catalog.spec` and `validate` say `NotFound` for one: v2's `refusal` drops its
  `KERNEL_NAMESPACES` check. `validate` raises `NotFound` for an unknown target too.
- **Done when:** v2's editor tests pass on operations; a step saves while its connection is
  down.

### 20b. Automations: the plugin UI, its page and the editor
- **Build:** the plugin's UI: the Automations page, an automation's view and runs, the
  editor, the scene and automation cards.
- **Architecture:** §7.3, §8.
- **From v2:** `hub/…/automation/ui/`, `hub/tests/test_automation_page.py`.
- **From 20a:** the editor reads `save`'s result as the entity id (v2's `draft.ts` read
  `{"saved": id}`). A step's target is `StepOperation.targets`, apart from its form (v2's
  form held it as an argument); `docs/ui.md` §8.5 says so, and drops "`connection` while
  one of two is stopped". An event trigger offers the events of its entity's types from
  the `events` query, and their fields for `match`. The per-automation calls target the
  automation's entity: `automation.automation.run`, `…enable`, `…runs`, `…definition`,
  `…delete`.
- **Page:** v2's page held the automations with triggers, for owners only; scenes stay on
  home, where guests run them (v2's `test_automation_page.py`). In v3 the manifest lists
  the page (§8) and its view filters the entities.
- **From 14b:** v2's typegen listed the automation UI's records (`Run`, `SavedAutomation`,
  `StepOperation`, `SHIPPED_RECORDS`) and the `automation.Automation` contract type. In v3
  they reach `plugins/automation/ui/src/types.gen.ts` as the result types of its queries and
  its state types. A record that no operation returns goes into `Plugin(..., models=[...])`
  (slice 21).
- **From 23a:** `refusal()` refuses an operation with `meta.ui` False, so a
  hand-written step cannot call `agent.forget`; test it.
- **Done when:** v2's editor and page tests (vitest, and `test_automation_page.py` or its
  behaviour shown in the kernel's page tests) pass.

### 20c. Automations: scenes in the palette and the screen tests
- **Build:** the shell's scenes in the command palette, the fake hub's automations and the
  Playwright screens of the Automations page and the automation cards.
- **Architecture:** §8.
- **From v2:** `web/e2e/automations.spec.ts`.
- **From 16b:** the command palette lists the scenes again and runs one with the
  automation's `run` operation, then says "Ran {name}" (v2's `web/src/mobile/Palette.tsx`,
  in git at `c676429`), with the scene case of v2's `Shell.test.tsx` ("finds a page, an
  entity and a scene", and a guest seeing "Movie night"). The shell calls the plugin
  `automation`, so it joins `SHELL_PLUGINS` in `web/scripts/typegen.mjs`.
- **From 16c:** v2's `web/e2e/cards.spec.ts` draws the `automation.bedtime` card at each
  size; it returns here, on the fake hub of slice 16c, with its entity in `SIZED`. The fake
  hub's `automations` option returns (v2's `web/e2e/hub.ts`, in git at `e7a791c`): the
  `automation.morning` entity, `DEFINITIONS`, `SET_LIGHT`, and the results of
  `automation.automation.runs`, `automation.operations` and `automation.automation.definition`,
  with the Automations page.
- **Done when:** v2's e2e spec and the scene case of `Shell.test.tsx` pass, and the
  `automation.bedtime` card draws at each size.

### 21. Notify
- **Build:** the push sender, subscriptions as a collection, `push`, and `subscribe`,
  `unsubscribe`, `key` and `test` as operations. The shell's push settings call them.
- **Architecture:** §7.4.
- **From v2:** `hub/…/notify/`, `web/src/core/push.ts`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Store:** `subscriptions` grouped by client, by the endpoint's SHA-256, as
  `kernel/tests/test_store.py` maps it.
- **Done when:** v2's `test_notify.py` passes on operations; a revoked client's
  subscription is dropped.
- **From 17:** v2's `Notifications` section of `web/src/mobile/settings/Devices.tsx` (the
  switch and the test push, in git at `80d694c`, `v2/web/src/mobile/settings/Devices.tsx`)
  returns under Devices with `push.ts`; slice 17 ported the paired devices only. The
  `push.*` messages are still in the shell's catalogs.
- **From 14b:** v2's typegen wrote the push switch's bodies (`PushInfo`,
  `PushSubscriptionIn`, `PushUnsubscribeIn`, `PushTestIn`, `PushSent`) into the SDK's
  types. In v3 they are the arguments and results of notify's operations (§7.4), not route
  bodies. Build `Plugin(..., models=[...])` in core: the models a plugin's UI or the shell
  reads that no operation returns. Typegen writes them with the plugin's types, and writes
  the types and `<Name>Operations` of each plugin the shell calls (notify, agent,
  automation) into `web/src/core/<plugin>.gen.ts`, which `make typegen-check` covers.

### 22a. Agent: the model, the store and the snapshot
- **Build:** the package `plugins/agent` (`shelter-agent`) with its settings, the LLM
  client and its messages, the records and the store on collections, and the home
  snapshot. Leaf modules only: `PLUGIN` and the connection come in 22b.
- **Architecture:** §4.6, §4.8, §7.1.
- **From v2:** `hub/…/agent/llm.py`, `messages.py`, `records.py`, `store.py`,
  `snapshot.py`.
- **Settings:** v2's `LLMSettings` and `AgentSettings` (in `hub/…/config.py`, in git at
  `7e940ae`; slice 4 removed them) become the agent connection's settings, with v2's
  `test_config.py` cases for them: the API key stays secret, `max_rounds` is bounded.
  v2's `[agent] enabled` is the connection's own enabled state (V14).
- **Forms:** the settings compile to a form without JSON (v2's
  `test_a_plugin_s_settings_compile_without_json` for this plugin; slice 18 moves the
  file, and the agent's id joins `test_every_shipped_plugin_is_installed` once 22b gives it
  `PLUGIN`).
- **Store:** `sessions`, `agent_runs` and `facts`, as `kernel/tests/test_store.py` maps
  them (the agent's own tests then take over those queries). A fact's id becomes a string.
  Each store call is its own transaction: keep a run before its session's time and count,
  and delete the session before its runs, so a crash leaves only orphan runs, which the
  next prune drops; prune also counts again the runs of the sessions it keeps. Keep the
  facts cap under a lock in the agent: v2 counted and added in one transaction.
- **Snapshot:** reads `EntityInfo` and `EntityState` from the hub door.
  `test_agent_snapshot.py`'s TV case uses a test subclass of `TvState` that carries
  `devmode_hours_left` (LG's, slice 29).
- **Done when:** v2's `test_agent_llm.py`, `test_agent_store.py` and
  `test_agent_snapshot.py` pass, with the settings' cases.

### 22b. Agent: the loop, tools and the confirmation relay
- **Build:** the connection and `PLUGIN`, the loop, tools from `hub.catalog`, calls as the
  asking client, the confirmation relay, `state`, `show`, `remember`, `forget`, the
  prompt, the daily limit.
- **Architecture:** §4.4, §7.1.
- **From v2:** `hub/…/agent/agent.py`, `run.py`, `events.py`, `steps.py`, `tools.py`,
  `prompt.py`. `steps.py` drops its `_memory` lock: the store holds the facts cap (22a).
- **Tools** (slice 6): a tool's schema is `catalog.schema(op, caller=<the asking
  client>)`: for a guest it lists only the targets and values guests see, and refuses an
  operation not for guests (v2 filtered by role). Its targets are `x-shelter-targets`. v2's
  toolset also carried the guidance of the plugins with a running connection
  (`Operations.running_plugins`); the hub door has no member for it yet: decide where it
  comes from here.
- **Relay:** a `confirm` operation is refused by the kernel; the agent sends the call to
  the asking client through a seam that slice 23's channel implements, and calls again
  with `confirmed=True` only after the person's answer. Tested with a double at that seam.
- **Off:** v2's `test_a_guest_asking_while_the_agent_is_off_is_told_it_is_off` is a
  disabled agent connection, whose channel is gone (V14, slice 23).
- **Done when:** v2's `test_agent.py` passes; a `confirm` operation runs only after the
  person's answer.

### 23a. Agent: the channel and the history operations
- **Build:** the `agent.chat` channel, the history operations on the agent's connection,
  and the bodies a client reads of them in the agent's `Plugin(models=[...])`.
- **Architecture:** §4.5, §7.1.
- **From v2:** `hub/…/agent/channel.py`, `admin.py`, `wire.py`, with
  `test_agent_channel.py`.
- **Operations:** v2's kernel operations `agent.runs` (dropped in 38b and 38c, §11),
  `agent.conversations`, `agent.conversation`, `agent.delete_conversation`, `agent.facts`
  and `agent.forget` become operations of the agent's connection, owner-only and no agent tools. Their ids
  stay; their target is the agent connection. A fact's id is a string (22a).
- **From 22b:** the channel implements the run's `Relay` (`shelter_agent.run`): `emit`
  sends each `AgentEvent`, and `confirm` asks the client to approve a call (with
  `client.request`) and returns its answer; the run bounds the wait. v2's `Agent.decide`
  and `Run.waiting` are gone with it. `Agent` keeps `refusal`, `model`, `conversation`,
  `new_conversation` and `delete_conversation` for the channel and the history
  operations. An event's call is `target`, `op`, `args`, as a step's. The model double is
  `plugins/agent/tests/scripted_model.py`, and `agent_home.py` runs an agent connection in
  a hub. Port v2's `test_a_guest_asking_while_the_agent_is_off_is_told_it_is_off` as: a
  disabled agent connection has no `agent.chat` channel, so a guest's request is refused.
- **From 14b:** v2's typegen wrote the `agent` channel's messages (`AgentMessage`,
  `AgentRequest`), `ConversationOut`, `ConversationDetailOut` and `Fact` into the SDK's
  types. They go into the agent's `Plugin(..., models=[...])` (built in slice 21).
- **Done when:** v2's `test_agent_channel.py` passes on the agent connection; a disabled
  agent connection has no `agent.chat` channel.

### 23b. Chat: the agent store and the hub's wiring
- **Build:** the shell's agent store and speech, wired into the hub's store, and the
  palette's "Ask…" group.
- **Architecture:** §8.
- **From v2:** `web/src/core/agent.ts` with `agent.test.ts`, `core/speech.ts`.
- **Typegen:** `agent` joins `SHELL_PLUGINS` in `web/scripts/typegen.mjs`, so typegen
  writes the models of 23a with `AgentOperations` into `web/src/core/agent.gen.ts` for the
  chat. The store takes its types from there.
- **The hub's wiring:** v2's `core/hub.ts` (in git at `067d9da`) wired the agent store,
  and slice 16a left it out: `useAgent` from `createAgentStore` with `send`, the store's
  `locale`, `speak` and `stopSpeaking`; `connected()` on each `hello`; `disconnected()` on
  every status but `online`; and each message on the agent's channel to its `handle`. It
  returns with the chat. The channel is `<agent connection>.chat`: the store finds the
  running connection of the `agent` plugin, and opens its channel; with none, the agent is
  off.
- **From 16b (palette):** the palette's "Ask…" group (owner) with `useAgent`'s `send`
  (v2's `Palette.tsx`, in git at `c676429`), with the "Ask the assistant" case of v2's
  `Shell.test.tsx`.
- **Done when:** v2's `agent.test.ts` passes on the agent connection's channel, and the
  "Ask the assistant" case passes.

### 23c. Chat: the view
- **Build:** `web/src/chat`, shown while an agent connection runs.
- **Architecture:** §8. Updates `docs/ui.md` §9.
- **From v2:** `web/src/chat` (with `elements/` and `Chat.test.tsx`), `web/e2e/chat.spec.ts`.
  Slice 16a dropped `cardBox` from `host/CardFrame.tsx`, which only the chat's cards used
  (v2's, in git at `067d9da`); it returns with them.
- **Package:** `use-stick-to-bottom` returns to `web/package.json` at v2's version (v2's
  file, in git at `067d9da`).
- **`useChannel`:** the SDK gets a hook for a connection's channel only if the chat or a
  plugin page needs one; then it joins the architecture §8's list of hooks.
- **From 15b:** `Chat.test.tsx`'s "step labels name the target and skip ids" is in the
  SDK's `steps.test.ts` now, on a `Call`; the chat test drops it. A run's step reaches
  `stepLabel` as a `LabelledStep` (`{target, op, args}`, with a null target for the agent's
  own tools).
- **From 16b:** the navigation lists Chat for an owner while an agent connection runs; until
  this slice the `chat` route draws the not-found state. The chat returns in
  `web/src/mobile/App.tsx` with its title, `ChatActions` in the header, and the frame's
  `scroll` prop (false for the chat, which scrolls its own parts) (v2's `App.tsx` and
  `Frame.tsx`, in git at `c676429`).
- **From 16c:** the fake hub's `agent`, `runs` and `runningClock` options return (v2's
  `web/e2e/hub.ts`, in git at `e7a791c`): the agent connection's `chat` channel's status
  with the saved runs.
- **From 23b (review):** in v2 a guest could open `#/chat` by URL (v2's `App.tsx` had no
  owner guard on the route), and ask while the agent's `guests` setting was on. The chat
  route stays open to guests; the channel's status decides whether they may ask
  (`offText` covers `permission_denied`). A test shows it.
- **Done when:** the chat tests and the e2e chat spec pass.

### 23d. Settings: the Agent tab
- **Build:** the Settings Agent tab (from 17).
- **From v2:** `v2/web/src/mobile/settings/Agent.tsx` (slice 17 left it in the quarry),
  `agent` in `SETTINGS_TABS` (`web/src/core/router.ts`) with its icon and `TabsContent` in
  `Settings.tsx` (grid of five), v2's `Settings.test.tsx` case "the assistant tab shows the
  model, forgets a fact and deletes a conversation after confirming", and the e2e
  `assistant` test with the fake hub's `agent.facts` and `agent.conversations` (v2's
  `web/e2e/settings.spec.ts` and `hub.ts`, in git at `e7a791c`). Its calls take the agent
  connection as target. The tab's messages (`settings.agent`, `settings.model`,
  `settings.facts`, `settings.forget`, `settings.conversations`, `conversation.*` and the
  rest) stay in the shell's catalogs for it.
- **Done when:** the Settings case and the e2e `assistant` test pass.

## Device plugins

### 24. Tapo
- **Build:** the `Light` entity with its device facts in the state, `set` and `toggle`,
  the card.
- **From v2:** `plugins/tapo/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass; the card's sliders and swatches read their bounds and
  choices from the state.
- **From 16c:** v2's `web/e2e/cards.spec.ts` draws the Strip light at each size; it returns
  here, on the fake hub of slice 16c, with its entity in `SIZED`, with the case "the detail
  of Strip (min)".

### 25. Kubernetes
- **Build:** the sensor and alert entities, the chart and table queries on the
  connection, the page in the UI. The query results `SeriesData` and `TableData` (with
  `Series` and `TableColumn`) come to core from v2's `core/…/pages.py`, and typegen writes
  them into the SDK's `wire.gen.ts` in place of slice 15b's hand-written copy.
- **From v2:** `plugins/k8s/`, the data models of `core/…/pages.py` (not `Page`, §11).
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests and the e2e cluster spec pass.
- **From 16c:** the fake hub's `cluster` option returns (v2's `web/e2e/hub.ts`, in git at
  `e7a791c`): `CLUSTER_PAGE`, `CLUSTER_ENTITIES` and the results of the three queries.
- **From 14b:** the hand-written copies are `web/sdk/src/query-data.ts` (`SeriesData`,
  `Series`, `TableData`, `TableColumn`, `LocalText`). Add the core models to `wire_file()`
  in `shelter/typegen/__init__.py`, point the SDK's imports at `wire.gen.ts` and delete the
  file.

### 26. News
- **Build:** the feed-group entities, the page and the cards.
- **From v2:** `plugins/news/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests and the e2e news spec pass.
- **From 16c:** the fake hub's `news` option returns (v2's `web/e2e/hub.ts`, in git at
  `e7a791c`), with `news.ts`'s entities, page and images.

## Media

### 27. Interfaces: `shelter-media`
- **Build:** `interfaces/media/`: `StreamSource`, `Library`, `Player`, `Stream`
  (`UrlStream`, `Feed`), `Playable`, `StreamStatus`, the values, `tv.Tv`,
  `audio.AudioOutput`.
- **Architecture:** §6.
- **From v2:** `core/…/media/`, `tv.py`, `audio.py`, `video.py` (the device and URL forms).
- **Done when:** v2's `test_media.py`, `test_tv.py` and `test_audio.py` pass on the
  interfaces; pyright refuses a player that leaves out `play`.

### 28a. Interfaces: `@shelter/media`, the module
- **Build:** the media components and the stream code leave the quarry into
  `interfaces/media/ui`, the package `@shelter/media`. Its `PluginUi` registers the cards
  of `media.player` and `media.stream_source`. The components read the device facts of
  the architecture §6 (`features.seek`, `features.streams`, …) where v2 read
  capabilities. The shell serving it is slice 28b.
- **Architecture:** §8. Updates `docs/ui.md` §6 and §10.
- **From v2:** the media components of `web/sdk/src/components/shelter/`, and
  `web/sdk/src/media/`.
- **Done when:** their tests pass in the new module; `@shelter/sdk` imports nothing from
  it.
- **From 18:** `interfaces/*/ui/*` joins `UI_CODE` in `web/scripts/no-tv.test.ts`.
- **From 15a:** slice 15a took these out of the SDK, because they read a media player:
  `playerTone` and its test (v2's `web/sdk/src/tone.ts` and `tone.test.ts`, in git at
  `0f29c11`), `useOwnPlayer` and the host's `ownPlayer` (v2's `hooks.ts`, `host.ts`), and
  the list cache in `MemoryRoute` (v2's `testing.tsx`). They return in `@shelter/media`.
  The media queries (`media/queries.ts`) call through the SDK's `useQuery` and `call`.
  `useHubQuery` and the paged lists keep their own effect rather than the SDK's
  `useQuery`: that one has no `reload` and drops the old answer while it asks again.
- **Components:** of `components/shelter/`, this slice takes `MediaArt`, `MediaHero`,
  `MediaTiles`, `MediaSearch`, `MediaToolbar`, `SearchHit`, `skeletons`, `paging`,
  `TrackList`, `NowPlaying`, `PlayerCard`, `PlayerControls`, `PlayerPicker`, `SeekBar`,
  `VolumeControl`, `StreamPlayer`, `VideoView`, `VideoFrame`, `Spectrum` (a player's
  bars), `DPad` and `Rocker` (a TV's remote), and the tests `lists`, `media`,
  `PlayerPicker`, `search`, `Spectrum`, `StreamPlayer`, `VideoView`, with the media cases
  of `parts`, `places`, `media-pages` and `remote`. Those four files stay whole in `v2/`:
  this slice moves their media cases only and deletes the rest, which slice 15b copied
  into the SDK (or, for `SearchField`, dropped). `hls.js` becomes its dependency.
- **SDK parts by path:** the media components import by path the SDK parts that its root
  module does not export: `ui/command`, `ui/popover` (with `PopoverAnchor`), `ui/drawer`,
  `ui/toggle-group`, `ui/table`, `ui/progress`, `ui/slider`, `DropdownMenuItem` and
  `useSdkT`. `useSdkT` needs an export path for `i18n.ts` in `web/sdk/package.json`. The
  shell builds `@shelter/media`, so each stays one copy.
- **From 14b:** typegen writes `interfaces/media/ui/src/types.gen.ts` once
  `interfaces/media/ui/src` exists: the state types and `MediaOperations` of every entity
  type the modules of `shelter_media` define (v2 put `Television`, the media values,
  `Stream`, `AudioOutput` and `MediaSort` into the SDK's types).

### 28b. Interfaces: the shell serves and loads `@shelter/media`
- **Build:** `@shelter/media` becomes a second shared module: the shell builds it, puts it
  on `window.__shelter`, and serves its shim under `/sdk/v3/` beside the SDK's; the Vite
  preset leaves it out of plugin bundles. `web/package.json` gains `@shelter/media`.
- **Architecture:** §8. `docs/ui.md` §7.
- **Done when:** a built plugin UI that imports `@shelter/media` draws its parts in the
  shell, in v2's `media.spec.ts` on the fake hub.
- **The shell:** it loads `@shelter/media`'s `PluginUi` as a UI that is always ready,
  ahead of the plugins' in `usePluginUis` (`web/src/host/loader.ts`), so `entryFor` finds
  `media.player` and `media.stream_source` for an entity whose own type has no entry.
- **From 16b:** the shell gives each plugin page a list cache again: `ListCacheContext`
  around `PageSlot`, one `ListCache` per page kept in the shell's memory (v2's
  `web/src/mobile/App.tsx`, `listCache`, in git at `c676429`). v2's `web/e2e/media.spec.ts`
  and its page of SDK parts, `gallery.ts`, return here on the fake hub of slice 16c.
- **From 28a:** `@shelter/media` exports its entries as `mediaUi` (no default export). The
  shell wraps its tree in `MediaClientContext` with the running media connection's id
  (`connection`), so art and live pictures find their routes; `ownPlayer` stays null until
  slice 34. `@shelter/media/testing`'s `MediaRoute` is the page's list cache in tests.

### 29. LG TV
- **Build:** the television entity on `tv.Tv`, the developer-mode renewal, the remote UI.
  Its state subclasses `TvState` with `devmode_hours_left` and `wake` (v2's capability,
  read by its tests). The UI's `can(…)` checks for power, remote, media, channels,
  app_launch and input go: every `Tv` has them. Volume and mute read the `None` fields,
  apps and inputs their lists.
- **From v2:** `plugins/lgtv/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass.
- **From 16b:** v2's `web/e2e/cards.spec.ts` case "the TV's remote, centred in its detail"
  returns here, with the TV's card at each size, on the fake hub of slice 16c.

### 30. PipeWire
- **Build:** the outputs on `audio.AudioOutput`, Bluetooth, the UI. v2's options and
  `connect` capability are the state's `connections`, `players` and `features.bluetooth`.
- **From v2:** `plugins/pipewire/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass.
- **From 16c:** v2's `web/e2e/cards.spec.ts` draws the Speakers output at each size; it
  returns here, on the fake hub of slice 16c, with its entity in `SIZED`, with the case "the
  detail of Speakers (min)".

### 31. Media: the byte proxy
- **Build:** `plugins/media/`: the `image` and `stream` routes, the image cache, the relay
  with its header and type filters, visibility checks.
- **Architecture:** §7.2.
- **From v2:** `hub/…/media.py`, `http/media.py`.
- **Done when:** v2's `test_media.py` and `test_media_stream.py` pass through connection
  routes.
- **From 28a:** `@shelter/media` builds its URLs in `interfaces/media/ui/src/routes.ts`:
  artwork at `image/<library>/<ref>?w=<width>` of the media connection. The route keeps that
  shape, or both change together.

### 32a. Media: the engine, MJPEG and the snapshot
- **Build:** go2rtc through `self.processes`, started with the first feed: its config, the
  machine (programs, the encoder, the network), the engine and the feeds it serves. The
  `live` routes `mjpeg` and `snapshot.jpg`. `streaming(status)` to the source. v2's
  `[streams]` settings become the media connection's.
- **Architecture:** §7.2.
- **From v2:** `hub/…/streams/`, `video/registry.py`, and what is left of `core/…/video.py`
  (`Engine`, `Duplex`, `MjpegStream`; `Video` and `Source` became `StreamStatus` and `Feed`
  in slice 27). A source refuses viewers by raising from `stream` (v2's `Streams.report`);
  v2's registry tests of it are ported here.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** v2's `test_streams.py` and `test_video.py` pass with a test
  `StreamSource` that gives a feed, all but their WebRTC and MSE cases, which slice 32b
  ports.
- **First start** (from slice 14a): v2's hub told `VideoRegistry.settle()` once every
  connection had had its first start (`Supervisor.settled()` on each change, v2
  `hub.py:96,154`), so the engine's first sync, bounded to 20 s, did not hand go2rtc half
  the list. The v3 hub sends no such signal. Decide where it comes from: the media plugin
  watches the hub door (`hub.watch` of `media.stream_source` entities coming) and waits
  until the list is quiet; a member of the hub door or the connection host that says all
  connections have had their first start; or the 20 s bound alone.

### 32b. Media: WebRTC and MSE over GET
- **Build:** the `live` transports that v2 carried with a body: WebRTC and MSE, on the
  engine of slice 32a.
- **Architecture:** §7.2.
- **From v2:** `http/video.py`, `hub/scripts/bench_streams.py`. The benchmark, ported to
  `plugins/media/scripts/`, was removed later; it is at commit `c6185c6`.
- **Done when:** the WebRTC and MSE cases of v2's `test_streams.py` and `test_video.py`
  pass; the tests of `StreamPlayer` and `VideoView` pass on the new transports.
- **Routes are GET only** (§4.5): v2's WebRTC offer (a POST) becomes an operation, and MSE
  (a WebSocket) a streamed GET body. Test what that costs: the codec list moves to the
  query string; go2rtc's MIME type moves into `content-type`, so the handler waits for
  go2rtc's first message within the route's timeout; a failure mid-stream loses the close
  reason that `webos/app/src/live.ts` shows; on a plain-http LAN (HTTP/1.1) each MSE or
  MJPEG body holds one of Chromium's 6 connections per host.
- **From 28a:** `@shelter/media`'s live engine (`stream.ts`, `webrtc.ts`, `mse.ts`) calls
  `live/<source>/webrtc` (a POST), `live/<source>/mse` (a WebSocket), `live/<source>/mjpeg`
  and `live/<source>/snapshot.jpg` of the media connection (`routes.ts`). The first two
  change here with the routes: the offer through the operation, MSE as a GET body, under
  the tests of `StreamPlayer` and `VideoView`.
- **From 32a:** the engine (`plugins/media/src/shelter_media_plugin/engine.py`, `go2rtc.py`)
  gains `webrtc` and `mse` back from v2's `hub/src/shelter/streams/go2rtc.py`, with
  `Duplex` from v2's `core/src/shelter_core/video.py` (both in git at `11a0ec0`), and
  `LiveFeeds` (`live.py`) their guarded calls. The cases left to port, of v2's
  `hub/tests/test_streams.py` and `test_video.py` (in git at `11a0ec0`):
  `test_viewers_reach_go2rtc` (its WebRTC part),
  `test_go2rtc_refusing_a_viewer_is_the_streams_error` (the WebRTC answer),
  `test_mse_relays_go2rtcs_socket`, `test_webrtc_relays_the_offer_and_the_answer`,
  `test_mse_relays_messages_both_ways` and
  `test_mse_refuses_with_the_http_status_as_close_code`. They go into
  `plugins/media/tests/test_go2rtc.py` and `test_live.py`, on the doubles of `live_home.py`.

### 33a. Media: the SDK members the screen needs
- **Build:** a default for each media interface's type parameter, a caller's bound for a
  proxy's plain methods, the 30 s of a source's slow start, and the refusal of a second
  media connection, with the SDK member each needs.
- **Architecture:** §4.4, §5.1, §6, §7.2.
- **Done when:** the notes below hold, each under a test.
- **From 31:** v2's `media.stream` and `media.progress` bounded a source's `stream` at
  30 s ("a source may have to start a transcode") and `progress` at 10 s. In v3 a proxy
  bounds a method that is no operation at the kernel's 10 s (`Proxies.method_timeout`),
  so `stream`, and the `stream/` route's `relay`, now give up after 10 s where v2 waited
  30 s. Decide how a source's slow start gets its 30 s back, and update
  `STREAM_TIMEOUT` in `plugins/media/src/shelter_media_plugin/connection.py` with it.
- **From 35a:** Jellyfin bounds each request at 15 s (`shelter_jellyfin.server.TIMEOUT`),
  and a request that gets 401 logs in again and is sent once more, each step up to 15 s.
  `stream` makes up to three requests in a row (the item, `PlaybackInfo`, and `PlaybackInfo`
  again to burn in a picture subtitle): 45 s, or 135 s at worst with a login before each
  retry. `relay` opens the URL (45 s at worst the same way), then reads a playlist (15 s).
  33 bounds the whole `stream` call and the whole `relay` call, not each request.
- **From 32a:** v2's streams plugin was `single`, and its registry refused a second engine
  (`test_a_second_engine_is_refused`). In v3 each media connection runs its own go2rtc on
  the same ports: the second go2rtc fails to bind, the second connection's API calls reach
  the first go2rtc with the wrong credentials (401), and both connections' `LiveFeeds` send
  each source conflicting `streaming` statuses. §5.1 says such a plugin refuses a second
  connection in `start()`, but the hub door cannot see another connection of its plugin
  (`catalog.plugins()` says only whether one runs). Decide how the media plugin refuses a
  second connection, with the SDK member it needs.
- **From 31:** give the media interfaces' type parameters a default
  (`typing_extensions.TypeVar(..., default=...)`), so `hub.get(Library, …)` is no
  `Library[Unknown]`; then the media plugin's `LIBRARY` and `STREAM_SOURCE` constants go.

### 33b. Media: the screen on a TV
- **Build:** a `Player` per `Tv`, the `media.screen` channel, `play`
  of a `Playable` (an item or a stream source), tracks, progress to the library. The
  players set `features` `streams`, `seek` and `stop`, and `volume` and `muted` (v2's
  screen capabilities): a library's items find their players by them. The message to a
  player (v2's `Stream`, with `kind: live`) is the plugin's own model; it turns a
  `UrlStream`'s relay paths into its `stream/` route. v2's
  `test_a_live_picture_names_its_video` is ported here.
- **Architecture:** §7.2.
- **From v2:** `hub/…/screen/` but what 33c takes.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** v2's `test_screen.py` and `test_screen_watch.py` pass, with `watch` as
  `play`.
- **From 36a:** slice 39's table gains a row for each of v2's generic player steps,
  `media.play`, `media.control`, `media.seek`, `media.volume`, `media.select_track`,
  `media.shuffle` and `media.repeat` (v2's `Player` contract, in git at `edba7b4^`):
  `{op: "media.<op>", args: {player: <id>, …}}` becomes `Call(target=<id>,
  op="media.player.<op>", args={…})`, the `player` argument going; and for v2's
  `screen.watch` (`{player: <id>, video: <camera>}`), `Call(target=<id>,
  op="media.player.play", args={item: <camera>})`. v2's library operations
  (`media.browse`, `search`, `detail`, `home`) were queries, and a v2 step was an action
  only (`automation/steps.py`, in git at `edba7b4^`), so they need no row.
- **From 28a:** the message to a player carries what `StreamPlayer` plays,
  `@shelter/media`'s `PlayerStream` (`interfaces/media/ui/src/stream.ts`): a `FileStream`
  (a `UrlStream` with the plugin's `stream/` URLs) or a `LiveStream` (`stream_source`,
  `title`). The model and that type change together.
- **From 33a:** play gets a source through `hub.get(StreamSource, …,
  timeout=STREAM_TIMEOUT)` (`shelter_media_plugin.connection`), so the whole `stream` call
  has v2's 30 s, as the `stream/` route's `relay` has; `progress` keeps the proxy's 10 s.
- **From 31:** an entity class defined in the media plugin passes `package="media"`, so its
  type id is `media.*`, not `media_plugin.*` (the module is `shelter_media_plugin`).

### 33c. Media: the screen in a web client
- **Build:** a `Player` per web client on the `media.screen` channel, kept through a
  reload and forgotten once its tab has gone. The players set `features` `streams`, `seek`
  and `stop`, and `volume` and `muted` (v2's screen capabilities): a library's items find
  their players by them.
- **Architecture:** §7.2.
- **From v2:** the web clients' part of `hub/…/screen/`, and its `ui/` (the card).
- **Its UI:** a player entry of its own either sets `detail` or registers no card, so the
  detail is `NowPlaying` (slice 34).
- **Done when:** v2's `test_screen_web.py` and the screen UI's `index.test.tsx` pass.
- **From 16c:** v2's `web/e2e/cards.spec.ts` draws the `screen.tv` "Living room TV" player
  card at each size; it returns here, on the fake hub of slice 16c, with its entity in
  `SIZED`.
- **From 33b:** the screen is `plugins/media/src/shelter_media_plugin/screen/`. Its `Hello`
  left out v2's `kind` (`web`), and `Screens` the web player's grace: v2's `web_grace`,
  `Player.left` and `Screens._forget` (`hub/src/shelter/screen/`, in git at `4e86808`). A
  web client's player is a `ScreenPlayer` with no TV, as an `allow_any_screen` one is.

### 34a. Media: the player and the mini-player in the shell
- **Build:** `web/src/player` and `MiniPlayer` return, shown while a media connection
  runs. The shell opens the media connection's `media.screen` channel as a `web` client
  (profile `browser`) on each socket and each start of the connection, and plays what it is
  sent.
- **Architecture:** §7.2, §8. Updates `docs/ui.md` §8.6.
- **From v2:** `web/src/player`, `web/src/mobile/MiniPlayer.tsx`, `web/e2e/player.spec.ts`.
  v2's `core/hub.ts` wired the `ScreenClient` to the socket and the store's `ownPlayer`;
  slice 16a left both out. `MiniPlayer` drew v2's `DetailBody` (the plugin's detail, else
  `NowPlaying`); it draws `EntityDetail` now, and `@shelter/media`'s `media.player` entry
  gives `NowPlaying`. A player entry with a card of its own and no `detail` falls back to
  that card at its largest size, not to `NowPlaying`: such an entry sets `detail`, or
  registers no card so the interface's draws it. v2's `DetailBody` gave `NowPlaying` an
  `onStop` that closed the dialog; the `media.player` detail closes it the same way.
- **Package:** the player brings no package of its own; `web/package.json` has
  `@shelter/media` (slice 28). The player imports nothing else that v2's
  `web/package.json` (in git at `067d9da`) had and slice 16a left out.
- **Done when:** the player tests and the e2e spec pass.
- **From 16b:** the frame's `center` (the header's pill from `md`) and `footer` (the dock
  above the tab bar) return with `MiniPlayer`, both hidden in the chat, and `WebPlayer`
  (v2's `web/src/mobile/App.tsx` and `Frame.tsx`, in git at `c676429`), with the
  mini-player cases of v2's `Shell.test.tsx`. v2 drew `WebPlayer` in `MobileApp`; it sits in
  `Shell` inside `ForMedia` now, as a live picture needs the media connection and the player
  needs `ownPlayer`.
- **From 16c:** the fake hub's `webPlayer` option returns (v2's `web/e2e/hub.ts`, in git at
  `e7a791c`): this client's player entity, the `media.screen` channel's player and film, and
  `screen.watch`, with the `spotify.pc` player the mini-player shows: the one of
  `SPOTIFY_FIXTURES` in `web/e2e/spotify.ts`, not a second copy, as both options may be on
  together and an id is sent once. "The command palette
  finds an entity" is in `web/e2e/shell.spec.ts` already; it drops from `player.spec.ts`.
- **From 35b:** the fake hub's `jellyfin` option serves `film.webm` on the media connection's
  stream route for `jellyfin.library` (`JELLYFIN_STREAM` in `web/e2e/jellyfin.ts`); the film
  that `webPlayer: "film"` plays streams from it.
- **From 28a:** the shell sets `MediaClientContext.ownPlayer` to this client's player
  (v2's store `ownPlayer`).
- **From 33b:** the channel is `media.screen` (`<media connection>.screen`); a screen's
  player is `media.<local id>`, of type `media.screen`. A play command carries a
  `FileStream` or a `LiveStream` (`shelter_media_plugin.screen.messages`); v2's
  `screen.watch` is `media.player.play` with the source as `item`.
- **From 37:** two camera cases of v2's `web/e2e/cards.spec.ts` (in git at `ef900be`) return
  here, on the fake hub's `cards` option with `webPlayer`: "a click on the camera's card
  watches it in the player" (`webcam.camera_default`'s Watch button opens `[data-web-player]`
  on the MJPEG picture with "Turn the sound on"; Esc closes it) and "watching from the
  camera's detail closes it, so the player takes the clicks" (Watch in the detail of
  `webcam.camera_min` closes the detail; "Close the player" closes the player).

### 34b. Media: the TV app
- **Build:** `webos/` returns on the `media.screen` channel and the v3 routes.
- **Architecture:** §7.2, §8. Updates `docs/ui.md` §8.4.
- **From v2:** `webos/`.
- **Makefile:** `tv` returns, with `webos/scripts/package.sh`.
- **Done when:** the TV app builds for Chromium 87 and its tests pass.
- **From 33b:** the channel is `media.screen` (`<media connection>.screen`); a screen's
  player is `media.<local id>` (`media.tv`), of type `media.screen`. A play command carries
  a `FileStream` or a `LiveStream` (`shelter_media_plugin.screen.messages`), and the TV app
  plays a `LiveStream` through the `live/` routes, not v2's `/api/video/<id>/mse`.
- **From 32b:** MSE is no WebSocket now (§7.2). `webos/app/src/live.ts` fetches
  `live/<source>/mse?codecs=<its codecs>` of the media connection and appends the body's
  chunks to a `SourceBuffer` of the body's `content-type` (Chromium 87 reads a fetch body as
  a stream), as `@shelter/media`'s `mse.ts` does. A refusal is the HTTP status and the
  hub's error body. A body that breaks off has no close reason: the TV app shows the
  stream source's `error` from its state instead, as `VideoView` does.
- **From 34c:** `make typegen` writes `webos/app/src/api.gen.ts` once `webos/app/src` is in
  the tree (`TV_TYPES`, `tv_file()` in `shelter/typegen/__init__.py`): `HelloMessage`,
  `ChannelMessage` (v2's `HelloMsg` and `ChannelMsg`), `PairStart`, `PairCheck`,
  `PairStartOut` and `PairCheckOut`. Run it after the `git mv`; it replaces v2's file.
  v2's `Role`, `Locale` and `PairingStatus` aliases are inline now (`HelloMessage["locale"]`).
  The `screen` channel's messages come from `@shelter/media`'s generated file, not
  `api.gen.ts`: `ScreenHello` (v2's `Hello`, its `profile` v2's `ProfileName`),
  `ScreenReport`, `ScreenReply`, `ScreenAssignment` (`{player}`), `ScreenRequest` and its
  `PlayerStream` (`FileStream | LiveStream`, v2's `Stream`). The TV app takes no
  `@shelter/sdk` (ui.md §8.4), so it imports them type-only from a `./types` export of
  `@shelter/media` (`src/types.gen.ts`, which imports nothing), added with the TV app.

### 34c. Media: typegen of the media connection's operations and the screen's messages
- **Build:** typegen writes the media plugin's connection operations and the `screen`
  channel's messages into `@shelter/media`'s `types.gen.ts` (the plugin has no UI package
  of its own), and the TV app's `api.gen.ts`.
- **Architecture:** §8 (typed calls).
- **Done when:** the shell's player and the TV app use only generated screen messages; `make
  lint` fails on a stale one.
- **From 14b:** v2's typegen wrote `webos/app/src/api.gen.ts` (`_TV_MODELS`: `HelloMsg`,
  `ChannelMsg`, the pairing bodies, `Stream` and the `screen` channel's `Hello`, `Report`
  and `Reply`). It returns with the TV app: a second `TypesFile` in
  `shelter/typegen/__init__.py`, and the shell's `screen` types (slice 34a's hand-written
  ones in `web/src/player/screen.ts`) into `@shelter/media`.
- **From 32b:** typegen gives `@shelter/media` the media connection's operations
  (`media.webrtc`), and the hand-written `LiveOperations` in
  `interfaces/media/ui/src/webrtc.ts` goes, with the test that pins it,
  `test_media_webrtc_takes_and_gives_what_the_web_client_sends`.

### 35a. Jellyfin: the library
- **Build:** the library on `Library`, `set_played`, `stream`, the relay, `image` and
  `progress`. Its `UrlStream` URLs are relay paths, not v2's `/api/media/<source>/stream/…`.
- **From v2:** `plugins/jellyfin/` but `ui/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass; the rows of its operations are in slice 39's table.

### 35b. Jellyfin: the page and the card
- **Build:** the page and the library's card on the v3 registration and `@shelter/media`;
  its `types.gen.ts`.
- **From v2:** `plugins/jellyfin/ui/`, `web/e2e/jellyfin.ts`, `jellyfin.spec.ts` and
  `film.webm`.
- **Done when:** its tests and the e2e spec pass; the hub finds its UI
  (v2's `test_the_hub_finds_the_plugin_and_its_ui`).
- **From 35a:** v2's `test_the_library_page_reaches_a_guest_with_the_library` returns
  here: the page's manifest entry lets guests in, and a guest's `sync` lists it.
  Watched marks call `jellyfin.library.set_played` on the library (v2's `jellyfin.set_played`).
- **From 16c:** the fake hub's `jellyfin` option returns (v2's `web/e2e/hub.ts`, in git at
  `e7a791c`), with `jellyfin.ts`'s results, page and artwork, and the stream route that
  serves `film.webm`.
- **From 26:** `artwork()` is in `web/e2e/gallery.ts`; `jellyfin.ts` drops its own copy
  and imports it. Done through the shared route: `gallery.ts`'s `MEDIA_ART` draws every
  library's art with `artwork()`, so `jellyfin.ts` needs no import.

### 36a. Spotify: the account, the library, the players and the spectrum
- **Build:** the plugin's Python. The account with login as a setup action
  (`spotify.connect`, through core's `OAuthLogin`); the library `spotify.library` on
  `Library` (browse, search, detail, home, image, `save`); the players `spotify.player` on
  `Player`, the Soloist ones run as processes and the account's other Connect devices
  driven through the Web API (`queue`, `add_to_queue`, `activate`); the spectrum channel
  with `Topics`. The library refuses `stream` and leaves `features.streams` false; the
  players set `features` `seek`, `skip` and, the Soloist ones, `spectrum`. Its settings
  come whole, since the SDK's form tests read their stored values.
- **Architecture:** §4.5, §4.7, §6.
- **From v2:** `plugins/spotify/`, but `ui/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass; a login finishes through `/c/<connection>/oauth`; slice
  39's table maps each spotify operation whose id or target changed.

### 36b. Spotify: the page and the cards
- **Build:** the plugin UI on `@shelter/media`: the page (`docs/ui.md` §10.2), the
  library's card and the players' cards (§10.3), with the queue and "Play here".
- **From v2:** `plugins/spotify/ui/`.
- **Done when:** its tests and the e2e spec pass.
- **From 36a:** the page is v2's `music` page (icon `music-notes`, for guests), now in the
  UI's manifest; v2's `TestPage` in `tests/test_web_players.py` checked it. The UI calls
  `spotify.player.queue`, `spotify.player.add_to_queue`, `spotify.player.activate` and
  `spotify.library.save`, typed by its `types.gen.ts`. The plugin's test that the hub finds
  it asserts again that `find_ui` finds its `ui/`, as v2's did.
- **From 16c:** the fake hub's `spotify` option returns (v2's `web/e2e/hub.ts`, in git at
  `e7a791c`), with `spotify.ts`'s results, page and cover, and the Spotify library and Pixel
  8 entities.

### 37. Webcam
- **Build:** a `StreamSource` that gives a device feed and keeps `viewers`, `size` and
  `error` in its own state; the card.
- **From v2:** `plugins/webcam/`.
- **Forms:** its cases of v2's `hub/tests/test_form_plugins.py` (in git at `531b6b5`)
  join `kernel/tests/test_form_plugins.py`, and its id joins
  `test_every_shipped_plugin_is_installed`.
- **Done when:** its tests pass; the card plays through the media plugin's live routes.
- **From 16b:** v2's `web/e2e/cards.spec.ts` camera cases return here, on the fake hub of
  slice 16c: "the camera: a still when small, live from the default size, live in its
  detail", "a click on the camera's card watches it in the player", and "watching from the
  camera's detail closes it, so the player takes the clicks".

## Cutover

### 38a. The audit: nothing dropped
- **Build:** no new function. Every section of v2's `docs/architecture.md` and
  `docs/ui.md`, every v2 test file and every v2 e2e spec (on `main`, at `8a05c5b`) is
  matched to the v3 code and test that covers it, in a table in `docs/parity.md`. A v2
  test case whose name no v3 test has is matched by hand: to the v3 test of its behaviour,
  or to its row of the architecture §11. A gap is fixed here or the audit fails. The rows
  of the TV app (slice 34b) and of `shelter import-v2` (slice 39a) are matched once they
  land.
- **Architecture:** §11, §12.
- **Done when:** `docs/parity.md` has no open row; `make check` is green.
- **From 37:** v2's `test_the_camera_is_published_with_its_format_and_microphone` also
  asserted "the camera has no page of its own" (no page in `sync` for the webcam). v3's
  webcam UI declares no page, so its manifest's `pages` is empty: the row is trivially true.

### 38b. The audit: nothing stale, and `v2/` goes
- **Build:** no new function. `v2/` holds only what the architecture §11 lists, and is
  deleted once the TV app (34b) has left it. A search finds no v2 name (`Ref`, `Contract`,
  `hub.run`, `self.streams`, `single`, `capabilities`, `screen.watch`, `EntityOut`,
  `PageOut`, `usePage`, `useAction`, `api.gen`, …), no alias or adapter, no unused export,
  operation, route or setting (the search of 2026-11-24, run again).
  **From 22b:** core refuses an operation parameter named `target` with
  `PluginContractError`, since an agent tool puts its target under that name; the agent's
  skip of such a tool then goes.
  **From 14b:** `web/sdk/src/forms/unported-plugins.json` is gone (every plugin slice
  deleted its entry), and `shippedForms` reads the corpus only.
  **Duplicate code:** `plugins/spotify`'s `tasks.side_by_side` and `plugins/jellyfin`'s
  `together.py` both give a `TaskGroup`'s first error. One moves into core if it is clearly
  SDK material (`feat(core)`, tested, in the architecture); else this entry says why not.
  **Names kept:** `EntityOut`, `PageOut`, `usePageRoute` and the TV's `api.gen.ts` are v3
  names of the same spelling as v2's, and stay.
- **Architecture:** §11.
- **Done when:** `v2/` does not exist; the search finds nothing; `make check` is green.

### 38c. The audit: as described
- **Build:** no new function. Each decision V1 to V18 and each section of the architecture
  is checked against the code; where they differ, one of them is fixed.
  **The screen's id:** a TV's screen is `media.<local id>` when the TV's connection id
  equals an installed plugin's id. A connection id the owner chose that equals another
  plugin's id is an edge case: decide it and record it in §7.2.
  **The supervisor:** the changes of 32a and 33a (`Registry.stopped` marking entities
  offline, the order of `PluginInfo.connections`, `attempts.py`) are read again against §5.
- **Architecture:** all of it.
- **Done when:** the reviewer finds no comment that repeats its code and no difference
  between the architecture and the code; `make check` is green.

### 39. Cutover
- **Split:** **39a** builds `shelter import-v2`, the migration that drops v2's tables, and
  the end of both constants, with the tests of every row of the table below. **39b** writes
  `docs/cutover.md`, returns `deploy`, and renames v3's architecture and plan to
  `docs/architecture.md` and `docs/plan.md` in place of v2's; then the person runs the
  checklist on the home, and `v3` is merged to `main`. A builder writes 39b's files but
  runs nothing against the live hub.
- **Build:** `shelter import-v2`: it adds a connection of agent, media, automations and
  notify with the settings of their `config.toml` sections; copies the automations and
  their runs, the agent's conversations and facts, and the push subscriptions from v2's
  tables into the store; then drops those tables. v3's architecture and plan replace the
  v2 documents. A checklist in `docs/cutover.md`: back up,
  stop v2, migrate, import, deploy, update the Spotify redirect URI, repackage the TV
  launcher, check each plugin and each row of `docs/parity.md` on the home.
  A v2 step `{op, args}` becomes a `Call`: its target is the v2 operation's entity
  argument, or its connection, and its op the v3 id.
  `import-v2` reads v2's sections raw (`shelter.config.V2_SECTIONS`) and v2's tables
  (`shelter.db.tables.V2_TABLES`); a migration then drops the tables, and both constants
  go, so a v2 section left in `config.toml` is refused by name. The checklist removes the
  sections. Decide whether `load_config` still refuses a file others can read once it holds
  no secret.
- **Architecture:** §10.
- **Makefile:** `deploy` returns. Not before: it would replace v2 on the home.
- **Done when:** a copy of the home's v2 database and `config.toml` starts under v3 with
  every connection running, every automation, conversation and push subscription present,
  and no settings entered again; the checklist has been run on the home; `v3` is merged
  to `main`.
- **After:** the import was removed once the cutover had run; it is at commit `08318ea`.
  `docs/cutover.md` was removed later; it is at commit `c6185c6`.
- **From 18:** the import maps each v2 step's operation id to v3's. Each plugin slice adds
  the rows of its operations whose id or arguments changed:

  | v2 step | v3 `Call` |
  |---|---|
  | `{op: "weather.refresh", args: {forecast: <id>}}` | `Call(target=<id>, op="weather.forecast.refresh", args={})`; the `forecast` argument goes |
  | `{op: "tapo.set_light", args: {light: <id>, …}}` | `Call(target=<id>, op="tapo.light.set", args={…})`; the `light` argument goes, the others stay |
  | `{op: "tapo.toggle", args: {light: <id>}}` | `Call(target=<id>, op="tapo.light.toggle", args={})`; the `light` argument goes |
  | `{op: "automation.run", args: {automation: <id>}}` | `Call(target=<id>, op="automation.automation.run", args={})`; the `automation` argument goes |
  | `{op: "automation.enable", args: {automation: <id>, enabled: <b>}}` | `Call(target=<id>, op="automation.automation.enable", args={enabled: <b>})` |
  | `{op: "k8s.refresh", args: {connection: <id>}}` | `Call(target=<id>, op="k8s.refresh", args={})`; the `connection` argument goes, and without it the target is the only k8s connection |
  | `{op: "k8s.cpu_by_namespace", args: {connection: <id>, range: <r>}}` | `Call(target=<id>, op="k8s.cpu_by_namespace", args={range: <r>})`; the `connection` argument goes, and without it the target is the only k8s connection |
  | `{op: "k8s.memory_by_namespace", args: {connection: <id>, range: <r>}}` | `Call(target=<id>, op="k8s.memory_by_namespace", args={range: <r>})`; the `connection` argument goes, and without it the target is the only k8s connection |
  | `{op: "k8s.unhealthy_pods", args: {connection: <id>}}` | `Call(target=<id>, op="k8s.unhealthy_pods", args={})`; the `connection` argument goes, and without it the target is the only k8s connection |
  | `{op: "k8s.query_prometheus", args: {connection: <id>, promql: <q>}}` | `Call(target=<id>, op="k8s.query_prometheus", args={promql: <q>})`; the `connection` argument goes, and without it the target is the only k8s connection |
  | `{op: "news.refresh", args: {connection?: <id>}}` | `Call(target=<id>, op="news.refresh", args={})`; the `connection` argument goes, and without it the target is the one news connection |
  | `{op: "tv.<name>", args: {tv: <id>, …}}`, `<name>` one of `power`, `open`, `remote`, `toast` | `Call(target=<id>, op="media.tv.<name>", args={…})`; the `tv` argument goes, the others stay |
  | `{op: "lgtv.renew_devmode", args: {tv: <id>}}` | `Call(target=<connection of <id>>, op="lgtv.renew_devmode", args={})`; the `tv` argument goes. It is a setup action now, and a setup action is no step (§4.3): the import drops such a step and logs it; the connection's daily job renews Developer Mode |
  | `{op: "audio.set_output", args: {output: <id>, …}}` | `Call(target=<id>, op="media.audio_output.set_output", args={…})`; the `output` argument goes, `connection` stays |
  | `{op: "audio.set_volume", args: {output: <id>, …}}` | `Call(target=<id>, op="media.audio_output.set_volume", args={…})`; the `output` argument goes, `level` and `muted` stay |
  | `{op: "audio.connect", args: {output: <id>, connected}}` | `Call(target=<id>, op="media.audio_output.connect", args={connected})`; the `output` argument goes |
  | `{op: "pipewire.scan_bluetooth", args: {bluetooth: <id>, …}}` | `Call(target=<id>, op="pipewire.bluetooth.scan", args={…})`; the `bluetooth` argument goes, `seconds` stays |
  | `{op: "pipewire.add_bluetooth", args: {bluetooth: <id>, …}}` | `Call(target=<id>, op="pipewire.bluetooth.add", args={…})`; the `bluetooth` argument goes, `address` and `name` stay |
  | `{op: "jellyfin.set_played", args: {source: <id>, item, played}}` | `Call(target=<id>, op="jellyfin.library.set_played", args={item, played})`; the `source` argument goes |
  | `{op: "spotify.save", args: {source: <id>, item, saved}}` | `Call(target=<id>, op="spotify.library.save", args={item, saved})`; the `source` argument goes |
  | `{op: "spotify.add_to_queue", args: {player: <id>, item}}` | `Call(target=<id>, op="spotify.player.add_to_queue", args={item})`; the `player` argument goes |
  | `{op: "spotify.activate", args: {player: <id>}}` | `Call(target=<id>, op="spotify.player.activate", args={})`; the `player` argument goes |
  | `{op: "spotify.queue", args: {player: <id>}}` | `Call(target=<id>, op="spotify.player.queue", args={})`; the `player` argument goes |
  | `{op: "media.play", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.play", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.control", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.control", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.seek", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.seek", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.volume", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.volume", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.select_track", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.select_track", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.shuffle", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.shuffle", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.repeat", args: {player: <id>, …}}` | `Call(target=<id>, op="media.player.repeat", args={…})`; the `player` argument goes, the others stay. A v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "screen.watch", args: {player: <id>, video: <camera>}}` | `Call(target=<id>, op="media.player.play", args={item: <camera>})`; a v2 screen `screen.<local>` is `media.<local>` |
  | `{op: "media.<name>", args: {source: <id>, …}}`, `<name>` one of `browse`, `search`, `detail`, `home` | `Call(target=<id>, op="media.library.<name>", args={…})`; the `source` argument goes, the others stay |
  | `{op: "notify.push", args: {message, title?}}` | `Call(target="notify", op="notify.push", args={message, title?})`: the import's notify connection |
  | `{op: "automation.save", …}`, `{op: "automation.delete", …}` | None: v3's `automation.save` and `automation.automation.delete` ask the person to confirm, so no step may call them (v2 refused them too). The import stops and names the step |
- **From 33b:** v2's `[screen] allow_any` is the media connection's `allow_any_screen`.
- **From 38c (39b):** `docs/ui.md`'s title ("Shelter v2 — UI") and its status line, which
  names v2's plan and slices 24–30, become v3's when the documents are renamed.

## After the cutover

Slices 40–43 ran in lanes of their own and are in the history.

### 44. The PC's sound on a TV

The TV refuses Bluetooth audio from the PC, and AirPlay 2 needs software outside the hub. So
the sound goes the way a camera's picture goes: a PipeWire null sink takes it, the media
plugin encodes the sink's monitor with go2rtc, and the TV's screen plays it as a live stream.
The screen already turns the TV on and opens the Shelter app (§7.2). Music crosses one more
lossy encoding (AAC at 256 kb/s); TV speakers do not show it.

### 44a. Media: a sound feed
- **Build:** `Feed.sound(source)` in `shelter_media.stream_source`: a feed of kind `sound`,
  with no picture, from a PulseAudio source (on PipeWire, a sink's monitor). go2rtc runs it
  as `ffmpeg -f pulse -i <source>` with two tracks: AAC at 256 kb/s, for MSE (the TV app
  asks for `mp4a.40.2`), and Opus at 192 kb/s, for WebRTC. A sound feed has no `@mjpeg`
  companion and no snapshot. Its `streaming` status says `audio: true` and no `size`.
- **Architecture:** §6 (`Feed`), §7.2 (feeds, the engine).
- **Done when:** a sound feed renders its go2rtc stream with both tracks and no MJPEG
  companion; the live routes refuse a snapshot and MJPEG of it with `invalid_arguments`;
  the TV app's live player plays a body whose `content-type` has audio only.

### 44b. PipeWire: an output on a screen
- **Build:** an output's third connection, `screen`: `OutputSettings.screen` names a
  player (a TV's screen, `media.tv`). For such an output the connection loads a null sink
  `shelter_<id>` at start (`pactl load-module module-null-sink`) and again after PipeWire
  restarts. It keeps the sink when it stops, so a hub restart does not move the sound; at
  start it unloads a `shelter_` null sink that no output names. The output is also a
  `StreamSource`: its feed is
  `Feed.sound("shelter_<id>.monitor")`. `set_output(connection="screen")` calls `play` with
  its own id on the screen (`hub.get(Player, …)`), which turns the TV on and opens the app,
  then makes the null sink the default and moves the streams there. Switching to another
  output stops the screen (`control("stop")`) if it still plays this output. On the screen
  connection, `set_volume` sets the screen's volume and mute; `active` is the null sink
  being the default, `connected` the screen running, `volume` and `muted` the screen's.
- **Architecture:** §6: `AudioOutputState.connections` may hold `screen`; `set_output`'s
  bound grows from 40 s to 120 s, since the screen's `play` alone may take 90 s.
- **Done when:** with a fake `pactl` and a fake screen player: switching to the screen
  output loads its sink, moves the streams, and plays the output on the screen; switching
  away stops it; volume goes to the screen; a missing null sink is loaded again on refresh.
  On the home: the TV output plays Spotify on the PC through the TV's speakers.

### 44c. The TV: the screen off while sound plays, and what plays
- **Build:** `Tv.screen(on)` in `shelter_media.tv`, for an owner and the agent. The LG TV
  implements it with webOS's `turnOffScreen` and `turnOnScreen` (a key press also turns it
  on). The TV app draws a sound-only live stream as what plays: the title and image of the
  output's playing player (`AudioOutputState.players`), not a black picture. Starting the
  screen output turns the TV's screen off after the TV app shows the stream, if the output
  setting `screen_off` (default on) says so. The PipeWire connection's module is past 300
  lines after 44b: the Bluetooth adding (`_show_found`, `scan_bluetooth`, `add_bluetooth`) moves
  next to `Pairing` (from 44b's review). The shell draws a sound-only stream source
  without a still: `VideoView` asks for `snapshot.jpg` and falls back to MJPEG, which a
  sound feed refuses (from 44a's review).
- **Architecture:** §6 (`Tv`). `docs/ui.md` §8.4 (the TV app).
- **Done when:** `media.tv.screen` turns the LG TV's screen off and on (a fake TV); the TV
  app shows the playing item for a sound stream (its tests); on the home, music plays on
  the TV with its screen off.

### 45. Tapo: the plug
- **Build:** the `tapo.plug` entity for a Tapo plug with an energy meter (the home's P110):
  its switch, power, voltage, current, energy today and this month, overload, and as
  detail its settings (LED, auto-off, overload protection, firmware auto-update, what it
  does after a power cut) and its device facts (firmware, Wi-Fi, cloud). Operations: `set`,
  `toggle`, `check_firmware`, `update_firmware` and `reboot` (both `confirm`), and the
  queries `power_history` and `energy_history` (guests, agent). Guests see a plug and
  change nothing. **The guard:** every plug is kept on unless the connection's setting
  `switchable` lists its MAC (suggested by a broadcast that needs no login). A plug kept on
  refuses, before any request, every change that can cut its power: off, auto-off on or
  its minutes while it runs, overload protection on, auto-update on, a firmware install and
  a restart, for an owner, the agent and automations alike. **The history** is the
  plug's own, read when a chart asks and stored nowhere: `get_power_data` (mean watts
  every 5 minutes up to 24 h, every hour for 7 and 30 days; at most 144 points a request)
  and `get_energy_data` (Wh per day, a quarter a request; per month, a year a request; its
  timestamps are the plug's wall clock written as UTC). `TapoDevice[S, R]` (a helper) holds
  what the light and the plug share. The store key `lights` becomes `devices`, each with
  its `kind`. The card holds everything in two rows (4×2: power, status and switch, then
  energy today and this month, voltage and current); the detail draws the charts. A
  kept-on plug's controls that could cut its power are disabled.
- **Deploy on the home:** stop the hub, rename the tapo connection's stored key `lights`
  to `devices` and add `"kind": "light"` to each entry, delete the tapo `power` and
  `energy` records the first deploy stored, then `make deploy`. Without it the
  connection forgets its known lights and finds them again at start.
- **Done when:** its tests pass (`plugins/tapo/tests/test_plug.py`, the UI's
  `PlugCard.test.tsx`, the cards e2e with the plug at each size and its detail); on the
  home the P110 is a live `tapo.plug`, kept on, and the hub sends it no write.
