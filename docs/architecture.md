# Shelter v3 — Architecture

Status: agreed with the owner, from the design sessions of 2026-11-23 and 24, and built: v3
runs on the home since 2026-11-25. v3 cleans up v2: fewer concepts, one way to do each thing, and a
hub that no plugin has to change. No function of v2 is dropped; §12 lists where each one
goes. §13 lists what is still open. The build order is `docs/plan.md`. v2's documents, cited
here as "v2 §n", are `docs/architecture.md`, `docs/ui.md` and `docs/plan.md` at commit
`8a05c5b` (`git show 8a05c5b:docs/architecture.md`).

---

## 1. Why v3

v2 works and runs the home. It is still more complex than it needs to be:

- **The hub knows domains.** Media, video and OAuth each have a hub module and an HTTP
  module. The plugin-facing `Hub` protocol in core has `stream()` and `progress()`.
- **A shared type must live in core.** A plugin may import only `shelter-core` (D5), so
  `media`, `tv`, `audio`, `video` and `automation` are in it. A new shared concept, or a
  change to one, changes core.
- **There are eight ways into a plugin**: lifecycle, operations, hub-only contract methods,
  the OAuth methods, channel handlers, route handlers, `suggestions`, `capture`.
- **Plugins have no single way to call each other**: `hub.run` with a string and a dict,
  hub-only methods that the hub routes by hand, state listeners, the video registry.
- **"One model for plugins and built-ins" leaks.** Shipped plugins get the database through
  an `isinstance` check, routes only when `single`, and settings from another file.
- **Contracts are heavy**: multiple inheritance on the connection, checks when the class is
  defined, `@default`, `Ref`, per-plugin operation ids, an implicit `connection` argument.
- **The web SDK holds domain code.** About 20 of its 45 Shelter components are media ones.

The cause is one: the SDK lacked a few general primitives, so each need got a special door.
v3 adds the primitives and removes the doors.

## 2. Decisions

| # | Decision |
|---|---|
| V1 | **Two layers.** The hub gives primitives and knows no domain. Everything else is a plugin: agent, media, automations and notify as much as Tapo. A new plugin or shared interface changes no line of the hub. |
| V2 | **Every plugin uses the public SDK only.** None has private access to the hub. If the agent or the media plugin cannot be written with the SDK, the SDK is incomplete. |
| V3 | **An entity is an object**: typed state, operations, events. Operations are its methods. |
| V4 | **An interface is an abstract entity class in an interface package**, not in core. A plugin imports core and interface packages, never another plugin. |
| V5 | **Device facts are state.** `capabilities`, `options` and `ranges` go away. A field that is `None` means the device lacks it. |
| V6 | **A connection may have operations too**, for what belongs to no entity. A call's target is an entity id or a connection id; a hub operation's target is its namespace (`pairing`, `connections`, `clients`). |
| V7 | **Plugins call each other through typed proxies.** `@action` and `@query` only decide what clients and the agent may call. |
| V8 | **Entities emit typed events.** Replaces v2's D11. |
| V9 | **One store.** Key-value, and collections of typed records. No plugin tables, SQL or migrations. |
| V10 | **Every connection's settings are in the DB.** `config.toml` keeps machine settings only. |
| V11 | **Setup actions replace hub OAuth.** A connection marks an operation `setup`; the Connections screen shows it as a button. |
| V12 | **A connection serves bytes through routes** it registers, under one hub path. Replaces the media, video, OAuth and plugin HTTP modules. |
| V13 | **No camera type.** Anything a player can play from is a `StreamSource`. A `Stream` is a `UrlStream` (playable as it is) or a `Feed` (raw, the media plugin encodes it). One `play` for both. |
| V14 | **No always-on plugins.** The owner adds a connection of agent, media, automations or notify as of any plugin, and may disable or remove it. `Plugin` has no `single` flag. The shell shows chat and the player while a connection of that plugin runs. |
| V15 | **Plugin UIs stay runtime bundles.** They register per entity type and declare their own pages. An entity without a card of its own type gets its interface's card. |
| V16 | **`@shelter/sdk` holds no domain components.** Media ones move to `@shelter/media`. The shell keeps chat and the player. |
| V17 | **Calls from the UI are typed.** Typegen writes operations as well as state. |
| V18 | **Rewrite core and the hub; port the rest.** Leaf code moves unchanged. The `connections` and `clients` tables are kept, so nothing is set up or paired again. |

Kept from v2 without change: in-process trusted Python plugins (D2), many connections per
plugin (D3), the uv workspace (D5 for plugins), no fakes (D7), guest visibility per entity
(D10), JSON over the WebSocket only (D12), scenes as automations without a trigger (D14),
trigger references (D15), systemd user units only (D16), several triggers (D18), every agent
tool from the start (D19), the agent's snapshot and `state` tool (D20).

## 3. The shape

```
 clients: web shell · TV app · CLI (admin socket)
            │  one WebSocket per client (JSON)  ·  HTTP for bytes, pairing, static files
 ┌──────────▼──────────────── hub ───────────────────────────────────────────────┐
 │  Supervisor stored connections → running ones, backoff, health                │
 │  Registry   entities, state, status, events, watchers                         │
 │  Operations one entry point for every operation; the catalog                  │
 │  Sessions   sockets, outbox, per-role view, channels                          │
 │  HTTP       pairing, connection routes, static files                          │
 │  Storage    connections, clients, last states, records                        │
 │  Auth · Processes                                                             │
 └──────────┬────────────────────────────────────────────────────────────────────┘
            │ connections, all on the same SDK
 ┌──────────▼────────────────────────────────────────────────────────────────────┐
 │ plugins:  agent · media · automation · notify · tapo · lgtv · pipewire ·      │
 │           k8s · jellyfin · spotify · weather · webcam · news · …              │
 └───────────────────────────────────────────────────────────────────────────────┘
       every plugin imports core + interface packages, nothing else
```

"Hub" names the running system and its layer under the plugins, `apps/hub/`.

### Repo layout

```
apps/hub/             shelter: the hub (§5), the CLI, the DB and its migrations.
apps/web/             the shell.
apps/tv/              the TV app (app/) and the webOS launcher (launcher/), as v2.
packages/sdk/         shelter-core: the SDK (§4). Depends on pydantic and httpx only.
packages/ui/          @shelter/sdk: the plugin UI SDK, a shared module of the shell.
packages/media/       shelter-media: the media interfaces (StreamSource, Library, Player,
                      Tv, AudioOutput and their values). Its ui/ is @shelter/media, their
                      UI, a shared module.
plugins/<p>/          shelter-<p>: agent, media, automation, notify, tapo, spotify, …
                      Each has its Python, its ui/ and its tests, as v2. <p> is the
                      plugin id.
scripts/              repo-wide checks: the direction of dependencies below, and the
                      tests that read the whole repository (no TV code in the shell, the
                      SDK's imports, the Tailwind entry, the theme). Each app's scripts/
                      holds its own build tools and their tests.
docs/                 this document, `ui.md`, the plan and its notes.
```

Dependencies point one way: `plugins` → `interfaces` → `core`. The hub depends on core.
Nothing depends on a plugin. The UI packages follow the same order: `@shelter/sdk` does
not depend on `@shelter/media`; the shell and the TV app use the SDK and interface UIs,
never a plugin's UI (it loads at runtime, V15). `scripts/check_layers.py` (in `make check`)
reads every module's imports and declared dependencies and enforces this.

## 4. The SDK (`shelter-core`)

### 4.1 Plugin and Connection

```python
PLUGIN = Plugin("tapo", "TP-Link Tapo", Tapo, types=[Light], guidance="…")
```

