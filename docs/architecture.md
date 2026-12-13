# Shelter — Architecture

Architecture contract for the hub (`apps/hub`), the Python SDK (`shelter-core`), the interface packages (`packages/`), and plugins (`plugins/`).

## 1. Decisions

| # | Decision |
|---|---|
| V1 | **Two layers.** The hub provides primitives and knows no domain. Everything else is a plugin: agent, media, automations, notify, devices, and data sources. A new plugin or shared interface requires no hub changes. |
| V2 | **Public SDK only.** Every plugin uses the same public SDK with no private hub access. |
| V3 | **Entity objects.** An entity has typed state, operations (methods), and typed events. |
| V4 | **Interfaces live in interface packages**, not core. An interface is an abstract entity class. Plugins import core and interface packages, never another plugin. |
| V5 | **Device facts are state.** A field that is `None` means the device lacks that capability. |
| V6 | **Connection operations.** Connections can expose operations for actions that belong to no entity. Call targets are entity IDs, connection IDs, or hub namespaces (`pairing`, `connections`, `clients`). |
| V7 | **Typed proxies for cross-plugin calls.** `@action` and `@query` govern client and agent access; plugins call each other via typed proxies. |
| V8 | **Typed events.** Entities emit typed events for automations and listeners. |
| V9 | **One store.** Key-value data and collections of typed records per connection; no plugin tables, SQL, or migrations. |
| V10 | **Connection settings live in the DB.** `config.toml` holds machine settings only. |
| V11 | **Setup actions.** Connections mark interactive setup operations (`setup=True`), rendered as buttons on the Connections screen. |
| V12 | **Connection routes.** Connections serve HTTP bytes under `/c/<connection>/`. |
| V13 | **Unified `StreamSource`.** Anything playable implements `StreamSource`, returning either a `UrlStream` or a raw `Feed` that the media plugin encodes. |
| V14 | **No always-on plugins.** Agent, media, automations, and notify are regular connections that owners can add, disable, or remove. The shell shows chat/player while a matching connection runs. |
| V15 | **Runtime plugin UI bundles.** Plugins register views per entity type and declare their own pages; entities without a custom card fall back to their interface's card. |
| V16 | **Domain-free `@shelter/sdk`.** Media UI components live in `@shelter/media`; the shell owns chat and the player. |
| V17 | **Typed UI calls.** Typegen generates both state models and operation call maps. |
| V19 | **Plugin UIs ship in this repository.** A bundle loads at runtime (V15), but the shell is built with the UIs it knows: its style sheet holds their Tailwind classes, it serves each interface package's UI as a shared module, and it draws the page icons it has. So a new plugin needs no hub change (V1), and a new interface package's UI or a new page icon is a shell change (§8). |
| V20 | **Core names its two readers of operations.** An operation's metadata says whether the agent offers it (`agent=`) and whether forms offer it (`ui=`); `Plugin.guidance` is text for the agent and `Entity.capture()` a call for the automation editor. They are in core because every plugin writes them and the hub passes them on in the catalog without reading them. A third reader adds its own flag; core never imports a plugin. |

Core invariants: in-process trusted Python plugins, multiple connections per plugin, uv workspace, guest visibility per entity, JSON-only WebSocket wire protocol, scenes as triggerless automations, systemd user units for managed processes.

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
apps/tv/              the TV app (app/), which the hub serves at /tv/, and the webOS
                      launcher (launcher/), the installed app that opens that page.
packages/sdk/         shelter-core: the SDK (§4). Depends on pydantic and httpx only.
packages/ui/          @shelter/sdk: the plugin UI SDK, a shared module of the shell.
packages/media/       shelter-media: the media interfaces (StreamSource, Library, Player,
                      Tv, AudioOutput and their values). Its ui/ is @shelter/media, their
                      UI, a shared module.
plugins/<p>/          shelter-<p>: agent, media, automation, notify, tapo, spotify, …
                      Each has its Python, its ui/ and its tests (§4.8). <p> is the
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
| `id` | Its connection id |
| `settings` | Its validated settings model |
| `locale` | The hub's language (`[hub] locale`), for text the connection writes into a value |
| `log` | A logger named after the plugin and, when its id differs, the connection |
| `http` | The hub's shared `httpx.AsyncClient`; a connection that needs its own TLS trust (a cluster's CA) builds its own client and closes it in `stop` |
| `add(entity)`, `remove(local_id)`, `entities` | Its entities; `add` returns the entity |
| `every(seconds, job, now=)` | Polling; a failing job makes health `degraded` |
| `spawn(coro)` | A long-lived loop; if it raises, the connection crashed |
| `save_settings(**changes)` | A refreshed token; validated and stored |
| `store` | Key-value and collections (§4.6) |
| `processes` | Programs that outlive the hub (§5.6): `ensure`, `keep`, `directory`, `data_directory` |
| `channel(name, handler)` | Live messages with clients (§4.5); returns the channel id |
| `route(path, handler, guests=, timeout=)`, `public_route(path, handler, timeout=)` | Bytes over HTTP (§4.5) |
| `hub` | The rest of the home (§4.4) |
| `start()` | Abstract: connect and add entities. Raising, or taking longer than the plugin's `start_timeout`, is a failed start (§5.1) |
| `stop()` | Optional: release what `start` took. The hub has ended the connection's jobs and loops and the calls into it by then; bounded to 10 s |
| `health()` | Optional: a problem to show, or `None` (§5.1) |