`Plugin` is the static description: id, name, connection class, its entity classes
(`types`, so the catalog is known while no connection runs), `guidance` for the agent,
`start_timeout`, `suggest`, a source for each `Suggest` marker of its settings form, and
`models`, the bodies a client reads that no operation returns (notify's push message), so
typegen writes them too; two of one name are refused.
Its `operations` are its catalog: the connection's and those of every type (§4.3).
Defining it refuses a type that leaves out an abstract operation, a helper class in
`types`, two types with one id, and a `Suggest` marker without its source or a source no
marker names.

A `Connection[S]` is one running use of a plugin. Everything it may use is ready in
`__init__`. This is the whole surface; there are no tiers.

| Member | What |
|---|---|
| `id`, `settings`, `locale`, `log`, `http` | As v2 |
| `add(entity)`, `remove(local_id)`, `entities` | Its entities; `add` returns the entity |
| `every(seconds, job, now=)` | Polling; a failing job makes health `degraded` |
| `spawn(coro)` | A long-lived loop; if it raises, the connection crashed |
| `save_settings(**changes)` | A refreshed token; validated and stored |
| `store` | Key-value and collections (§4.6) |
| `processes` | Programs that outlive the hub (§5.6): `ensure`, `keep`, `directory`, `data_directory` |
| `channel(name, handler)` | Live messages with clients (§4.5); returns the channel id |
| `route(path, handler, guests=, timeout=)`, `public_route(path, handler, timeout=)` | Bytes over HTTP (§4.5) |
| `hub` | The rest of the home (§4.4) |
| `start()`, `stop()`, `health()` | Overridden; as v2. `start` is abstract |

The hub builds a connection as `Tapo(host)`: `host` is its `ConnectionHost[S]`, the
protocol for the hub's side of one connection, and every member reads from it or
passes to it. A plugin that overrides `__init__` takes `host` and calls `super()`. The
hub builds the connection again for each start.

`Settings` and `Secret[T]` are as v2. Settings are stored in the DB for every connection
(V10); there is no settings migration.

### 4.2 Entities

```python
class LightState(State):
    on: bool
    brightness: Percent | None = None          # None: no dimmer
    color_temp: int | None = None
    color_temp_range: Range | None = None
    effect: str | None = None
    effects: list[str] = Field(default_factory=list[str])

class Light(Entity[LightState]):               # type id: tapo.light
    def __init__(self, local_id: str, device: KasaLight) -> None:
        super().__init__(local_id, name=device.name, guests=True)
        self._device = device

    @action("Change a light. Only the given fields change.", guests=True)
    async def set(
        self,
        on: bool | None = None,
        color_temp: Annotated[int, Within("color_temp_range")] | None = None,
        effect: Annotated[str, OneOf("effects")] | None = None,
    ) -> None:
        await self._device.apply(on=on, color_temp=color_temp, effect=effect)
        self.state = await self._device.read()
```

- An entity has an id (`<connection>.<local_id>`, as v2), a name, its types, a state, a
  status (`live`, `offline`, `restored`) and guest visibility (the plugin's default, an
  owner's override).
- **Types.** A type id is `<package id>.<snake name>`: `tapo.light`, `media.player`. The
  package id comes from the module (`shelter_tapo` → `tapo`); the class keywords
  `package=` and `type_name=` set either one (`class SpotifyPlayer(Player,
  type_name="player")`). An entity lists the ids of its class and of each entity class
  above it, most specific first: `["spotify.player", "media.player"]`. The class reads its
  state model from its base: `Light.state_model` is `LightState`.
- **Helpers.** A class with the keyword `helper=True` only shares code with its
  subclasses (`class KasaDevice[S: State](Entity[S], helper=True)`): it has no type id of
  its own, is in none of their `types`, and is never an entity. A mixin that is not an
  entity class works the same way. `Entity` is abstract, so an interface's abstract
  operations must be implemented.
- **State.** `self.state = LightState(...)` replaces it; `self.update(**changes)` merges,
  and a `None` in `changes` is a value; `self.offline()` marks it unreachable. An equal
  value does nothing. `update` refuses a merge that does not validate, and the setter
  refuses another model, with `PluginContractError`. The entity's own status
  (`ReportedStatus`) is `None` until its first state or `offline()`, then `live` or
  `offline`. The last live state is saved and comes back as `restored`, the registry's
  status (`EntityStatus`) for an entity whose connection has not set its state yet.
- **Reports.** When its connection adds an entity, the hub calls `attach(connection,
  host, restored=)`, and the entity reports each change of state and each event to that
  `EntityHost` (the registry). A state set before is reported then. `detach()` ends it.
  `restored` is the last state the registry knows (restored, or from the run before): an
  entity without a state of its own starts from it, so `update` merges into it, as v2's
  did, and it reports nothing until the plugin sets or updates it. `connection` is the
  connection that added it, `None` before; it stays after `detach()`, since an entity
  object is added once.
- **Summary.** A state's top-level scalar fields are its summary, for the agent's snapshot
  and for triggers (D20). Lists and objects are detail. So a scalar device fact that is
  not itself state (what a device can do, not what it does now) goes in a nested model,
  such as `PlayerState.features`, and stays out of the summary. The lists and `Range`s
  that `OneOf` and `Within` name stay top-level: they are detail already.
- **Device facts** are fields (V5). `OneOf("effects")` takes a parameter's allowed values
  from that state field: its strings, or the `id` of each of its values (a TV's apps);
  `Within("color_temp_range")` its bounds, a `Range` (`{min, max}`). Both reach the schema
  that the agent and forms get.
- **Events** (V8). A type declares them and emits them. A subclass emits its own and
  those of the classes above it. An event has a type id as an entity type has
  (`demo.pressed`); emitting an undeclared one raises `PluginContractError`, and one
  emitted while no connection holds the entity goes nowhere:

  ```python
  class Pressed(Event):
      clicks: int

  class Button(Entity[ButtonState], events=[Pressed]):
      def _on_press(self, clicks: int) -> None:
          self.emit(Pressed(clicks=clicks))
  ```

- `capture() -> Call | None` gives the call that would bring the entity back to its state
  now, for "add as it is" in the automation editor. `Call` is `{target, op, args}`, in core.
- Entity objects are built again on every start of their connection.

### 4.3 Operations

An operation is a method of an entity or of a connection (V6).

- `@action` changes something; it is an agent tool unless `agent=False`. `@query` reads
  something; it is an agent tool only with `agent=True`.
- Metadata: the description (written for the model), `guests`, `confirm`, `timeout`
  (10 s), `agent`, `ui` (shown in the automation editor's list of steps; on by default),
  `setup` (V11). A `setup` action is owner-only, no agent tool, no automation step, and
  on a connection.
- The id is `<type id>.<method>` for the class that declares it: `media.player.play`,
  `tapo.light.set`, and `<plugin id>.<method>` on a connection: `k8s.cpu_by_namespace`. An
  operation that a helper or a mixin declares takes the id of the type nearest below it.
  The agent's tool is the id with underscores. One tool serves every entity of the type;
  the entity is an argument.
- A `@query` that a page draws as a chart or a table returns core's `SeriesData` or
  `TableData`.
- An operation that makes calls side by side runs them in core's `task_group()`: an
  `asyncio.TaskGroup` that raises its first error as it is, not in an `ExceptionGroup`,
  so the error keeps its wire code.
- An operation is declared once. A subclass implements it without the decorator, so
  pyright checks the signature against the declaration; the spec, its metadata and its id
  come from the declaration. An interface marks a required operation `@abstractmethod`;
  an optional one has a body. A member of `Entity` or `Connection` is no operation.
- The spec (`OperationSpec`) of an operation is what the call path, the agent's tools,
  typegen and forms read: the id, the metadata, the method, the target class (`None` on
  a connection), the parameters in order, the argument model, the `Caller` parameter,
  the result type (from the return annotation, which is required), the parameters typed
  as an entity class, and those that `OneOf` and `Within` limit. `entity_operations(cls)` and
  `connection_operations(cls, namespace)`, where the namespace is the plugin id, read
  every spec of a class.
- A parameter typed as an entity class takes an entity id on the wire and arrives as a
  proxy of that type. It must be the parameter's whole type. Its schema carries
  `x-shelter-entity: <type id>`.
- A parameter typed `Caller` (its whole type, at most one) is no argument: `call` passes
  the caller, so an operation can act for the paired client that asks (notify's
  `subscribe`). It is in neither the parameters nor the argument model; the spec names it
  as `caller`. A proxy of an entity operation passes it as any other argument.
- No parameter is named `target` (core's `TARGET_PARAM`): an agent tool takes what it acts
  on under that name. The spec refuses one with `PluginContractError`.
- `OneOf` and `Within` need a target: they name a field of its state model, a list (of
  `str`, or of values with an `id: str`) and a `Range`, on a `str` and an `int` parameter. Their schema carries
  `x-shelter-one-of` and `x-shelter-within` with the field. `spec.json_schema(states)`
  adds the values and the bounds of the given targets' states.
- A method without a decorator is not on the wire. Other plugins may still call it (§4.4).
- A guest may call an operation only if it is `guests=True` and every entity it names is
  visible to guests.

### 4.4 The hub door

`self.hub` is how a connection reaches everything that is not its own.

| Member | What |
|---|---|
| `state(entity_id) -> EntityState \| None` | Any entity's state, status and time; the restored one while its connection is down |
| `entities(type=) -> list[EntityInfo]` | Every entity (of a type; a subclass counts), also while its connection is down: id, connection, name, types, and `guests` after the owner's override |
| `get(Type, entity_id, timeout=) -> Type` | A typed proxy to another connection's entity |
| `all(Type) -> list[Type]` | A proxy for every entity of a type; a subclass counts |
| `watch(fn, type=, entity=)` | State changes, events, and entities coming and going |
| `call(target, op, args, caller=, confirmed=)` | A call by name, through the one entry point |
| `catalog` | Every operation: its metadata, its argument schema with the entities it may target now, its form, and `validate` for a call that runs later; every installed plugin; every entity type with its events |
| `clients` | The paired clients, and a watcher for revocation |
| `public_url` | `[hub] public_url`, for a link that leaves the home (an OAuth redirect) |

- A proxy has the interface's type, so pyright checks the call. It finds the entity object
  at call time, bounds the call, maps errors to the core hierarchy, and raises
  `ConnectionUnavailable` while the entity's connection is down. An operation keeps its own
  `timeout`; a method that is no operation gets the caller's `timeout`, else 10 s. So the
  caller, which knows what it waits for, bounds the whole call (a source starting a
  transcode, §7.2).
- A proxy call runs as the hub: no role check, no confirmation. A plugin that acts for a
  guest checks visibility itself, with `entities()`.
- `catalog.schema(op, caller=)` is the argument schema with the values and bounds its
  targets offer, and `x-shelter-targets` (core's `TARGETS_KEY`): the ids of what it may
  target now, the running entities of its type or the running connections of its plugin.
  For a guest it holds only the entities guests see, and an operation not for guests is
  `PermissionDenied`; the agent asks with the client it acts for. `catalog.validate(call)`
  refuses an unknown operation or target (`NotFound`), a target of another type or
  plugin, an entity argument of another type, and arguments that do not parse or that a
  running target's state does not allow (`InvalidArguments`). A target that is down passes.
  `catalog.plugins()` lists every installed plugin (`PluginInfo`: id, name, its
  `guidance` for the agent, `running`, whether one of its connections runs now, and
  `connections`, those that run now in the order they were added, then those that are
  starting in the order they began to start); the agent's prompt carries the guidance of
  the running ones.
- `catalog.form(op, caller=)` is the argument schema compiled into a `FormSpec` (core's
  form tree, which the SDK draws; the hub compiles it): an entity argument is a choice of
  the entities of its type the caller sees, and a `OneOf` argument a choice of the values
  its targets offer, even of one or none. The automation editor draws a step with it.
- `catalog.types()` lists every entity type that an installed plugin's types are or extend
  (`EntityTypeInfo`: the type id and its events, each an `EventInfo` with its type id and
  the JSON Schema of its fields). An entity's events are those of its types.
- `state` and `entities` read the registry: an automation's condition, the agent's
  snapshot and a screen's TV read them, and a watcher starts from them, since `watch`
  does not replay.
- `call` is for callers that hold a name, not a type: the agent's tools and automation
  steps. `caller` defaults to the hub (an owner named after the connection). A `Caller` is
  a role, a name for logs, and the paired client it acts for, if any.
- `watch` calls `fn` with one `Change`: `StateChanged(entity, old, new)`, where each is
  an `EntityState(value, status, at)` and `old` is None at first; `EventEmitted(entity,
  event)`; `EntityAdded(entity)`; `EntityRemoved(entity)`. It returns the remover.
- `clients.paired()` lists the paired clients; `clients.watch_revoked(fn)` calls `fn`
  with a client's id when it is unpaired.
- A connection that stops loses its watchers.

### 4.5 Channels and routes

Four ways carry data between a plugin and a client. The first two cover almost everything.

| Way | Direction | For |
|---|---|---|
| State | plugin → every client | A fact about the home; the latest value |
| Operation | client → plugin, one answer | A request |
| Channel | both ways, over time, to chosen clients | An exchange the hub starts, or an answer in pieces |
| Route | the browser fetches a URL | Bytes |

- **Channel.** `self.channel(name, handler)` handles `<connection>.<name>`. The handler
  has `opened`, `message` and `closed`; it answers with `client.send`, asks with `await
  client.request`, and sends frames a slow client may skip with `latest=`. `Topics` is the
  helper for streams that cost something to make: `Topics(self, name, changed)` handles
  the channel `name` itself. All as v2 §5.4. Used by the media screen (the hub tells a TV
  to play), the agent (a reply in pieces) and Spotify's spectrum. There is no broadcast:
  a handler sends to the clients that opened its channel.
- **Route.** `self.route("image/{ref}", handler, guests=False)` serves GET
  `/c/<connection>/image/<ref>`. The hub checks the token, the origin and the role,
  bounds the handler (`timeout`, 10 s) until it returns, and maps errors. A segment
  `{name}` takes one segment; a last segment `{name:path}` takes the rest.
  `self.public_route(path, handler)` serves a request that carries no token (an OAuth
  redirect); its handler checks its own state. Routes match in the order they were added.
  A request without a paired token gets 401 for every path that is not a public route, so
  it learns nothing of a connection's routes. No path value is `.` or `..` or climbs with
  them, also when encoded. A response carries `X-Content-Type-Options: nosniff` unless
  its handler set that header.

  ```python
  async def handler(request: RouteRequest) -> RouteResponse: ...
  async def public_handler(request: PublicRequest) -> RouteResponse: ...
  ```

  `PublicRequest` has the path `values`, the raw `query` (and `params`, decoded), and the
  `headers` by lowercase name without the client's credentials. `RouteRequest` adds the
  `caller`. `RouteResponse` has a `status`, `headers`, a `body` of bytes or an
  async iterator of chunks, and `close`, which the hub calls once however the response
  ends. This is what v2's media relay needs: it passes `range` and `accept` on and
  streams the source's answer back. A route answers GET only: anything with a body is an
  operation.
- **Errors over HTTP.** Each class of core's error hierarchy carries its wire `code` and
  its HTTP `status`: `InvalidArguments` 400, `PermissionDenied` 403, `NotFound` 404,
  `ConfirmationRequired` 409, `OperationFailed` 502, `ConnectionUnavailable` 503,
  `OperationTimeout` 504, any other error 500. `http_status(err)` is the one map; the
  hub's HTTP and a handler that writes its own error page (`OAuthLogin`) both use it.

### 4.6 Store

```python
await self.store.set("known", value)                      # key-value, as v2
runs = self.store.collection("runs", Run)                 # Run is a pydantic model
await runs.put(run.id, run, group=automation_id, at=run.started_at)
await runs.list(group=automation_id, newest_first=True, limit=20)
await runs.count(since=midnight)
await runs.delete(before=cutoff)
```

A record is an id, an optional `group`, a time `at` and the model as JSON. Collections get
a record by id, list by group and time range (`since <= at < before`), count, and delete
the records that match every given id, group and time bound. `delete` returns how many it
deleted. A list is ordered by `at`, then by when each record was added. `put` replaces a
record with the same id; without `at`, a new record is at now and a replaced one keeps its
time, so an edited automation or a renewed push subscription keeps its place. A stored
record that no longer validates is skipped and logged. Each call is its own transaction;
a change to two records is two calls, so a plugin orders them to leave only harmless
orphans after a crash. `Store` and `Collection` are protocols in core; the hub
implements them. A call that waits 10 s raises `OperationTimeout`: SQLite bounds the wait
for its lock, and `asyncio.timeout` a wait in Python. Neither stops a statement SQLite is
running, so a statement stuck in I/O holds its caller.

The queries of v2's automation, agent and notify stores map onto collections
(`apps/hub/tests/test_store.py` runs each one):

- Automations: `automations`, and `runs` grouped by automation at their start. At start
  the plugin reads each automation's last run, the newest of its group, as v2 did.
- Agent: `sessions` grouped by client at their last activity, with the title and run
  count; the conversations are the sessions with a run, newest first. `agent_runs`
  grouped by session at their start; `facts`.
- Notify: `subscriptions` grouped by client, by the endpoint's hash. Unpaired clients come
  from `hub.clients`.

### 4.7 Setup actions and login

```python
class Spotify(Connection[SpotifySettings]):
    def __init__(self, host: ConnectionHost[SpotifySettings]) -> None:
        super().__init__(host)
        self._login = OAuthLogin(self, path="oauth", finish=self._finish)

    @action("Connect your Spotify account", setup=True)
    async def connect(self) -> OpenUrl:
        return self._login.start(AUTHORIZE_URL, client_id=CLIENT_ID, scopes=SCOPES)

    async def _finish(self, code: OAuthCode) -> None:
        await self.api.log_in(code.code, code.verifier, code.redirect_uri)
```

- A `setup` operation is owner-only and not an agent tool. The Connections screen draws
  each as a button on its connection, from `connections.list`; the operation's description
  is the button's text. A setup action asks no confirmation, takes no required argument
  and returns `OpenUrl` or `None`; core refuses any other (`PluginContractError`). The
  shell opens a returned `http(s)` URL in the browser and says the action is done
  otherwise.
- `OAuthLogin` (core) registers the public route, makes and consumes the single-use state
  (it expires after 10 minutes), keeps the PKCE verifier, and calls `finish` with an
  `OAuthCode`: the code, the verifier and the redirect URI. The redirect URI is
  `[hub] public_url` + `/c/<connection>/oauth`; a login needs that URL with https.
  `OAuthLogin` bounds `finish` (30 s) and serves its route with `public_route`. A finished
  login sends the browser to the shell's settings. Any failure, a refusal, a timeout or a
  plugin's bug, shows a page with the reason and the error's HTTP status.
- A connection without its account says so in `health()`, as v2.

### 4.8 A plugin's files

Every plugin has the same four Python modules and the same three UI files under the same
names. Everything else is the plugin's own and is named for what it is.

```
plugins/<p>/
  pyproject.toml
  src/shelter_<p>/
    __init__.py       PLUGIN = Plugin(...) and its imports; nothing else
    connection.py     the Connection: start, stop, health, jobs, its own operations
    settings.py       the Settings model
    entities.py       the entity classes, each with its state model and operations
    <leaf>.py         device and service clients, parsers, helpers
  tests/
    test_<p>.py       the connection in a real hub, doubles at the I/O edge
    test_<leaf>.py    a leaf module that earns its own tests
    form_values.json  stored settings for the SDK's corpus of forms, if it has a form
  ui/
    package.json  vite.config.ts  tsconfig.json
    src/
      index.tsx       the PluginUi export; nothing else
      i18n.ts         its texts
      types.gen.ts    generated: its state types and operations
      <Type>Card.tsx  <Type>Detail.tsx  <Name>Page.tsx  …
```

- `<p>` is the plugin id (`Plugin("tapo", …)`): the hub and the shell's dev server find a
  plugin's UI by its folder. The media plugin's module is `shelter_media_plugin` (package
  `shelter-media-plugin`), since `shelter_media` is the interface package.
- `entities.py` becomes a package `entities/`, one module per type, at about 300 lines. A
  plugin without entities, such as the agent, has no `entities.py`.
- A plugin with no settings still has `settings.py`, with an empty model.
- `tests/form_values.json` lists stored settings that its form must take: the least, then
  every field set. `shelter typegen` reads it from the plugin's project and writes the
  plugin's form and these values into the SDK's corpus of forms (`corpus.gen.json`), so the
  hub names no plugin (V1).
- A leaf module imports neither `connection.py` nor `entities.py`, so it tests alone.
- Operations stay thin and call into leaf modules. A device adapter is a leaf module;
  `entities.py` holds the state model and the entity class.
- An interface package is `packages/<i>/`: a Python package `src/shelter_<i>/` with one
  module per interface, and its UI in `ui/`, a shared module and an npm package laid out as
  a plugin's `ui/`. One folder holds an interface and its UI, so typegen pairs them by
  folder.

## 5. The hub

### 5.1 Supervisor

One module owns a connection's life: the row, the start under a timeout, the tasks, the
stop, backoff (2 s doubling to 5 min), and health (`ok`, `degraded`, `error`) computed in one
place from the start status, failing jobs, processes, `health()` and the UI bundle. Rules
are v2 §5.1. Every connection has a row and is added, disabled and removed the same way
(V14). A plugin that makes sense only once refuses a second connection in `start()`: it
starts only as the first of `PluginInfo.connections` (§4.4). So it refuses while another
runs, or while another that began to start before it is still starting; at load the
connections begin to start in the order they were added. A connection that is
disabled or removed starts the others of its plugin in `error` again at once, so one that
refused does not wait out its backoff.

The supervisor (`shelter.supervisor`) is the operations' `Connections` (§5.3), so it builds
the one `Operations` and the `Proxies` they share with every connection's hub door, and the
`Routes` that every connection's host adds its routes to. It reads the plugins' UIs
(`supervisor.uis`) when it starts, since a broken one is in health. Its
`supervising()` block is the hub's running life for connections: it restores the last
states, starts every enabled connection, stops the processes of connections that are gone
or off, and flushes the states every 30 s; when the block exits it stops every connection
(each `stop()` bounded to 10 s) and flushes once more. A connection's status changes once
an attempt has stopped, so `error` and `stopped` find its entities offline. A connection id
may not be a hub namespace (§5.3), since that is a hub operation's target.

### 5.2 Registry

Entities by id and by type, with their state and status. It also holds the watchers: the
functions that other parts registered to be called when a state changes, an event is
emitted, or an entity comes or goes (v2's `on_change` listeners). The hub's Sessions
watch to send changes to clients; plugins watch through `hub.watch` (§4.4). It encodes a state
once per change, restores the last states on start with status `restored`, and flushes
dirty ones every 30 s. It keeps each entity's name, type ids and guest default with its
last state, so `hub.entities` lists it and the catalog can check a saved call while the
connection is down.

An entity stays known while its connection is down. While the connection is enabled but
not running, its entities stay listed: `restored` until it adds them, `offline` once an
attempt has stopped, also those it did not add, as after a start that failed. When it
starts again, an entity it adds starts from its last state; once the start is complete,
the entities it did not add again leave (`EntityRemoved`), and so do their saved states.
While the connection is disabled, its entities are not listed
(`EntityRemoved`), but `state` still answers for them and their saved states are kept, as
v2: `restored` for a connection disabled at hub start, `offline` once an attempt of it has
stopped (it was disabled while it ran or started). Enabling it brings them back as
`restored`. Removing a connection removes all of its
entities and their saved states. `EntityAdded` comes each time an entity is listed again:
a connection adds it, also after a restart, or its connection is enabled. So a watcher
reads the name and the types again.

An entity object is added once: `Entity.connection` is set by `attach` and stays after
`detach`, and the registry refuses an object that has one, before it changes anything.

### 5.3 Operations

`call(target, op, args, caller, confirmed=False)` is the one way to run an operation. In
order: find the operation; refuse a guest an operation not for guests; parse the
arguments; refuse a guest the target or an entity argument that guests do not see, an
unknown entity the same way, so a guest learns nothing of a hidden one; check the target;
check `OneOf` and `Within` against its state; resolve entity arguments to proxies; refuse
a `confirm` operation that is not confirmed; bound the call; map errors. The UI, the agent
and automations all use it. An unknown operation or target is `NotFound`; a target of
another type or plugin is `InvalidArguments`; a known target whose connection is down is
`ConnectionUnavailable`. The hub's own operations
(`connections.*`, `clients.*`, `pairing.*`) are registered beside the plugins', owner-only
and no agent tools. Their target is their namespace (`call("pairing", "pairing.approve",
…)`), and `hub.catalog` does not list them, so no plugin offers them as a tool or a step.

The hub needs two things of the supervisor here (`Connections`): the plugin of every
connection it knows, running or not, and the object of a running one. Entity objects come
from the registry. A proxy class is built once per entity class: a subclass of it, after a
base that stands in for `Entity`'s own members, with a forwarder for each of its public
methods and properties, except the names that base has. A proxy refuses setting `state`,
`update`, `offline`, `emit`, `attach` and `detach`, also when the entity class overrides
them: only the entity's own connection changes it. An entity class with a private abstract
member, or a public member named like one of the proxy's own (`subclass`), has no proxy.
A plugin's error in a proxied method or property becomes `OperationFailed`.

### 5.4 Sessions and the wire

```
hub → client
  hello       {client, version, locale}
  sync        {connections: [...], entities: [...]}
  connection  {id, connection | null, entities}        replaces that connection's slice
  state       {id, value, status, at}                  coalesced
  event       {entity, event, data}
  result      {id, ok, result, error}
  channel     {channel, …}

client → hub
  call        {id, target, op, args, confirmed?}
  channel     {channel, …}
```

- An entity on the wire is `{id, connection, name, types, guests}`. After `sync`, and after
  each `connection`, a `state` message follows for each of its entities that has a state.
- An `event` names the event's type id as `event` (`demo.pressed`): `type` is the
  message's.
- An `event` goes to every client that may see its entity.
- A guest sees a connection through an entity or a page for guests. Its `ui` lists only
  the pages for guests, and its `health` only the level: a problem names hosts and
  accounts.
- A connection on the wire is `{id, plugin, name, status, health, ui}`: `ui` is the
  bundle's `{entry, css, pages}` from its manifest (§8), each page `{id, title, icon,
  guests}`. Its setup operations are not on the socket, which guests read too: the owner's
  view of a connection in `connections.list` lists them as `setup: [{op, description}]`.
- A client's outbox sends in order. A newer `state`, `connection` or `latest` channel
  message replaces the unsent one of its key and goes last, so an event never comes before
  the slice that brings its entity. A client with 1000 results, events and channel messages
  without `latest` unsent is closed (1013) and syncs again.
- The per-role view, the 30 s idle close, `ping` and the `pairing` channel are as v2.

**HTTP**

| Route | Why HTTP |
|---|---|
| `POST /api/pair`, `/api/pair/check` | Before a client has a token |
| `/c/<connection>/<path>` | A connection's routes (§4.5) |
| `/`, `/assets/*`, `/sdk/*`, `/plugins/<plugin>/ui/*`, `/tv/`, icons and the manifest | Static files |

### 5.5 Auth, 5.6 Processes, 5.7 Storage

Auth and processes are v2 §5.5 and §5.6, with one addition. `processes.directory` stays in
the runtime directory, which a reboot empties: it holds files each start writes again.
`processes.data_directory` is `processes/<connection>/` under the data directory: state a
process must keep, such as a Zigbee network's keys. The plugin creates it. A stop, a restart
and a disable keep it; removing the connection deletes it, as it deletes the store. A test
hub has its own data directory, so it never touches the real one's.

| What | Where |
|---|---|
| Machine settings: host, port, public URL, locale, backup folder and count | `config.toml` |
| Connections (settings, secrets, enabled, guest overrides), clients, last states, store keys, store records | `shelter.db` (SQLite, WAL) |
| The admin socket, the hub locks | As v2 |
| Connections' process data | `processes/<connection>/` under the data directory |

The `connections` and `clients` tables keep v2's shape (V18). Migration 0005 adds `records`
and replaces `last_states.type` with `types`, the entity's type ids; it empties the last
states (§10). The systemd service and `shelter service tailscale` are as v2. A backup
archive holds `shelter.db` and `config.toml`, as in v2, and each connection's process data
under `processes/<connection>/`; a restore extracts `processes/` into the data directory.

Migration 0006 adds the entity's `name` and `guests` (the plugin's default) to
`last_states`, for the registry (§5.2). Migration 0007 drops v2's plugin tables, which
`shelter import-v2` emptied into the store at the cutover (§10); while one still holds a row
the migration fails, so the hub does not start on a v2 database that was not imported.

`config.toml` holds no secret, so the hub reads it whatever its mode. A v2 section left in
it (`[llm]`, `[agent]`, `[automation]`, `[streams]`, `[screen]`, `[notify]`) is refused by
name, as any unknown section is.

## 6. The media interfaces (`shelter-media`)

```python
# Each type parameter has a default, the state model it is bound to:
# StreamSourceS = TypeVar("StreamSourceS", bound=State, default=State)  (typing_extensions)
class StreamSource(Entity[StreamSourceS]):         # media.stream_source
    async def stream(self, request: StreamRequest) -> Stream: ...  # abstract
    async def relay(self, path, query, headers) -> Relayed: ...    # optional; refuses
    async def streaming(self, status: StreamStatus) -> None: ...   # optional; default: nothing

class Library(StreamSource[LibraryS]):             # media.library (v2's media.Source)
    @query(...) async def browse(self, node=None, cursor=None, sort=None, ...) -> MediaPage
    @query(...) async def search(self, query, cursor=None, kinds=None) -> MediaPage
    @query(...) async def detail(self, item) -> MediaDetail        # optional
    @query(...) async def home(self) -> tuple[MediaSection, ...]   # optional
    async def image(self, ref: str, width: int | None) -> Image: ... # optional; refuses
    async def progress(self, item, position, state, session) -> None: ...  # optional

class Player(Entity[PlayerS]):                     # media.player
    @action(...) async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None
    @action(...) async def control(self, command: Command) -> None
    @action(...) async def seek(self, position: Position) -> None
    @action(...) async def volume(self, level=None, muted=None) -> None
    @action(...) async def select_track(self, kind, track) -> None
    @action(...) async def shuffle(self, on: bool) -> None         # optional
    @action(...) async def repeat(self, mode: Repeat) -> None      # optional
```

- An abstract method must be implemented. An optional one has a body that refuses, or does
  nothing: an operation with `invalid_arguments`, and `relay` and `image`, which serve a
  route's bytes, with `not_found`.
- Each interface is generic in its state model, so an implementation may add fields:
  `class SpotifyPlayer(Player[SpotifyPlayerState])`. Its type parameter defaults to that
  model (`typing_extensions.TypeVar(default=)`), so `hub.get(Library, …)` is a
  `Library[LibraryState]`. Operation ids follow §4.3:
  `media.player.play`, `media.library.browse`, `media.tv.power`,
  `media.audio_output.set_output`.
- **`Stream`** is a `UrlStream`, playable as it is (with tracks and subtitles), or a `Feed`,
  which needs encoding: `Feed.device(...)` (a USB camera) or `Feed.url(...)` (a network
  camera's RTSP address), v2's `Source.device` and `Source.url`. `Feed.sound(...)` is a
  PulseAudio source with no picture (a PipeWire sink's monitor). A `UrlStream`'s URLs are
  paths that its source's `relay` serves; the media plugin gives the player its own route
  for them. `StreamRequest.item` is `None` for the source's own stream (a camera's). A
  source that cannot be watched now raises from `stream`, and the viewer gets its error
  (v2's `Streams.report`).
- A library that plays only on its own players (Spotify) refuses `stream`, and its
  `LibraryState.features.streams` is false.
- **Device facts** (V5) replace v2's capabilities. Those that are state stay top-level:
  `volume` and `muted` are `None` on a player, a TV or an output without them. The others
  go in a nested `features` model (§4.2), out of the summary: `PlayerFeatures` (`seek`,
  `skip` for next and previous, `stop`, `streams` for v2's `stream`: a screen, and
  `spectrum`), `LibraryFeatures` (`streams`) and `AudioOutputFeatures` (`bluetooth`, v2's
  `connect`). `AudioOutputState.connections` are the values `set_output` takes;
  `TvState.apps` and `inputs` those `open` takes. Play and pause are every player's.
- `PlayerState.stream_source` names the source a player shows, as v2's `video` did; its
  `title` is then the source's name.
- **`Playable`** is an item id (`<library>:<native id>`) or the id of a `StreamSource`
  entity. So `play` shows a film or a webcam, and v2's `screen.watch` goes away. `play`
  takes the `Caller` (§4.3): a player that shows another connection's source refuses a
  guest a source that guests do not see.
- **`streaming(status)`** tells a source who is watching it (`streaming`, `viewers`, `size`,
  `codec`, `audio`, `error`). The webcam writes them into its own state; a library leaves it out.
- `shelter_media.tv` has `Tv` (`power`, `open`, `remote`, `toast`) and
  `shelter_media.audio` has `AudioOutput` (`set_output`, `set_volume`, `connect`), as v2's
  contracts. They move to their own package when something outside media needs them.
- **An output on a screen.** An output's connections are `wired`, `bluetooth` and `screen`.
  A PipeWire output with a `screen` (a player, such as `media.tv`) has a null sink of its
  own, `shelter_<id>`, and its entity is also a `StreamSource` whose feed is
  `Feed.sound("shelter_<id>.monitor")`. `set_output` on its screen connection calls the
  screen's `play` with the output's id, which turns the TV on, and then moves the sound to
  the null sink: a screen that cannot play leaves the sound where it was. Switching to
  another output stops the screen while it still plays the output. The last switch asked for
  wins: a switch that another overtook while its screen started fails, and stops the screen
  unless the later switch asked for the same screen.
  Its volume and mute are the screen's. The null sinks outlive the connection, so a hub restart
  leaves the sound where it is. `set_output`'s bound is 120 s, since the screen's `play` may
  take 90.
- The values (`MediaItem`, `MediaPage`, `MediaDetail`, `MediaSection`, `PlayerState`, …)
  and their rules are v2 §4.4.

## 7. Agent, media, automations, notify

Four plugins that most homes run and the shell knows by name. Each is a plugin on the SDK
and keeps v2's behaviour; the sections named hold the rules.

### 7.1 Agent (v2 §5.8)

Tools come from `hub.catalog`, filtered by the asking client's role. A tool call is
`hub.call(target, op, args, caller=<the client>)`. Confirmation: the hub refuses a
`confirm` operation; the agent shows the call on its channel, waits for the person's
answer, and calls again with `confirmed=True`. Conversations, runs and facts are
collections in its store. The transport is its channel, `agent.chat`: a client asks,
cancels and starts a new conversation on it, follows its run's events, and answers a
`confirm` event, which is a channel request, with `{approve}`. Its status says whether the
client may ask, and why not as `reason`, `{code, message}`. The history (runs,
conversations, facts) is read and deleted with owner-only operations on its connection,
which are no agent tools and no automation steps. Its settings (the endpoint, model, API key, limits) are its
connection's (V10); v2's `[agent] enabled` is the connection's own enabled state (V14).

### 7.2 Media (v2 §5.7, §6.2, §6.3, and the hub's `media.py`)

- **The screen.** A `Player` per `Tv` entity and per web client, over the channel
  `media.screen` to the TV app and the shell. Play resolves a `Playable` to a `Stream`
  through `hub.get(StreamSource, …).stream(request)`, and reports progress to the library. A
  screen (`media.screen`, `media.<local id>`) sets `features` `streams`, `seek` and `stop`,
  and the TV's `volume` and `muted`. A TV's screen is `media.<local id>` when the TV's
  connection id is its own plugin's, else `media.<connection>_<local id>`, also when that
  id is another plugin's, as v2's. The plugin is the package of the TV's first type id: a
  shipped plugin's types are in its own package (§4.2). So the id does not depend on which
  plugins are installed, and it holds while the TV's connection is down. The play command
  carries a `FileStream` (a `UrlStream` whose paths are under the plugin's
  `stream/<source>/` route) or a `LiveStream` (the source and its
  name; the screen plays it through the `live/` routes): `@shelter/media`'s `PlayerStream`.
  A guest, and a TV app paired as a guest, may show only a source that guests see. The
  setting `allow_any_screen` makes any client a screen of its own (the TV app in a browser).
  A web client (its hello's `kind` is `web`) is always a screen of its own, named after the
  client, never a TV's. It is kept for the same client through a reload and goes once
  that client has been away 30 s. A screen registers no UI entry: `@shelter/media`'s `media.player` entry draws it.
- **The engine.** A `Feed` goes through go2rtc (`self.processes`), and the player gets a
  live stream under the plugin's routes. The engine starts with the first feed. It calls
  `streaming(status)` on the source as viewers come and go, and when the media connection
  stops (`streaming: false` with the error that live pictures are off). v2's `[streams]`
  settings (the program, the ports, WebRTC's interfaces and addresses, the encoder) are the
  media connection's. A second media connection would run a second go2rtc on the same
  ports, so it refuses to start while another runs or began to start before it (§5.1).
- **Feeds.** A source's feed is what `stream` gives for its own picture (`item` `None`). The
  plugin asks every stream source that is no library when it comes (`hub.watch`,
  `EntityAdded`), and again when a viewer asks for it: a source that cannot be watched now
  raises, and the viewer gets its error, while its feed stays in go2rtc. A changed feed
  reaches go2rtc before the viewer's request. Changes reach go2rtc after 1 s of quiet, since
  each change restarts it. A sound feed is one ffmpeg command with two tracks, AAC at
  256 kb/s for MSE (the TV app) and Opus at 192 kb/s for WebRTC; it has no MJPEG companion,
  so its `mjpeg` and `snapshot.jpg` routes refuse with `invalid_arguments`.
- **First start.** The hub sends no signal that every connection has started. The first sync
  waits until no stream source that `hub.entities` lists is `restored` (its connection has
  added it again, or an attempt has stopped: §5.2), at most 20 s. A viewer who asks before
  then waits for that first sync. So after a hub restart go2rtc gets the whole list at
  once, and keeps running with its viewers when the list is the same.
- **The byte proxy.** Routes `image/<library>/<ref>?w=<width>`, `stream/<source>/<path>`
  and `live/…`, for guests too. A live picture keeps v2's three transports and their order
  in the browser (WebRTC, then MSE, then MJPEG), and the snapshot; the TV app uses MSE.
  Each route checks that the caller may see the source, then calls `image` or `relay` on
  it, or the engine. A source may have to start a transcode, so the plugin gives the whole
  `stream` or `relay` call 30 s (v2's bound), through `hub.get(…, timeout=)`, however many
  requests the source makes; the route's own bound is a little longer, so the client hears
  that the relay lapsed. `image` and `progress` keep the proxy's 10 s. The image cache and
  the header and type filters are v2's. A guest sees a source that `hub.entities` lists for
  guests, and gets `NotFound` for any other, also while its connection is down; this holds
  for every route and for `media.webrtc`.
- **Live transports over GET** (§4.5). WebRTC's offer has a body, so it is the media
  connection's query `media.webrtc(source, offer)`, for guests, no agent tool and no step;
  it answers `{sdp}`. MSE is `live/<source>/mse?codecs=<the player's codecs>`: the route
  hands go2rtc the codecs, waits for its first message within the route's bound, and
  answers with the fragmented MP4 as the body, go2rtc's chosen MIME type as its
  `content-type`. What this costs against v2's WebSocket: a body that breaks off mid-stream
  has no close reason, so the reason is the source's `error` (`streaming`), which the
  picture shows; and on a plain-http LAN (HTTP/1.1) each MSE or MJPEG body holds one of a
  browser's six connections per host while it is read, so a picture runs only while it is
  on screen and stopping it aborts the request.

### 7.3 Automations (v2 §6.1)

It watches state and events through `hub.watch`, checks steps with `catalog.validate`,
runs them with `hub.call` as confirmed (an owner approved them by saving), and keeps
automations and runs in its store. New: an **event trigger** (entity, event type, optional
field matches). The location for sun times is its connection's setting.

- A step is a `Call` (`{target, op, args}`) or a wait (`{delay}`). A step may not be a
  `confirm` operation (it would run with no person to ask), a `setup` one (§4.3), or one
  that forms do not offer (`ui=False`, such as `agent.forget`).
- An event trigger is `{kind: event, entity, event, match}`: `event` is the event's type
  id, and `match` maps a field of the event, or a dotted path into it, to the value it must
  have. A step's string argument may say `{event.<path>}`, as it says `{old.<path>}` and
  `{new.<path>}` for a state trigger.
- Saving checks that an event trigger's entity is known, that one of its types emits the
  event (`catalog.types()`), and that each `match` key names a field of the event's schema.
  An entity of a disabled connection is not listed, so its trigger passes, as a step's
  target that is down does.
- The connection's operations are `save` (`confirm`; it returns the entity id),
  `operations` (the actions a step may use, each with its targets now and
  `catalog.form`) and `events` (each entity type's events, for the editor). The rest act
  on one automation, so they are the `automation` entity's: `run` (`guests`, so guests run
  scenes, the entities they see), `enable`, `delete` (`confirm`), `runs` and
  `definition`. A step may run a scene; an automation that runs itself fails that step,
  since it is running.

### 7.4 Notify (v2 §6.4)

`notify.push` as v2. Subscribe, unsubscribe, the public key and the test are operations on
its connection, not HTTP routes. Subscriptions are a collection; revoked clients come from
`hub.clients`.

## 8. UI

`docs/ui.md` stays the contract for the look, the components and the shell. v3 changes
these parts of it:

```tsx
export default {
  entities: {
    "tapo.light": { icon: () => Lightbulb, tone: lightTone, sizes, card: LightCard, detail: LightDetail },
  },
  pages: [{ id: "library", view: Library }],
} satisfies PluginUi;
```

- **Per type.** The shell draws an entity with the entry of its first type that any loaded
  UI registers. `@shelter/media` registers `media.player` and `media.stream_source`, so a
  plugin that implements an interface works with no UI of its own.
- **Pages.** The bundle's manifest lists each page's id, title, icon and `guests`; the hub
  passes it in `ui`. A page shows while a connection of its plugin runs and gets that
  connection. Operations check their own permissions; a page grants nothing. A page names
  no entities, so home and the catalog offer every entity; v2's kept a page's entities off
  home.
- **Shared modules.** The shell serves `@shelter/sdk` and `@shelter/media`, the npm packages
  `packages/ui/` and `packages/media/ui/` (an interface package's UI is in its `ui/`,
  `packages/<i>/ui/`). The SDK holds the design system, the layout primitives, charts, forms
  and the generic hooks (`useEntity`, `useEntities`, `call`, `useQuery`, `useTopic`, `useEvent`, `routeUrl`,
  `usePageRoute`). A component of one domain goes in that domain's module.
- **Typed calls.** `shelter typegen` writes each package's state types and its operations
  map (an operation id with its arguments and its result), so after
  `const tapo = operations<TapoOperations>()`, `tapo.call(light.id, "tapo.light.set", {on:
  true})` is checked. `call` with a plain string is for an id known only at run time.
  Typegen finds a plugin's UI as the hub does (§4.8) and an interface package's UI in
  `packages/<i>/ui/`, with the entity types the modules of `shelter_<i>` define; it
  imports that package by name, so the hub still depends on no interface. The map
  `<Package>Operations` holds every operation of the package's types (and its
  connection's), each `{args: <Op id>Args, result}`, the result as serialized. The SDK's
  `wire.gen.ts` holds the wire's messages, the pairing bodies, the query data a page draws
  (`SeriesData`, `TableData` and their parts) and `HubOperations`, which the shell calls. `make check` fails on a generated file that is out of date.
  The named types include the plugin's `models` (§4.1). A plugin with a UI gets them in its
  `ui/src/types.gen.ts`. `shelter typegen` also gives every installed plugin's types, and
  the shell decides which plugins it calls itself (`SHELL_PLUGINS` in
  `apps/web/scripts/typegen.ts`, now notify, agent and automation): each gets its named types and its
  `<Name>Operations` map in `apps/web/src/core/<plugin>.gen.ts`. The hub names no plugin (V1).
  A plugin with no UI of its own whose id is an interface package's name has its types,
  models and operations in that package's file: `@shelter/media` holds the media
  connection's `media.webrtc` and the `screen` channel's messages (`ScreenHello`,
  `ScreenReport`, `ScreenReply`, `ScreenAssignment`, `ScreenRequest` with `FileStream` and
  `LiveStream`). Once `apps/tv/app/src` is in the repository, typegen writes the TV app's
  `api.gen.ts` too: the socket's hello, `sync`, `connection` and `state` (which name its
  media connection and a stream source's `error`), a channel message and the pairing
  bodies. The TV app reads the screen messages from `@shelter/media`'s generated file
  (its `./types` export, which imports nothing).
- **The shell** keeps the frame, navigation, the dashboard, settings, chat and the player.
  Settings draws every connection's form and setup actions the same way. Chat shows while
  an agent connection runs, the player while a media connection does.
- The TV app is the client of the `media.screen` channel, as v2.

## 9. Testing

As v2 §8: hub tests define tiny plugins inline; each plugin tests itself against doubles
at its I/O edge in a real hub; doubles for go2rtc, the model and the user manager live in
tests.

A plugin's tests may depend on the hub and on one other plugin, the media plugin: a
stream source (a camera) is tested with its picture going through the media connection's
routes, on the doubles of `plugins/media/tests/live_doubles.py`. Such a plugin names
`shelter-media-plugin` in its dev group. Any other import of a plugin by another is refused
(`scripts/check_layers.py`).

## 10. Migration

v3 was built on a branch while v2 on `main` ran the home: `core/` and `kernel/` new from
this document, then `interfaces/media/`, then the plugins one per slice, then the shell and
the SDK (`docs/plan.md`). Those folders are now `packages/sdk/`, `apps/hub/` and
`packages/media/`, with `interfaces/media/ui/` at `packages/media/ui/`.

The cutover ran on the home on 2026-11-25; its checklist, `docs/cutover.md`, is at commit
`c6185c6`. The `connections` and `clients` tables were kept, so connections, their secrets
and paired devices carried over.
The one-shot command `shelter import-v2` ran once with the hub stopped. It added the
connections `agent`, `media`, `automation` and `notify` with the settings of v2's
`config.toml` sections, copied the automations and their runs, the agent's conversations,
runs and facts, and the push subscriptions into their stores, and mapped each v2 step to a
`Call` by the table in `docs/plan.md` slice 39. Migration 0007 then dropped v2's tables.
The last states started empty. Entity ids did not change, except that a v2 screen
`screen.<local>` is now `media.<local>`. After the cutover the command was removed; it is
at commit `08318ea`.

## 11. What goes away from v2

| v2 | Replaced by |
|---|---|
| `EntityType`, `Entity` record, `EntityHandle`, `capabilities`, `options`, `ranges` | `Entity` objects with one state model (V3, V5) |
| `Contract`, `@default`, hub-only methods, `Ref`, "the first `Ref` is the target" | Abstract entity classes, plain methods (V4, V7) |
| Per-plugin operation ids, the implicit `connection` argument | `call {target, op}` (V6) |
| `Scope`, the basic and advanced tiers, `single`, `hub_database` | One `Connection` surface (V2, V14) |
| `hub.run`, `hub.stream`, `hub.progress`, `on_change`, `on_entities` | `hub.get`, `all`, `watch`, `call` |
| `self.clients.register` | `self.channel` |
| Contract types in core | `shelter-media` |
| Hub `media.py`, `http/media.py`, `video/`, `http/video.py`, `self.streams`, the `video` type, `screen.watch` | The media plugin, `StreamSource`, `Feed` (V12, V13) |
| Hub `oauth.py`, `http/oauth.py`, the `OAuth` base, `connections.oauth_start` | Setup actions, `OAuthLogin` (V11) |
| Plugin JSON routes | Operations |
| Plugin tables in the hub's migrations | `store.collection` (V9) |
| `[llm]`, `[agent]`, `[automation]`, `[streams]`, `[screen]`, `[notify]` in `config.toml` | Connection settings (V10) |
| `pages()`, `Page`, pages on the wire | Pages in the plugin UI (V15) |
| D11, no events | Typed events (V8) |
| One `card` function per plugin; media components in the SDK | Registration per type; `@shelter/media` (V15, V16) |
| The agent, screen, streams, automations and push inside `hub/`; always-on plugins | Ordinary plugins in `plugins/` (V14) |

### Not carried over: unused in v2

An audit of v2 (2026-11-24) found these with no caller outside tests. v3 does not port them.
None is a function a person, the agent or a plugin uses; no function is dropped.

| v2 | Why it is unused |
|---|---|
| `connections.get`, `agent.runs` | No UI calls them; tests only |
| `Source.program`, `Source.frames` | No plugin uses them; `frames` was for tests. `Feed` keeps the device and URL forms |
| `processes.stop`, `processes.state` on a connection | No plugin calls them; the hub reads process state for health itself |
| `clients.broadcast` on a connection | No plugin calls it; only the hub's `pairing` channel broadcasts |
| The admin socket's own five routes | The socket serves the one operation entry point as an owner: `POST /call` takes a `call` message and answers its `result` (§5.4). Every `shelter clients` command stays and calls an operation: `pairing.pending`, `pairing.approve`, `pairing.deny`, `clients.list`, `clients.revoke` |
| About 30 exports of `@shelter/sdk` that nothing outside it imports | The SDK exports what the shell or a plugin UI uses |
| The SDK's `SearchField`, `ValueRow`, and the registry's Avatar and Carousel | Nothing draws them; `SearchField` had only its own tests |
| Redeclaring an operation in a subclass, with its decorator | No v2 plugin subclasses its own connection: each subclasses `Connection` directly. v3 declares an operation once (§4.3) |

## 12. Where each v2 function goes

| v2 function | v3 |
|---|---|
| Connections: add, change, enable, remove, guest overrides, suggestions, health, backoff | Hub Supervisor; unchanged |
| Pairing, clients, roles, the CLI, the hub lock | Hub Auth; unchanged |
| State, restore, persistence, coalescing | Hub Registry and Sessions; unchanged |
| Operations, guests, confirmation, timeouts | Hub Operations |
| Processes | Hub; unchanged |
| Agent: loop, tools, snapshot, memory, history, limits, speech | The agent plugin |
| Media browse, search, detail, home, sort, totals, saved, queue | `Library` and plugin operations |
| Playback on a TV, in a browser, on Spotify; tracks, subtitles, progress | `Player`; the media plugin's screen |
| Artwork and stream bytes through the hub | The media plugin's routes |
| Cameras: live view, snapshot, on a TV, viewer state | `StreamSource` with a `Feed`; the media plugin's engine |
| A player's spectrum | Spotify's channel with `Topics`; unchanged |
| TV power, apps, remote, toast; audio outputs | `Tv`, `AudioOutput` in `shelter-media` |
| Developer Mode renewal | lgtv's daily job and its setup action; no automation step, since the job renews daily |
| Automations, scenes, triggers, conditions, references, runs, the editor | The automations plugin, plus event triggers |
| Web Push | The notify plugin |
| Spotify login | A setup action |
| Plugin pages, charts and tables | Pages in the plugin UI; `@query` operations |
| The dashboard, cards, detail, tone, settings, chat, the player, i18n | The shell; `docs/ui.md` |
| Typegen, backup, deploy, Tailscale | Unchanged; backup adds the connections' process data (§5.7) |

## 13. Open

Nothing. The two open points were settled in their slices: a route handler's signature
(§4.5) by slice 3, served by slice 13 and proved by the media relay of slice 31; and
`docs/ui.md`, edited for §8 by the web slices. Slice 38c checked each section and decision
against the code (`docs/parity.md` §6).