The hub builds a connection as `Tapo(host)`: `host` is its `ConnectionHost[S]`, the
protocol for the hub's side of one connection, and every member reads from it or
passes to it. A plugin that overrides `__init__` takes `host` and calls `super()`. The
hub builds the connection again for each start.

`Settings` is a pydantic model. It is stored in the DB for every connection (V10), secrets
included, and drawn as a form. `Secret[T]` marks a secret field. Secrets are top-level
fields only; a nested one is refused when the class is defined. Clients get the other
values and the names of the secrets that are set, never a secret's value. There is no
settings migration: stored settings that no longer validate put the connection in `error`
until the owner edits them.

**Forms.** The hub compiles a settings model, or an operation's arguments, into a
`FormSpec`, a closed tree of nodes that the SDK draws (`ui.md` §8.5). A widget follows
from the type; a plugin names none. The markers of `shelter_core.forms` are optional, and
each adds one `x-shelter-*` key to its field's JSON Schema: `Group(title, collapsed=)` puts
a field in a section (`ADVANCED` is the shared collapsed one), `Multiline(code=)`,
`Unit(symbol)`, `Labels({value: label})` for a choice, `Suggest(source)` for values the
plugin suggests when the field's list opens (`Plugin(suggest={source: fn})`), and
`Managed()` for a top-level secret with a default that the plugin's own flow sets (an OAuth
refresh token, a TV's pairing key): nobody types it. A shape the compiler does not know is
a `json` node for that part only, so the form always opens. The agent keeps plain JSON
Schema.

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

- An entity has an id (`<connection>.<local_id>`), a name, its types, a state, a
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
  entity without a state of its own starts from it, so `update` merges into it, and it
  reports nothing until the plugin sets or updates it. `connection` is the
  connection that added it, `None` before; it stays after `detach()`, since an entity
  object is added once.
- **Summary.** A state's top-level scalar fields are its summary, for the agent's snapshot
  and for triggers: the agent reads state as a client does, and its snapshot of the home
  holds the same fields a trigger compares. Lists and objects are detail. So a scalar device fact that is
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
| `sees(role, entity_id) -> bool` | Whether a client of `role` sees the entity |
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
- A proxy call runs as the hub: no role check, no confirmation. Only `call` checks its
  caller. So a route, a channel or an operation that reaches another connection's entity
  for a client asks `sees(role, entity_id)` first: an owner sees every listed entity, a
  guest those for guests after the owner's override, and nobody one that is not listed, so
  a guest cannot tell a hidden entity from one that is not there. `EntityInfo.visible_to(role)`
  is the same rule for an entity already in hand, and the hub's own view, catalog and call
  path use it: the rule is written once, in core.
- A call into a connection ends when that connection stops (§5.3): a proxy call, like a
  call by name, raises `ConnectionUnavailable` then.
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
  starting in the order they began to start; and `names`, each of its connections, running
  or not, as a person reads it, §5.1); the agent's prompt carries the guidance of the
  running ones.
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
  client.request`, and sends frames a slow client may skip with `latest=`. A client's first
  message on a channel opens it (that message is `hello`); its socket closing closes all
  its channels. The handler's methods are sync and must be cheap; slow work goes to the
  connection's own tasks. A message's body is its fields other than `type`, `channel`, `id`
  and `reply`. The hub's request carries an `id`, and the client answers with `reply` set
  to it; a lapse is `OperationTimeout`, a socket that closes first `ConnectionUnavailable`.
  `client.send(channel, msg, latest=key)` replaces this channel's unsent message of the
  same key (§5.4). Used by the media screen (the hub tells a TV to play) and the agent (a
  reply in pieces). There is no broadcast: a handler sends to the clients that opened its
  channel.
- **Topics.** `Topics(self, name, changed, allowed=)` handles the channel `name` for live
  streams that cost something to make (Spotify's spectrum). A client sends `{do: "watch",
  topic}` and `{do: "unwatch", topic}`; its socket closing unwatches everything. It calls
  `changed(topic, watched)` when a topic gains its first watcher and loses its last,
  refuses a topic that `allowed(client, topic)` denies, gives the watched topics as
  `watched()`, and `publish(topic, msg)` sends `{…msg, topic}` to the topic's watchers with
  `latest=topic`.
- **Route.** `self.route("image/{ref}", handler, guests=False)` serves GET
  `/c/<connection>/image/<ref>`. The hub checks the token, the origin and the role,
  bounds the handler (`timeout`, 10 s) until it returns, ends it if its connection stops
  first (503, §5.3), and maps errors. A segment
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
  ends. This is what the media relay needs (§7.2): it passes `range` and `accept` on and
  streams the source's answer back. A route answers GET only: anything with a body is an
  operation.
- **Errors over HTTP.** Each class of core's error hierarchy carries its wire `code` and
  its HTTP `status`: `InvalidArguments` 400, `PermissionDenied` 403, `NotFound` 404,
  `ConfirmationRequired` 409, `OperationFailed` 502, `ConnectionUnavailable` 503,
  `OperationTimeout` 504, any other error 500. `http_status(err)` is the one map; the
  hub's HTTP and a handler that writes its own error page (`OAuthLogin`) both use it.

### 4.6 Store

```python
await self.store.set("known", value)                      # key-value: get, set, delete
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

The automation, agent and notify plugins keep everything in collections
(`apps/hub/tests/test_store.py` runs each of their queries):

- Automations: `automations`, and `runs` grouped by automation at their start. At start
  the plugin reads each automation's last run, the newest of its group.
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
- A connection without its account says so in `health()`.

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
place from the start status, failing jobs, processes, `health()` and the UI bundle. Every
connection has a row and is added, disabled and removed the same way (V14). A plugin that makes sense only once refuses a second connection in `start()`: it
starts only as the first of `PluginInfo.connections` (§4.4). So it refuses while another
runs, or while another that began to start before it is still starting; at load the
connections begin to start in the order they were added. A connection that is
disabled or removed starts the others of its plugin in `error` again at once, so one that
refused does not wait out its backoff.

- A crash is `start()` raising or timing out, or a `spawn()` loop ending with an error. A
  failing `every()` job only makes health `degraded`, and the job keeps running.
- A failed start or a crash is retried after the backoff; `stop()` runs after either. The
  backoff starts over only after a run as long as its maximum. Stored settings that do not
  validate are an error without retries, until they change.
- **Health.** `error`: the connection is not running, its `health()` raised or took longer
  than 5 s, or one of its processes exited with a fatal code. `degraded`: it runs with a
  problem, a failing job, what its `health()` returns, a process that systemd restarts, or
  its plugin's broken UI bundle. Else `ok`. Health is computed when it is read, and a
  change reaches the listeners (`Supervisor.watch`, so every client's `connection`
  message, §5.4) without being asked for: a job that begins to fail, fails differently or
  passes again has it read at once, and every running connection's is read every 30 s,
  since `health()` and a process change without telling. A read that differs from the last
  one tells the listeners, whoever asked.
- A connection id matches `^[a-z][a-z0-9_]*$`, is unique and is no hub namespace (§5.3),
  since that is a hub operation's target. A new connection's id defaults to its plugin's,
  then `<plugin>_2`, `<plugin>_3`, …
- A connection is named as a person reads it, never by its id: by the name its owner gave
  it, stored in its row (`connections.add`'s `name`, `connections.rename`, which applies
  at once and leaves it running; blank is none), else by its plugin's name and the rest of
  its id after the plugin's (`tapo_desk`: "TP-Link Tapo · Desk"). That name is
  `ConnectionOut.name` (§5.4) and `PluginInfo.names` for the plugins (§4.4: the automation
  editor's targets).
  `ConnectionAdminOut` adds `own_name` and `default_name`, the one it has without.
- A settings change from a form replaces the stored settings, except a secret the form
  leaves out: clients never get secrets back, so that one keeps its stored value. The
  change stops the connection, stores the settings and starts it again. A
  `save_settings` under way finishes first, though the stop ends the operation that asked
  for it.
- Removing a connection deletes its row, its store, its last states, its entities and its
  process data (§5.6).
- An owner's guest override for an entity is stored in its connection's row and applies at
  once, to the listed entity and to later runs.
- Discovery (the `shelter.plugins` entry points) logs and skips a plugin that fails to
  load, repeats an id or takes a hub namespace.

**Assembly.** `shelter.assembly.assemble` builds the parts that run the connections and
reach into them, and the `Hub` holds them: the `Supervisor`, the one `Operations`, the
`Proxies` they share with every connection's hub door, the `Routes` and `Channels` that
every connection's host adds to, and the plugins' UIs. Connections call operations and
operations call connections, so neither is built from the other: the `Roster` holds the
plugin of every connection the hub knows and the attempt of each one under supervision;
the supervisor writes it, and operations and routes read it as their `Connections` (§5.3).
The supervisor builds none of them. It reads the plugins' UIs when it starts, since a
broken one is in health. Its `supervising()` block is the hub's running life for connections: it restores the last
states, starts every enabled connection, stops the processes of connections that are gone
or off, and flushes the states every 30 s; when the block exits it stops every connection
(each `stop()` bounded to 10 s) and flushes once more. A connection's status changes once
an attempt has stopped, so `error` and `stopped` find its entities offline.

A stop, in order: the hub cancels the connection's jobs and loops; drops its watchers,
channels and routes, so nothing new calls into it; ends the calls under way into it (§5.3);
runs `stop()`; and leaves its entities offline.

### 5.2 Registry

Entities by id and by type, with their state and status. It also holds the watchers: the
functions that other parts registered to be called when a state changes, an event is
emitted, or an entity comes or goes. The hub's Sessions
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
(`EntityRemoved`), but `state` still answers for them and their saved states are kept:
`restored` for a connection disabled at hub start, `offline` once an attempt of it has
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

Operations need three things of the connections (`Connections`, which the roster of §5.1
is): the plugin of every connection the hub knows, running or not; those that run or are
starting, in order (§4.4); and the object of a running one. Entity objects come from the
registry.

**A call ends with its connection.** An operation, a proxied method and a route's handler
run in their caller's task: a client's socket, another connection, an HTTP request. A stop
of the connection they run in does not end that task, so `InFlight` holds each such call in
a task of its own, by connection, and the stop cancels them and waits for them (at most
10 s) before `stop()` runs. Those tasks belong to a task group that lives while the
supervisor runs; a call's error goes to its caller and does not end the group. A
`save_settings` under way is such a task too, of the supervisor's group, so it outlives
the attempt that began it. The caller gets `ConnectionUnavailable`; a caller that was
itself cancelled stays cancelled. A call that arrives while the connection is stopped is
refused the same way, until its next start. So nothing of a stopped attempt goes on
running against its detached entities: an automation run by hand ends when its connection
restarts, as a triggered run does. A hub operation (`connections.*`) is no call into a
connection and is not held.

A proxy class is built once per entity class: a subclass of it, after a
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
- An `event` goes to every client that may see its entity. The web shell has no use for
  one yet and drops it; the UI SDK offers no event hook (no plugin UI needed one).
- A guest sees a connection through an entity or a page for guests. Its `ui` lists only
  the pages for guests, and its `health` only the level: a problem names hosts and
  accounts.
- A connection on the wire is `{id, plugin, name, status, health, ui}`: `name` is the one
  a person reads it by (§5.1), and `ui` is the
  bundle's `{entry, css, pages}` from its manifest (§8), each page `{id, title, icon,
  guests}`. Its setup operations are not on the socket, which guests read too: the owner's
  view of a connection in `connections.list` lists them as `setup: [{op, description}]`.
- A client's outbox sends in order. A newer `state`, `connection` or `latest` channel
  message replaces the unsent one of its key and goes last, so an event never comes before
  the slice that brings its entity. A client with 1000 results, events and channel messages
  without `latest` unsent is closed (1013) and syncs again.
- Every message carries its `type`. `connection: null` means the connection is gone or
  has left this client's view. A `result`'s `error` is `{code, message, issues}`; `issues`
  are those of `InvalidArguments`, empty for every other error. `error_out` in
  `shelter.wire` is the one map from the hierarchy.
- A `connection` message follows each change of a connection's row, status, health or
  guest overrides (§5.1), with the slice rebuilt for the client's role.
- `locale` in `hello` is `[hub] locale`. The shell uses it unless the person chose a
  language on the device.
- A socket from another origin is closed with 4403, and one without a paired token with
  4401; unpairing a client closes its sockets the same way. A client that takes no message
  for 30 s is closed with 1013 and syncs again when it reconnects. So is one that sends
  nothing for 90 s: a client pings (below) at least that often, and the shell and the TV
  app do every 25 s, which leaves room for a hidden tab's slowed timers.
- A socket runs at most 32 calls at once; one more gets a `failed` result at once. The hub
  answers every call within its operation's `timeout` (§4.3), so a client needs no timer
  of its own for a call: its pings tell it when the socket is dead, and it then fails the
  calls it still waits for.
- **The `ping` channel.** The hub answers every message on it with an empty one. A socket
  can look open after a phone sleeps or changes network, and browsers cannot send ping
  frames: a client that gets no answer in time drops the socket.
- **The `pairing` channel.** An owner that opens it gets every pending request, `{pending:
  [{code, name, created_at, expires_at}]}`, and again after each create, approve or deny.
  Guests get nothing on it.
- **Admin work is operations too.** Managing connections, clients and pairing approvals
  are the hub's owner-only operations (§5.3); HTTP keeps only what is not JSON over a
  socket.

**HTTP**

| Route | Why HTTP |
|---|---|
| `POST /api/pair`, `/api/pair/check` | Before a client has a token |
| `/c/<connection>/<path>` | A connection's routes (§4.5) |
| `/`, `/assets/*`, `/sdk/*`, `/plugins/<plugin>/ui/*`, `/tv/`, icons and the manifest | Static files |

### 5.5 Auth, 5.6 Processes, 5.7 Storage

**Auth.** A new device shows a 6-digit code, good for 10 minutes, that an owner approves
with a role, `owner` or `guest`: in the shell, or with `shelter clients approve` on the
machine, which is how the first owner pairs. Tokens are long-lived and stored hashed. The
CLI talks to the hub over the admin socket, a 0600 Unix socket; nothing is trusted because
it comes from loopback. A browser's request and socket must come from the hub's own origin:
the scheme and `Host` it was asked with, or `[hub] public_url`. Behind a reverse proxy the
origin is what the proxy says it serves (`X-Forwarded-Proto`, `X-Forwarded-Host`), and the
client's address is the one it forwards for (the last of `X-Forwarded-For`); the hub
believes these headers only from a proxy on its own machine, and reads them itself, so the
server does not rewrite the peer from them first (`server_config`). A proxy on another
machine needs `public_url`. Pending pairings are announced to owners on the `pairing` channel
(§5.4). One hub runs on a data directory and a runtime directory: it holds an exclusive
lock on `hub.lock` in each for its whole life, taken before it opens the database. The
admin socket is created while the runtime lock is held, so a socket file found then is a
crashed hub's and is replaced.

**Processes.** `self.processes.ensure(name, argv, env=, fatal_exit_codes=,
restart_seconds=)` runs a transient systemd user unit,
`shelter-<connection>-<name>.service`, that outlives the hub. There is no child-process
runner.

- The unit's description names the hub (a hash of its data directory) and the hash of the
  spec. On the next `ensure`, an equal description adopts the unit, and another one of
  this hub restarts it. A unit of that name that this hub did not start is refused, so a
  test hub on the same machine never touches the real one's units.
- `ensure` and `state` return a `ProcessState`: `running`, `restarting`, `failed` or
  `stopped`, with the exit code and, when it is not running, why in plain words.
- After a start, the connection's processes that it neither ensured nor `keep`-ed are
  stopped. When the hub starts, units of connections that are gone or off are stopped;
  disabling or removing a connection stops its units. A settings change keeps them: the
  next start ensures the new spec.
- A fatal exit (a code the plugin names) is not restarted, and health shows the plugin's
  message as `error`. A unit that systemd restarts makes health `degraded` (§5.1).
- Secrets reach the process by environment, passed by name to `systemd-run`, never in
  argv.
- `shelter serve` uses the user manager. `SHELTER_PROCESSES=off` runs none, and a
  connection that needs one fails to start. Tests use a fake user manager at the command
  seam (`systemctl` and `systemd-run`).
- A command a plugin runs as a call (`pactl`, `bluetoothctl`), or reads while its
  connection runs (`pactl subscribe`), is I/O, not a process: the plugin's own child
  process, bounded by a timeout or by the connection's task.
- `processes.directory` is `processes/<connection>/` in the runtime directory, which a
  reboot empties: it holds files each start writes again (a config the process reads).
  `processes.data_directory` is `processes/<connection>/` under the data directory: state
  a process must keep, such as a Zigbee network's keys. The plugin creates either. A stop,
  a restart and a disable keep the data; removing the connection deletes it, as it deletes
  the store. A test hub has its own directories, so it never touches the real one's.

**Storage.**

| What | Where |
|---|---|
| Machine settings: host, port, public URL, locale, backup folder and count | `config.toml` |
| Connections (settings, secrets, enabled, guest overrides), clients, last states, store keys, store records | `shelter.db` (SQLite, WAL) |
| The admin socket (`admin.sock`, 0600) | The runtime directory: `$XDG_RUNTIME_DIR/shelter/`, else `run/` in the data directory; `SHELTER_RUNTIME_DIR` overrides |
| The hub locks (`hub.lock`) | The data directory and the runtime directory |
| Connections' process data | `processes/<connection>/` under the data directory |

The schema's migrations are Alembic's and run when the hub starts. No plugin has a table
(V9): migration 0007 drops the plugin tables that hubs before the store had, and fails
while one still holds a row, so the hub does not start on such a database. Migration 0008
adds `last_seen` to last states and 0010 drops it again: no code reads it, but hubs that
ran an earlier build applied 0008, so the history keeps it. Migration 0009 adds the
owner's name of a connection, none for the rows before it, which are named as they were
(§5.1).

The hub runs as the systemd user service `shelter.service` (`shelter service install`),
with `Restart=on-failure`; when the hub fails after it started, `shelter serve` exits with
code 1, so systemd restarts it. `shelter-backup.timer` runs a backup at 03:30. An archive
(`shelter-YYYYmmdd-HHMMSS.tar.gz`) holds a consistent snapshot of `shelter.db`,
`config.toml`, and each connection's process data under `processes/<connection>/`; only
the newest `[backup] keep` stay, and a restore extracts `processes/` into the data
directory. `shelter service tailscale` serves the hub on the tailnet's https URL and
prints it; the person sets `[hub] public_url`. `shelter service uninstall` stops this
hub's process units after the hub itself.

`config.toml` holds no secret, so the hub reads it whatever its mode. A section the hub
does not know is refused by name; that includes `[llm]`, `[agent]`, `[automation]`,
`[streams]`, `[screen]` and `[notify]`, which are connection settings now (V10).

## 6. The media interfaces (`shelter-media`)

```python
# Each type parameter has a default, the state model it is bound to:
# StreamSourceS = TypeVar("StreamSourceS", bound=State, default=State)  (typing_extensions)
class StreamSource(Entity[StreamSourceS]):         # media.stream_source
    async def stream(self, request: StreamRequest) -> Stream: ...  # abstract
    async def relay(self, path, query, headers) -> Relayed: ...    # optional; refuses
    async def streaming(self, status: StreamStatus) -> None: ...   # optional; default: nothing

class Library(StreamSource[LibraryS]):             # media.library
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
  camera's RTSP address). `Feed.sound(...)` is a
  PulseAudio source with no picture (a PipeWire sink's monitor). A `UrlStream`'s URLs are
  paths that its source's `relay` serves; the media plugin gives the player its own route
  for them. `StreamRequest.item` is `None` for the source's own stream (a camera's). A
  source that cannot be watched now raises from `stream`, and the viewer gets its error.
- A library that plays only on its own players (Spotify) refuses `stream`, and its
  `LibraryState.features.streams` is false.
- **Device facts** (V5). Those that are state stay top-level:
  `volume` and `muted` are `None` on a player, a TV or an output without them. The others
  go in a nested `features` model (§4.2), out of the summary: `PlayerFeatures` (`seek`,
  `skip` for next and previous, `stop`, `streams`: it plays a `Stream`, as a screen does,
  and `spectrum`), `LibraryFeatures` (`streams`) and `AudioOutputFeatures` (`bluetooth`:
  it takes `connect`). `AudioOutputState.connections` are the values `set_output` takes;
  `TvState.apps` and `inputs` those `open` takes. Play and pause are every player's.
- `PlayerState.stream_source` names the source a player shows; its `title` is then the
  source's name.
- **`Playable`** is an item id (`<library>:<native id>`) or the id of a `StreamSource`
  entity. So `play` shows a film or a webcam. `play`
  takes the `Caller` (§4.3): a player that shows another connection's source refuses a
  guest a source that guests do not see.
- **`streaming(status)`** tells a source who is watching it (`streaming`, `viewers`, `size`,
  `codec`, `audio`, `error`). The webcam writes them into its own state; a library leaves it out.
- `shelter_media.tv` has `Tv` (`power`, `open`, `remote`, `toast`) and
  `shelter_media.audio` has `AudioOutput` (`set_output`, `set_volume`, `connect`). They move to their own package when something outside media needs them.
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
- **Bluetooth devices.** PipeWire's `pipewire.bluetooth` entity lists the audio devices
  paired with the machine (`paired`: its Bluetooth outputs first, in the owner's order,
  each by its output's name with its output's entity id, then the others BlueZ has paired,
  by name, read at start and after each change) apart from what the last scan found
  (`devices`). `scan` looks; `add` pairs one and makes it an output, named as the caller
  says, else as the device names itself, else "Bluetooth audio" (the page sends a name in
  the person's language for a device that gives none); `forget` (`confirm`) unpairs one:
  its output goes with it, unless a cable or a screen still reaches it, which keeps that
  way in. `forget` refuses the only output (`InvalidArguments`) before BlueZ is asked,
  takes a device BlueZ no longer knows (one `bluetoothctl devices` does not list) as
  unpaired already, fails a remove BlueZ refuses (also while it hangs), and saves the settings before
  it changes the entities. A device that gives no name has `name` None (BlueZ's alias for
  it is its address), which the UI words "Unknown device".
- **The values.** `detail` returns a `MediaDetail`: the `item`, its overview, year, genres,
  rating (out of 10), age rating, `people` (`MediaPerson`: name, role, image), `sections`
  and `parents`, the places above the item, outermost first (an episode's library, series
  and season), so a page names the way to it and its Back has a parent after a reload.
  `home` returns the home's shelves. A `MediaSection` is an `id` stable within the library,
  a title, items and a `node` to browse for more; a detail's seasons, episodes and tracks
  are sections too.
- `browse` takes `sort` (`MediaSort`: `title` A to Z; `added`, `released`, `rating` newest
  or highest first), `reverse` (that order the other way) and `unwatched` (only what was
  not watched); `None` and `False` keep the library's own order. A library refuses any of
  them with `invalid_arguments` where it cannot sort or filter. `search` takes `kinds`
  (`SearchKinds`: up to 20 `MediaKind`s); `None` searches every kind the library has, and
  a kind it never has gives no items and no error.
- `MediaPage.total` is the number of items in the whole list, or `None` when the library
  does not know. `MediaItem.backdrop` is wide artwork for the image route; `MediaItem.saved`
  is whether the item is in the person's library (`None`: the library has none, or did not
  look). `PlayerState.shuffle` and `repeat` (`Repeat`: `off`, `context`, `track`) are
  `None` on a player without them; the optional `shuffle` and `repeat` operations refuse
  there.
- A player with `features.spectrum` shows its sound: its id is a topic on its connection's
  `spectrum` channel (§4.5), whose frames are `{bands}`.
- The screen calls `progress` on each position report from the player, and with `stopped`
  when playback ends. The library decides how often to pass it on.

## 7. Core Plugins: Agent, Media, Automations, Notify

Four plugins that most homes run and the shell knows by name. Each is an ordinary plugin built on the public SDK.

### 7.1 Agent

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
connection's (V10), and it is on while its connection is enabled (V14). A tool takes what
it acts on as `target`; the tools are those of the entities the asking client sees
(`EntityInfo.visible_to`, §4.4).

- **What `state` returns.** Each value as a client gets it, up to 6000 characters of JSON
  (a week's forecast with its next 24 hours fits whole). A longer one loses whole items from
  the end of its longest list until it fits, with a note naming the list and how many of its
  items stay, so it is still valid JSON and its shorter lists (a forecast's days) stay whole.
- **Cards in the answer.** `show` puts entities' cards in the reply (`show` events, the run's
  `shown`); an entity read with `state` comes with its card as well, and each entity shows
  once a run.

### 7.2 Media

- **The screen.** A `Player` per `Tv` entity and per web client, over the channel
  `media.screen` to the TV app and the shell. Play resolves a `Playable` to a `Stream`
  through `hub.get(StreamSource, …).stream(request)`, and reports progress to the library. A
  screen (`media.screen`, `media.<local id>`) sets `features` `streams`, `seek` and `stop`,
  and the TV's `volume` and `muted`. A TV's screen is `media.<local id>` when the TV's
  connection id is its own plugin's, else `media.<connection>_<local id>`, also when that
  id is another plugin's. The plugin is the package of the TV's first type id: a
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
  stops (`streaming: false` with the error that live pictures are off). The engine's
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
  and `live/…`, for guests too. A live picture has three transports, which the browser
  tries in order (WebRTC, then MSE, then MJPEG), and a snapshot; the TV app uses MSE.
  Each route checks that the caller may see the source, then calls `image` or `relay` on
  it, or the engine. A source may have to start a transcode, so the plugin gives the whole
  `stream` or `relay` call 30 s, through `hub.get(…, timeout=)`, however many
  requests the source makes; the route's own bound is a little longer, so the client hears
  that the relay lapsed. `image` and `progress` keep the proxy's 10 s. Images are image
  types only, at widths rounded up to a few sizes, in a 64 MB in-memory LRU. A relayed
  stream passes `Range`, `If-Range` and `Accept` on, and gives back the source's status and
  only its `Content-Type`, `-Length`, `-Range`, `Accept-Ranges` and `Cache-Control`; a type
  that is not media, a playlist, WebVTT or plain bytes (a page, an SVG, a script) is
  refused, since it would be served from the hub's origin; and the body gives up when the
  source sends nothing for 30 s. A guest sees a source that the hub says guests see
  (`hub.sees`, §4.4), and gets `NotFound` for any other, also while its connection is
  down; this holds for every route and for `media.webrtc`. A viewer or a relay under way
  ends with 503 when the media connection stops (§5.3).
- **Live transports over GET** (§4.5). WebRTC's offer has a body, so it is the media
  connection's query `media.webrtc(source, offer)`, for guests, no agent tool and no step;
  it answers `{sdp}`. MSE is `live/<source>/mse?codecs=<the player's codecs>`: the route
  hands go2rtc the codecs, waits for its first message within the route's bound, and
  answers with the fragmented MP4 as the body, go2rtc's chosen MIME type as its
  `content-type`. What a GET costs: a body that breaks off mid-stream
  has no close reason, so the reason is the source's `error` (`streaming`), which the
  picture shows; and on a plain-http LAN (HTTP/1.1) each MSE or MJPEG body holds one of a
  browser's six connections per host while it is read, so a picture runs only while it is
  on screen and stopping it aborts the request.

### 7.3 Automations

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
  `operations` (the actions a step may use, each with its targets now, its connection
  targets' names (`names`, from `PluginInfo.names`, §5.1: the UI names an entity itself)
  and `catalog.form`) and `events` (each entity type's events, for the editor). The rest act
  on one automation, so they are the `automation` entity's: `run` (`guests`, so guests run
  scenes, the entities they see), `enable`, `delete` (`confirm`), `runs` and
  `definition`. A step may run a scene; an automation that runs itself fails that step,
  since it is running.
- A trigger that comes while its automation runs is skipped. Automations that trigger each
  other in a loop are cut off: one fires at most 100 times in 10 s, far above what a
  remote held down sends, and further triggers in that time are skipped and logged.

### 7.4 Notify

The connection is its own Web Push sender: a VAPID key generated once into its store,
RFC 8291 encryption, and each send posted with a 15 s bound and a TTL of a day.
`notify.push {message, title}` (an agent tool and an automation step) goes to every
subscription; when none got it, it fails with the push service's reason, or `not_found`
when there is no subscription. A subscription the push service no longer knows (404, 410)
is forgotten. Subscribe, unsubscribe, the public key and the test are operations on the
connection, not HTTP routes, and act on the calling client's own subscriptions.
Subscriptions are a collection, each a client's: those of a client that is no longer
paired (`hub.clients`) are forgotten when the connection starts and when the client is
unpaired, so a revoked phone gets nothing. The setting `subject` is the VAPID contact.

## 8. UI

`docs/ui.md` is the contract for the look, the components and the shell. The parts the hub
and the SDK meet it in:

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
  no entities, so home and the catalog offer every entity.
- **Shared modules.** The shell serves `@shelter/sdk` and `@shelter/media`, the npm packages
  `packages/ui/` and `packages/media/ui/` (an interface package's UI is in its `ui/`,
  `packages/<i>/ui/`). The SDK holds the design system, the layout primitives, charts, forms
  and the generic hooks (`useEntity`, `useEntities`, `call`, `useQuery`, `useTopic`, `routeUrl`,
  `usePageRoute`). A component of one domain goes in that domain's module.
- **Typed calls.** `shelter typegen` writes each package's state types and its operations
  map (an operation id with its arguments and its result), so after
  `const tapo = operations<TapoOperations>()`, `tapo.call(light.id, "tapo.light.set", {on:
  true})` is checked. `call` with a plain string is for an id known only at run time.
  Typegen finds a plugin's UI as the hub does (§4.8) and an interface package's UI in
  `packages/<i>/ui/`, with the entity types the modules of `shelter_<i>` define; it
  imports that package by name, so the hub still depends on no interface. The map
  `<Package>Operations` holds every operation of the package's types (and its
  connection's), each `{args: <Op id>Args, result}`, the result as serialized. An operation
  with no arguments has `<Op id>Args = Record<string, never>`, which takes `{}` and no key, as
  the hub refuses any. The SDK's `wire.gen.ts` holds the wire's messages, the pairing
  bodies, the query data a page draws (`SeriesData`, `TableData` and their parts) and
  `HubOperations`, which the shell calls. `make check` fails on a generated file that is out
  of date.
  The named types include the plugin's `models` (§4.1). A plugin with a UI gets them in its
  `ui/src/types.gen.ts`. `shelter typegen` also gives every installed plugin's types, and
  the shell decides which plugins it calls itself (`SHELL_PLUGINS` in
  `apps/web/scripts/typegen.ts`, now notify and agent): each gets its named types and its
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
- The TV app is the client of the `media.screen` channel.
- **What a new plugin costs the shell** (V19). Nothing, when its UI is in `plugins/<p>/ui/`
  and draws with the SDK and the interface UIs: the hub finds the bundle by that folder
  (§4.8, never in site-packages), and the shell's sheet is built from every `plugins/*/ui/src`
  and `packages/*/ui/src`, so the bundle carries no Tailwind of its own. A UI outside this
  repository would load, but styled only by its own CSS files. Two additions are shell
  changes, and `scripts/contracts.test.ts` fails until they are made: a page icon the shell
  does not map (`PageIcon.tsx`), and an interface package's UI, which is a shared module
  (`SHARED_MODULES`), is put on `window.__shelter` (`expose.ts`) and is an always-ready UI
  of the loader (`INTERFACE_UIS`).

## 9. Testing

Hub tests define tiny plugins inline; each plugin tests itself against doubles at its I/O edge in a real hub. Doubles for go2rtc, the model, and the user manager live in tests.

A plugin's tests may depend on the hub and on the media plugin (so stream sources like cameras can be tested through the media connection's routes using `plugins/media/tests/live_doubles.py`). Such a plugin lists `shelter-media-plugin` in its dev dependency group. Any other cross-plugin import is rejected by `scripts/check_layers.py`.
