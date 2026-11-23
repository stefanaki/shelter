# Shelter v2 — Hub architecture

Status: agreed with the owner on 2026-11-19. `docs/ui.md` is the same contract for the UI.
v2 is a rewrite. v1 (the checkout at `~/dev/shelter`, its `ARCHITECTURE.md`) is the working
prototype it learns from. This document is the contract v2 is built against; when code and
document disagree, fix one of them on purpose. The build order is in `docs/plan.md`.

---

## 1. Why v2

v1 works, but it is hard to follow and larger than it needs to be:

- **Six registries with parallel lifecycles** (entities, types, actions, pages + data sources,
  UIs, streams), each with its own bind/unbind/forget, glued together through `Connections`
  → `Hub` → `PluginHost`, with lambdas to break the cycles.
- **Several ways into a plugin** (actions, data sources, media hooks, stream routes), each with
  its own copy of the role check, validation, timeout and error wrapping (a fourth copy in the
  automations step checker).
- **One event bus for everything**: state, lifecycle, admin notices, and request/response
  between the screen and the TV app. Every socket subscribes to `*`; a full queue drops the
  oldest event, so a slow client can miss a state change and show a wrong value until the next
  one. Any entity change resends the whole snapshot to every client.
- **A god context**: `PluginContext` takes 15 dependencies, because the built-in features were
  pushed through it, and injected into plugins with class factories and `ClassVar`s.
- **Untyped state** (dicts, checked only in contract tests), contract actions matched by
  parameter name at runtime, entity types named by strings.
- **Fakes everywhere**: 1.6k lines of plugin fakes subclassing real plugins, plus fake-mode
  branches through the hub.
- **The SDK is a re-export of core**, and plugins import core modules directly, so plugins
  can't be separate projects.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | Rewrite allowed. Python, pydantic, FastAPI stay. |
| D2 | Plugins run **in-process** and are fully trusted (Python and UI). A plugin may talk to anything: a LAN device, a cloud API, an account. No "could run remotely" ceremony. |
| D3 | A plugin can have **many connections** (two Tapo accounts, two Spotify accounts). |
| D4 | **Plugins ship their UI** as microfrontends over the shared SDK, loaded at runtime (as v1). The module's default export is a `PluginUi` object (`docs/ui.md` §7). |
| D5 | **uv workspace**: plugins are separate projects that depend on `shelter-core` only. No plugin imports another plugin or the hub. |
| D6 | **One package for plugins**, `shelter-core`: the SDK and the contract types together. |
| D7 | **No fakes, no fake mode, no demo mode.** Tests mock at the I/O edge inside each plugin's project. No contract test suite: typed state and pyright cover it. |
| D8 | **Storage by who writes it**: `config.toml` is written only by the person (machine settings and the LLM key; mode 0600; not in git). The DB holds everything the hub or the UI writes: connections with their secrets, generated secrets (VAPID, go2rtc credentials), everything else. **No `secrets.toml`.** |
| D9 | **Operation ids are per plugin**, not per connection: `tapo.set_light` serves every Tapo connection; the target entity picks the connection. |
| D10 | **Guest visibility is explicit per entity** (owner-only or owner + guest). The plugin sets the default; an owner can override it. Replaces v1's derived rule. |
| D11 | **No plugin events** (`emit` is gone). Automations trigger on state. Events come back only when a plugin has something with no state (a doorbell). |
| D12 | **JSON goes over the WebSocket only.** HTTP is for bytes (images, video), pairing, the OAuth callback and static files. |
| D13 | **One model for plugins and built-in features.** Screen, streams, automations and push are plugins that ship with the hub (`single=True`), using the SDK's advanced tier. The agent, pairing and the API are the kernel. |
| D14 | **Scenes are automations without a trigger.** One model, one table, one entity type, one editor. |
| D15 | **Step arguments can reference the trigger** (`{new.summary}`), so notify-style automations can say what happened. `notify.py` (alert toasts) is deleted; it becomes an automation. |
| D16 | **Processes run as systemd user units only.** No child-process runner: tests use a fake user manager at the command seam. |
| D17 | **v2 starts with an empty DB.** No import from v1: connections, automations and pairings are set up again. |
| D18 | **An automation can have several triggers**; any one of them fires it. |
| D19 | **The agent gets every tool its role may call from the start**: the catalog is small enough to send whole, the model sees every action it can take, and a tool list that changes only with the topology keeps the prompt prefix cacheable (§5.8). |
| D20 | **The agent reads state as a client does**, with its `state` tool; the home snapshot is a summary: each value's top-level scalar fields, the same fields a trigger compares. Nested data is detail, for `state` and dotted paths. The snapshot is the last message, rebuilt each round and never saved, so the prompt before it is a stable, cacheable prefix (§5.8). |

## 3. The shape

```
 clients: web shell (phone) · TV app (webOS launcher) · CLI (admin socket)
            │  one WebSocket per client (JSON)  ·  HTTP for bytes, pairing, OAuth, static
 ┌──────────▼──────────────────────── kernel (hub/) ─────────────────────────────┐
 │  Clients    sessions, per-socket outbox, channels, visibility per role        │
 │  Auth       pairing, tokens, roles                                            │
 │  Operations one registry, validate(), run()  ◄── agent, automations, UI       │
 │  State      typed values, on_change listeners, persisted every 30 s           │
 │  Connections  DB rows → supervisor → one Scope per running connection         │
 │  Processes  systemd user units, adopted by spec hash                          │
 │  Streams    registry of published sources + video state + access checks       │
 │  HTTP       mounts plugin routes, media images, video, OAuth callback         │
 │  Agent      LLM loop, tools from the operation catalog, memory                │
 └──────────┬────────────────────────────────────────────────────────────────────┘
            │ Connection objects, each living in a Scope
 ┌──────────▼────────────────────────────────────────────────────────────────────┐
 │ shipped with the hub (single):  screen · streams (go2rtc) · automations · push │
 │ installed (uv projects):        tapo · lgtv · pipewire · k8s · jellyfin ·      │
 │                                 spotify · weather · webcam · …                 │
 └───────────────────────────────────────────────────────────────────────────────┘
                 all of them import only shelter-core
```

### Repo layout

```
core/                shelter-core: Connection, Plugin, decorators, Settings, EntityType,
                     contract types and interfaces (media, tv, audio, video, automation),
                     errors. Depends on pydantic and httpx only.
hub/                 shelter: the kernel, the API, the DB and migrations, and the plugins
                     shipped with the hub (screen, streams, automations, push)
plugins/<p>/         shelter-<p>: depends on shelter-core + its own libraries
                     (python-kasa, aiowebostv…); ui/ next to its Python; tests/ with its
                     I/O-edge doubles
web/  web/sdk/       the shell and @shelter/sdk, on the v2 wire protocol (docs/ui.md)
webos/               the TV: app/, the TV app (the hub's screen, its own npm workspace,
                     built for Chromium 87, nothing shared with web/ at run time);
                     launcher/, the thin webOS app that opens the first hub that answers
                     at `/tv/`
```

Plugins are found through the `shelter.plugins` entry-point group, as in v1. Device and
service libraries leave the hub's `pyproject.toml`.

Each project uses a src layout. The import names are `shelter_core`, `shelter` (the hub) and
`shelter_<p>`. The root `pyproject.toml` holds the workspace and the one ruff, pyright and
pytest configuration; `make check` runs them all.

## 4. The plugin contract (`shelter-core`)

### 4.1 Plugin and Connection

**Plugin** is the static description, installed once. **Connection** is one running use of
it. In v1 one class played both roles.

```python
class TapoSettings(Settings):              # a form in the UI; stored in the DB, secrets included
    username: Secret[str]
    password: Secret[str]
    hosts: list[IPv4Address] = []          # probed when broadcast misses a device
    poll_seconds: int = Field(15, ge=5, le=300)
    rediscover_seconds: int = Field(300, ge=30)  # looks for missing lights and new ones

class Tapo(Connection[TapoSettings]):
    async def start(self) -> None:         # connect, add entities. Raise → error, retry with backoff
        ...
    async def stop(self) -> None:          # optional. Background work is cancelled by the hub
        ...

PLUGIN = Plugin("tapo", "TP-Link Tapo", Tapo, types=[Light], guidance="…")
```

- `Secret[T]` marks a secret field. Secrets are top-level fields only; a nested one is refused
  when the class is defined. Clients get the other values and the names of the secrets that
  are set, never a secret's value.
- Everything a connection may use is ready in `__init__`, so plugins initialise their state
  there (no `self.ctx = ctx`, no `getattr(self, "_x", default)` in `stop`).
- `Plugin(...)` options: `types`, `guidance` (added to the agent's prompt while running),
  `start_timeout`, `single` (§4.7), `suggest` (the suggestion sources that its settings'
  `Suggest` markers name; see Forms).
  There is no settings migration: stored settings that no longer validate put the
  connection in `error` until the owner edits them.

**Forms.** The hub compiles a settings model, or an operation's arguments, into a form spec;
the SDK draws the spec. A widget follows from the type; a plugin names none.

```python
class SpotifySettings(Settings):
    client_id: str = Field(title="Client ID", examples=["4f1c…"])
    refresh_token: Annotated[Secret[str] | None, Managed()] = None
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(30, ge=10, le=600)
```

- Markers (`shelter_core.forms`), all optional; each adds one `x-shelter-*` key to its
  field's JSON Schema. `Group(title, collapsed=False)` puts a field in a section;
  `ADVANCED = Group("Advanced", collapsed=True)` is the shared one. `Multiline(code=False)`,
  `Unit(symbol)`, `Labels({value: label})` for a choice, `Suggest(source)` for values the
  plugin suggests. `Managed()` marks a top-level secret that the plugin's own flow sets (an
  OAuth refresh token, a TV's pairing key). `Settings` refuses `Managed` below the top level,
  on a field that is not a `Secret`, and on a field without a default: nobody types it.
- Suggestions on demand: `Suggest(source)` on a text field, at any depth (a list item's
  field too), names a source in `Plugin(suggest={source: fn})`; `Plugin` refuses a marker
  without its source and a source that no marker names. It reads the markers from the
  settings' JSON Schema, as the form does, so a type alias, a TypedDict and a recursive
  model count the same; settings without a schema skip the check, since their form is JSON.
  A source is `async fn(SuggestRequest) -> Sequence[Suggestion]` (`shelter_core.forms`).
  `SuggestRequest` is `path` (the field's place: names and list indexes) and `draft` (the
  settings the form holds now, not validated, with a stored connection's secrets filled in).
  `Suggestion` is `value`, `label` (else the value shows) and `detail` (a muted second
  line). `connections.suggest` (§5.4) runs the source when the field's list opens, within 3
  s; a failure, a timeout or a suggestion that does not read gives no suggestions and a log
  line. The webcam suggests its cameras; PipeWire its wired sinks and the Bluetooth audio
  devices the machine knows.
- `FormJsonSchema` (`shelter.forms`), a pydantic `GenerateJsonSchema`, writes the schema. A
  `default_factory` that takes no data runs, so the form shows the real default. Only a
  `title` the plugin wrote reaches the form; pydantic's titles from names do not.
- `form_of(model) -> FormSpec` writes a model's schema with `FormJsonSchema` and compiles
  it.
- `compile_form(schema) -> FormSpec` turns the schema into a closed tree of nodes. `FormSpec`
  is `root` (an object node) and `defs` (the nodes of recursive models, by name). Every node
  has `label`, `help` and `nullable`. The kinds: `text` (a `format`, lengths, `pattern`,
  `suggest`), `number` (`integer`, bounds, `multiple_of`, `unit`), `boolean`, `choice`
  (`options`: a value and a label), `secret` (`multiline`, `managed`), `object` (`fields`:
  slots), `list` (`item`, `min_items`, `max_items`, `unique`), `tuple` (`items`), `map` (a
  text `key`, a `value`), `union` (`tag`, the discriminator or none; `variants`: a tag value,
  a label and a node), `ref` (`name`, into `defs`), `const` (`value`: not shown, sent when
  its slot has a value, stored or required) and `json` (`schema`, `reason`: the fallback). A
  slot is `name` (the wire key), `node`, `required`, `default` (none, or a value that may be
  null), `group` and `placeholder` (the first of `examples`; a list of plain values gives its
  items, joined by commas).
- Rules: `X | None` is X, nullable. A `Literal` or an enum of one value is a const; of
  several, a choice; a union of choices is one choice. A union with a discriminator has a
  tag; models without one, or plain values, give a union without a tag. A model that holds
  itself compiles once, into `defs`. A `Secret` is a secret, `dict[str, X]` a map,
  `tuple[...]` a tuple, and a list or a set a list.
- Labels: a field's own `title`, else its name in sentence case with acronyms in upper case
  (`ca_cert` gives "CA cert"; the acronyms are api, ca, dns, fps, http, https, id, ip, mac,
  tls, tv, uri and url). A model's `title` labels the model itself (a union variant, a list
  item, a def), never a field. Help: the field's `description`, else its model's docstring
  (for a list, its item model's); the settings class's docstring is the form's help.
- Fallbacks: a shape the compiler does not know is a `json` node for that part only, with
  its subschema and the definitions it refers to (`reason` is `unknown`, or `any` for a
  value of any JSON). If the compiler fails, the root is one `json` node (`failed`) and the
  hub logs why: the form always opens.
- An enum that the hub fills from the catalog (a step's entities and their options) carries
  `x-shelter-choice` (`CHOICE_KEY`): it is a choice at any length, also of one value or
  none, never a const or JSON.
- The agent keeps plain JSON Schema.
- `make typegen` writes the SDK's corpus of forms, `web/sdk/src/forms/corpus.gen.json`
  (`shelter.forms.corpus`): for each shipped plugin's settings and each edge-case model
  (`shelter.forms.cases`, which hold every kind), its spec and valid stored values, secrets
  included. Building it fails when a value does not validate; `make check` fails when the
  file is out of date.

**What a connection has** (the basic tier, enough for every v1 plugin):

| Member | What |
|---|---|
| `self.id` | its connection id |
| `self.settings` | its validated settings model |
| `self.locale` | the hub's language (`[hub] locale`), for text the connection writes into a value |
| `self.log` | logger named after the plugin and connection |
| `self.http` | the shared `httpx.AsyncClient`; a connection that needs its own TLS trust (a cluster CA) builds its own client and closes it in `stop` |
| `self.store` | key-value storage scoped to the connection (persisted) |
| `await self.save_settings(**changes)` | e.g. a refreshed OAuth token; validated, stored, and in `self.settings` at once and on later starts |
| `self.entities` | `add(local_id, Type, name, capabilities=, options=, ranges=, guests=)`, `[local_id]`, `remove(local_id)` |
| `self.every(seconds, job, now=)` | polling, first at once or (`now=False`) after one interval; failures make health `degraded` and the job keeps running |
| `self.spawn(coro)` | a long-lived loop (push subscription); if it raises, the connection crashed |
| `self.processes.ensure(name, argv, env=, fatal_exit_codes=, restart_seconds=)`, `keep`, `stop`, `state`, `directory` | a program that outlives the hub (§5.6) |
| `self.streams.publish(local_id, name, Source, guests=)`, `report` | live video (§5.7) |
| `async def health()` (override) | optional extra health check: a problem to show, or `None` |
| `def pages()` (override) | its pages (§4.5), read at start and when its entities change |

The kernel builds a connection as `Connection(scope, settings)`. `scope` implements the
`Scope` protocol in `shelter-core` (connection id, locale, log, http, store, entities, `every`,
`spawn`, `save_settings`, `processes`, `streams`, and the advanced tier's `hub`, `clients`
and `routes`); the members above delegate to it. A plugin id must not be the namespace of a
contract it implements.

### 4.2 Entity types are state models

```python
class Light(EntityType, capabilities={"brightness", "color", "color_temp", "effects"}):
    on: bool
    brightness: Percent | None = None
    color: Color | None = None
    effect: str | None = None

    def capture(self, entity: Ref["Light"]) -> Step | None: ...   # "add as it is now" in the editor
```

- The model is the type. Its id is `<plugin>.<snake_name>` (`tapo.light`) for a plugin's own
  types and bare for contract types (`media_player`). It is exported to TypeScript for UIs.
- A value's top-level scalar fields are its summary: the agent's snapshot shows them (§5.8)
  and a trigger compares them. A value that needs a summary gets flat fields (`k8s.alerts`
  `firing`, a media player's `title`). A time is a `Timestamp`: a float of epoch seconds,
  a named type in TypeScript, shown to the agent as local time.
- An entity is `Entity(id, connection, plugin, type, name, capabilities, options, guests,
  ranges)`; ids stay `<connection>.<local_id>`. `options` are allowed values per key and
  `ranges` integer bounds per key (`{"color_temp": (2500, 6500)}`), both as the device
  reports them; on the wire a range is `{min, max}`. An option key that no `Option` names
  is a display-only choice: `options.colors` are swatches, and any colour is still allowed.
  A card draws from the entity alone, with no device constants: a Tapo light's sliders
  take their bounds from `ranges`, its swatches from `options.colors` (its colour presets).
- `entity.set(Light(...))` replaces the value (validated; an equal value does nothing),
  `entity.update(brightness=40)` merges, `entity.offline()` marks it unreachable.
- Status is one of **`live`**, **`offline`** or **`restored`** (last known value from the DB,
  not yet confirmed). This replaces v1's `available` + `stale`.

### 4.3 Operations

Two decorators, one registry:

```python
@action("Change a light. Only the given fields change…", guests=True)
async def set_light(self, light: Ref[Light], on: bool | None = None,
                    color_temp: Annotated[int, Range("color_temp")] | None = None,
                    effect: Annotated[str, Option("effects")] | None = None) -> None: ...

@query("CPU use by namespace over time, in cores")
async def cpu(self, hours: int = 6) -> SeriesData: ...
```

- **`@action`** changes something. It is an agent tool by default (`agent=False` to hide it).
  **`@query`** reads something and returns a model (`SeriesData`, `TableData`, `MediaPage`…) or
  bytes. It is not an agent tool unless `agent=True`.
- Metadata: `description` (written for the model), `guests` (callable by guests), `confirm`
  (refused without a person's approval), `timeout` (default 10 s), `agent`, `ui`.
- `OperationSpec.json_schema(entities, connections=, generator=)` writes that schema with
  the enums and bounds below; `generator` (a pydantic `GenerateJsonSchema`, its default
  unless given) writes the args model's part, so a form gets `FormJsonSchema`'s.
- The target entity type comes from the `Ref[...]` annotation, not a string. `Option("key")`
  makes allowed values come from the entity's `options[key]` (a JSON Schema enum).
  `Annotated[int, Range("key")]` bounds the value by the entity's `ranges[key]` (JSON Schema
  `minimum` and `maximum`, joined over the entities); an entity without that range bounds
  nothing.
- **Ids are per plugin** (D9): `tapo.set_light`, whichever connection owns the light. An
  operation without an entity target takes its connection as an implicit argument
  `connection`, required only while the plugin has more than one running connection; such an
  operation may not have a parameter of that name. Kernel operations (§5.4) take none.
- The first `Ref` parameter is the target: it routes the call and takes `Option` and `Range`.
  A later `Ref[T]` names another entity the call uses, of any connection (`screen.watch(player,
  video: Ref[Video])`). The kernel resolves it as it resolves the target and checks its type;
  its schema has no enum.
- A guest may call an operation only if it is `guests=True` **and** every entity it names
  (the target and each later `Ref`) is visible to guests.

### 4.4 Contracts

Contracts are interfaces in `shelter-core` that plugins subclass, so pyright checks the
signatures. They replace v1's signature-only stubs, `@implements` and the `MediaSource` /
`OAuth` mixin special cases.

```python
class Player(Contract, namespace="media", entity_type=MediaPlayer):    # media.*
    @action("Play a media item on a player…", guests=True, timeout=90)
    async def play(self, player: Ref[MediaPlayer], item: ItemId, resume: bool = True) -> None: ...
    @action("Pause, resume, stop or skip…", guests=True)
    async def control(self, player: Ref[MediaPlayer], command: Command) -> None: ...
    ...

class Source(Contract, namespace="media", entity_type=MediaSource):
    @query("List what's in a media library…", guests=True, agent=True)
    async def browse(self, source: Ref[MediaSource], node: ItemId | None = None,
                     cursor: Cursor | None = None, sort: MediaSort | None = None,
                     unwatched: bool = False, reverse: bool = False) -> MediaPage: ...
    @query("Search a media library…", guests=True, agent=True)
    async def search(self, source: Ref[MediaSource], query: SearchText,
                     cursor: Cursor | None = None,
                     kinds: SearchKinds | None = None) -> MediaPage: ...
    @default                                       # may be left out: the body refuses
    @query("Details of a media item…", guests=True, agent=True)
    async def detail(self, source: Ref[MediaSource], item: ItemId) -> MediaDetail: ...
    @default
    @query("The shelves of a media library's home…", guests=True)
    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]: ...
    # hub-only methods: called in-process by the hub, never operations
    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream: ...
    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image: ...
    async def progress(self, source: Ref[MediaSource], item: ItemId, position: float,
                       state: PlayState, session: str | None) -> None: ...
    async def relay(self, source: Ref[MediaSource], path: str, query: str,
                    headers: dict[str, str]) -> Relayed: ...

class Spotify(Connection[SpotifySettings], media.Player, media.Source, OAuth): ...
```

- A contract is defined as `class Player(Contract, namespace="media", entity_type=MediaPlayer)`.
  Its operations are `media.<method>`, with the contract's metadata and signature. The entity
  type must be a contract type, and each operation's `Ref` must target it; both are checked
  when the contract is defined. The type is a class keyword, not `Contract[T]`: pyright
  refuses a class with two specializations of one generic base, and Spotify implements both
  `Player` and `Source`.
- A contract's entity parameter is named after its type: `tv`, `player`, `source`, `output`.
- Hub-only methods have defaults: `stream`, `image` and `relay` refuse, `progress` does
  nothing.
- A contract operation marked `@default` (from `shelter_core.contract`) may be left out;
  its body runs instead. A contract refuses the mark on a hub-only method. `media.detail` and `media.home` refuse with `invalid_arguments`.
- `media.detail` returns a `MediaDetail`: the `item`, its overview, year, genres, rating
  (out of 10), age rating, `people` (`MediaPerson`: name, role, image), `sections` and
  `parents`: the places above the item, outermost first (a film's library; an episode's
  library, series and season; an album's artist), so a page names the way to it and its
  Back has a parent after a reload. Jellyfin reads them from the item's ancestors, a
  library as its top level lists it; Spotify names an album's first artist, and a
  track's first artist and its album. `media.home` returns the home's
  shelves. A `MediaSection` is an `id` stable within the source, a title, items and a
  `node` to browse for more; a detail's seasons, episodes and tracks are sections too.
- `media.browse` takes `sort` (`MediaSort`: `title` A to Z; `added`, `released`, `rating`
  newest or highest first), `reverse` (the sort's own order the other way: Z to A, oldest
  first; with no sort, the source's own order the other way) and `unwatched` (only what was
  not watched); None and False keep the source's own order. A source refuses any of them
  with `invalid_arguments` where it cannot sort or filter: Jellyfin at its top level and on
  its shelves, Spotify everywhere.
- `media.search` takes `kinds` (`SearchKinds`: up to 20 `MediaKind`s): None searches every
  kind the source has. A kind the source
  never has gives no items and no error; with none of its kinds left, a source asks nothing
  and answers an empty page.
- `MediaPage.total` is the number of items in the whole list, or None when the source does
  not know: Jellyfin gives it for a library, a folder and a search; Spotify for a folder
  (playlists, albums, liked songs) and a search of one kind, and None for Recently played
  and a search of several kinds, where each kind has its own total. Other lists (Jellyfin's
  top level and shelves, Spotify's playlists, albums and artists) give None. Spotify counts a
  playlist it cannot show (a removed one), so its total may run above what it lists.
- `MediaItem.backdrop` is wide artwork for the image route; `MediaItem.saved` is whether
  the item is in the person's library (None: the source has none, or did not look; Spotify
  looks in a detail and in its own Liked songs and Saved albums). `MediaPlayer.shuffle`
  and `MediaPlayer.repeat` (`Repeat`: `off`, `context`, `track`) are None on a player
  without them, or with nothing loaded. `media.shuffle(player, on)` and
  `media.repeat(player, mode)` set them; both are `@default` and refuse with
  `invalid_arguments` on a player that leaves them out (the screen).
- A `media_player` with the `spectrum` capability shows its sound: its id is a topic on the
  `<connection>.spectrum` channel (§5.4), whose frames are `{bands}`, 64 levels 0–255,
  log-spaced from 40 Hz to 16 kHz, about 30 a second. Spotify's Soloist players have it:
  while one is watched, the connection runs `pw-record` on the monitor of the sink the
  player plays to (`pipewire_device`, else the default output) and computes the bands with
  numpy. The monitor carries everything on that sink, not the player's sound alone, and
  `audio.set_output` moving the player elsewhere leaves the bars reading the configured sink.
- The screen calls `progress()` on each position report from the player, and with `stopped`
  when playback ends. The source decides how often to pass it on.
- A `Stream` is a `url` (an item from its source) or `live`: a `video` entity (`video`, its
  name in `title`) played through the hub's `mse` socket, whose path is the `url`. A live
  stream has no duration, no seek and no progress to a source. While a player shows one,
  its `MediaPlayer.video` names the entity and `title` is its name; `item` is None.
- A `Stream`'s URLs are hub paths: a player never holds a source's address or credentials.
  A source gives an item's URLs (the file, playlists, subtitles) under
  `/api/media/<source>/stream/`, and `relay` fetches them for the hub with its own session.
  `Relayed` is the upstream status, the headers to pass back, the body as an async iterator,
  and `close`. Jellyfin relays only `videos/…` paths with no `%`, `\`, empty or dot
  segment (Jellyfin would decode them again), sends its session in a header, and takes its
  key out of the playlists it passes on.
- A plugin implements an operation by overriding it **without** a decorator. A
  re-decorated override, or one left unimplemented without a `@default`, is refused when the
  `Plugin` is defined.

| Contract type | Interface | Operations | Implemented by |
|---|---|---|---|
| `tv` | `tv.Tv` | `tv.power`, `tv.open`, `tv.remote`, `tv.toast` | lgtv |
| `media_source` | `media.Source` | `media.browse`, `media.search`, `media.detail`, `media.home` (+ hub-only `stream`, `image`, `progress`) | jellyfin, spotify |
| `media_player` | `media.Player` | `media.play`, `media.control`, `media.seek`, `media.volume`, `media.select_track`, `media.shuffle`, `media.repeat` | screen, spotify |
| `audio_output` | `audio.Output` | `audio.set_output`, `audio.set_volume`, `audio.connect` | pipewire |
| `video` | — (§5.7) | — | any plugin through `self.streams` |
| `automation` | — (`shelter_core.automation`) | `automation.run`, `automation.save`, … | automations (§6.1) |

A contract type is added only when a second plugin, or the hub, has to reach the first one's
entities. Otherwise a type belongs to its plugin.

**Implicit coupling becomes explicit calls.** For example, in v1 Jellyfin watched every
`media_player`'s state to report progress. In v2 the screen calls `progress()` on the
playing item's source.

### 4.5 Pages

A connection's `pages()` returns `Page(id, title, icon, guests, entities, queries)`, drawn by
the plugin's UI `page` slot (as v1). The kernel reads it when the connection starts and again
when its entities change; a page shows while its connection's last run's entities do.

- The wire id is `<connection>.<id>`. `title` is a string or one per locale. `icon` is a
  Phosphor icon name in kebab-case (`flow-arrow`); the shell draws the names it knows and a
  default for others (`docs/ui.md` §8.1). `entities` are local ids. `queries` name the
  connection's `@query` methods; the wire gives their operation ids, which the UI calls.
- `guests` (D10) shows the page to guests too, instead of v1's `roles`. A page never widens
  what guests see: a guest gets only its guest-visible entities, and every query of a guest
  page must be `guests=True`.
- A bad page id, a repeated one, or a query that is missing, not a query, or owner-only on a
  guest page fails the start. On a later read it is logged and the last good pages stay.
- Queries for charts and tables return `SeriesData` (series on one time axis) or `TableData`
  (columns and rows), both in `shelter-core` and in the web's generated types.
- A page's UI finds its `PageOut` with the SDK's `usePage(id)` and draws a query's data with
  `useDataSource({connection, query, args, refresh, kind})`: a `call` with the page's
  `connection`, made again every `refresh` seconds while the browser tab is visible. It waits
  while `connection` or `query` is unset (the page has not arrived). A failed
  query shows in its panel, not as a notice.

### 4.6 OAuth

`OAuth` is an abstract base with two hub-only methods, `oauth_start(redirect_uri, state)` →
the provider's login URL, and `oauth_finish(redirect_uri, params)`. There is **one callback
URL per plugin** (`/api/oauth/<plugin>/callback`). The hub makes the single-use `state`, which
names the connection; the plugin puts it in the login URL and keeps its own PKCE verifier by
it. A connection with no account reports it through `health()` (v1's `oauth_connected` goes
away). A connection that leaves either method out is refused when the `Plugin` is defined. v1's
"first connection keeps the plugin's id for the provider's URL" rule goes away.

- An owner starts a login with `connections.oauth_start(id)` → `{url}`, on a running
  connection. The redirect URI is `[hub] public_url` (https, which providers require) plus the
  callback path; without it the call is refused.
- The `state` lives in memory for 10 minutes and is used once: the callback consumes it before
  the plugin sees the redirect, and refuses a state that another plugin's login made. A hub
  restart cancels logins in flight.
- The callback redirects to the shell's settings (`/#/settings`); an error is a short HTML
  page, since a person reads it in a browser.
- `shelter-core` has `Pkce.new()` (verifier and S256 challenge) for plugins to keep by `state`.
- `connections.plugins` marks a plugin whose connections log in with `oauth`. The hub cannot
  tell whether an account is set, so the Connections screen offers **Connect** while the
  connection's health has a problem and **Reconnect** while it is ok.

### 4.7 The advanced tier (plugins shipped with the hub)

The same Connection class, plus abilities a normal device plugin doesn't need. They aren't a
security boundary (D2); they are the part of the SDK third-party authors rarely touch.

| Member | What | Used by |
|---|---|---|
| `single=True` on `Plugin` | exactly one connection, id = plugin id, always on, not removable; settings from `config.toml [<plugin id>]`, so `save_settings` is refused (`NotFound`) | screen, streams, automations, push |
| `self.hub.state(id)`, `self.hub.entities(type)`, `self.hub.on_change(fn, type=, entity=)` | read any entity, list them by type, follow changes | screen, automations |
| `self.hub.on_entities(fn)` | hear that a connection's status or entities changed | screen |
| `self.hub.run(op, args)` | run any operation as the hub (owner, no confirmation) | screen, automations |
| `self.hub.stream(request)`, `self.hub.progress(item, …)` | a media source's hub-only `stream` and `progress`, for the source the item names | screen |
| `self.hub.catalog` | `spec(op)` (an operation's metadata), `validate(op, args)`, which checks a call without running it and passes an entity whose connection exists but is down, `operations()` (every plugin operation's spec; the kernel's are not among them) and `schema(op, generator=)` (its argument schema with the entities it may target now, and the running connections while more than one serves it, as enums; `generator` as in §4.3) | automations |
| `self.streams.serve(engine)` | serve every published stream through an `Engine` until cancelled; one engine at a time | streams |
| `self.clients.register(channel, handler)`, `self.clients.broadcast(channel, msg, role=)` | client channels (§5.4); broadcast only on its own; `Topics` is a handler for live streams | screen, spotify |
| `self.routes.get(path, handler, guests=, timeout=)`, `post(path, handler, body=, …)` | JSON HTTP routes under `/api/<plugin>/`, for a single plugin only; the handler gets a `RouteCaller` (client id, name, role) and, for `post`, the body as its pydantic model | push (subscribe) |
| own tables | only for plugins shipped with the hub; in the hub's migrations, reached with `shelter.scope.hub_database(scope)` in the connection's `__init__` | automations, push |

Every connection has `hub` and `clients`; the tier is a convention, not a gate (D2). The
hub's calls run as an owner named after the connection. `on_change` and `on_entities`
return a remover. A connection that stops loses its listeners and its channels: a client
that writes on such a channel again opens it anew, with the handler registered by then.
The channel handler and client protocols (`ChannelHandler`, `ChannelClient`) are in
`shelter-core`; a client also gives its socket's peer `address`.

A plugin's routes are owner-only unless one says `guests`. The kernel serves them while
the connection runs, behind the same auth and origin check as its own routes: an unknown
route is 404, a single plugin that is not running 503, a body that does not validate 400
(at most 64 KiB), a handler past its `timeout` (10 s) 504; other `ShelterError`s keep their
status and any other error is `OperationFailed`. A reply is the handler's model as JSON, or
204 for `None`; nothing is cached. A path is lowercase segments joined by `/`. Registering
a route fails a plugin that is not single, or one named like a kernel route (`pair`, `ws`,
`oauth`, `media`, `video`), since the kernel's routes are matched first.

## 5. The kernel

### 5.1 Connections

One module owns a connection's whole life (it replaces v1's `Connections`, `PluginHost`,
the two catalogs and the glue in `Hub`):

```
rows      DB table connections(id, plugin, enabled, settings JSON incl. secrets, visibility overrides)
running   id → Scope
Scope     everything one connection registered: entities, operations, pages, tasks,
          its processes handle
start(id)   validate settings → Connection(scope, settings) → await start() under timeout
            → scope.publish(): global indexes updated once; clients get one `connection` message
stop/crash  scope.close(): cancel tasks → stop() → drop from indexes → entities offline
            → (crash) backoff, then start again
```

- The global indexes (entities by id and type, operations by id) are views over the running
  scopes. Nothing outside a scope binds or unbinds.
- A crash is `start()` raising or timing out, or a `spawn()` task dying. Failing `every()`
  jobs only make health `degraded`.
- Health of a connection is computed in one place: start status, failing jobs, processes,
  the plugin's `health()`, and its UI bundle's problem if any. Its level is `ok`,
  `degraded` (running, with a problem: a failing job, the plugin's own `health()`, a process
  that systemd restarts) or `error` (not running, its health check failed, or a process
  exited with a fatal code).
- A failed start or a crash is retried with exponential backoff (2 s doubling to 5 min);
  `stop()` runs after either. The backoff resets only after a run as long as its maximum.
  Stored settings that do not validate are an error without retries, until they change.
- Connection ids match `^[a-z][a-z0-9_]*$`, are unique, and never take a hub namespace
  (`media`, `tv`, `audio`, `screen`, `automation`, `notify`, …) or the namespace of an
  installed contract. A new connection's id defaults to its plugin's, then `<plugin>_2`, …
- A settings change from a form replaces the stored settings, except a secret the form
  leaves out: clients never get secrets back, so that one keeps its stored value. The change
  stops the connection, stores the settings and starts it again; the hub keeps running.
- Removing a connection deletes its row, its `store`, its last states and its entities.
- Discovery skips a plugin that fails to load, repeats an id, takes a kernel namespace
  (`connections`, `clients`, `pairing`), or has an own operation whose id is a contract
  operation's (the registry keeps one spec per id).
- An owner's guest override for an entity (D10) is stored in its connection's row and
  applies at once, to the running entity and to later runs. A single plugin has no row: its
  entities keep the plugin's choice.
- Built-in (single) plugins are connections like any other; they just aren't editable.

### 5.2 Operations

- One registry, filled by scopes. `validate(op, args)` (parse arguments, resolve the entity,
  check its type, options and ranges) and `run(op, args, caller, confirmed=False)` (role
  check, validate, guest visibility, confirmation, route to the owning connection, timeout,
  error mapping) are the only two entry points. The UI, the agent and automations all use them.
  `run` validates before it checks visibility and confirmation: visibility needs the resolved
  entity, and a person approves only a valid call.
- A plugin error that is not a `ShelterError` becomes `OperationFailed`; a `ShelterError`
  passes through unchanged.
- An entity id that names no connection is `InvalidArguments`; one whose connection exists
  but is not running is `ConnectionUnavailable`.
- `InvalidArguments(message, issues=())` carries `issues`, so a form shows each problem on
  its field. An `Issue` is a `loc` (field names and list indexes, empty for the value as a
  whole), pydantic's `type`, its `message` and its `ctx` as JSON (an exception in `ctx`
  becomes its text). Settings in `connections.add` and `connections.change`, and an
  operation's arguments, fill them from pydantic's `ValidationError`; the message stays the
  summary of every problem. The checks `validate` makes after parsing give an issue at the
  parameter too: a value the entity does not offer is `not_offered` (`ctx`: `entity`,
  `offered`), and one outside its range is pydantic's `greater_than_equal` or
  `less_than_equal` (`ctx`: `ge` or `le`).
- An operation's metadata is known from the plugin class, so automations can be saved
  while a connection is down. The catalog's `validate` (§4.7) is `validate` for such a
  saved call: an entity of a connection that exists but is down passes once the arguments
  parse, since its type, options and ranges are known only while it runs. A `connection`
  argument must name a connection that exists and whose plugin serves the operation.

### 5.3 State and how changes travel

There is no general event bus. Three explicit paths:

```
State.set ──on_change(entity, old, new)──►  Clients      per-socket outbox, coalesced per entity
          (sync listeners; must be cheap)   Persister    mark dirty; flush every 30 s
                                            Automations  only automations indexed on that entity
                                            Screen       the TVs it follows

Connection status, entities, rows ───────►  Clients      one `connection` message, that slice only
                                            Agent        tool list cache invalidated
                                            Visibility   per-role cache recomputed

client channels ◄────────────────────────►  screen ↔ TV app, agent ↔ chat, pairing notices,
                                            live topics (a player's spectrum)
```

- Each value is encoded to JSON **once per change**, in the store.
- **The outbox coalesces**: a dict `entity → latest encoded state` (also a connection's
  slice, and a channel message sent with a `latest` key, such as a topic's frame) plus a
  FIFO for everything else. A slow client skips intermediate values and never ends up
  showing a wrong one.
- **Visibility** is a per-role set, recomputed on topology changes only.
- **Persistence:** dirty values are flushed every 30 s and once on shutdown; on start they are
  restored with status `restored`. Only live values are saved, each with its entity type id;
  a saved value whose type is gone or no longer validates is dropped on restore.

### 5.4 Clients and the wire protocol

```
hub → client
  hello       {client, version, locale}
  sync        {connections:[{id, plugin, name, status, health, ui}], entities:[…], pages:[…]}
  connection  {id, connection: {id, plugin, name, status, health, ui} | null,
               entities, pages}                           replaces that connection's slice
  state       {id, value, status, at}                     coalesced
  result      {id, ok, result, error}                     the one that does not apply is null
  channel     {channel, …}

client → hub
  call        {id, op, args, confirmed?}                  actions and queries
  channel     {channel, …}
```

- A `result`'s `error` is `ErrorOut {code, message, issues}`. `issues` are the
  `InvalidArguments` issues (§5.2), each `{loc, type, message, ctx}`; they are empty for
  every other error. `error_out` in `shelter.wire` is the one map from the hierarchy.
- Every message carries its `type`. `connection: null` means the connection is gone or has
  left this client's view; a guest sees a connection only through an entity it may see or a
  page for guests, and sees its health level without the problem. `pages` are the pages of
  that connection the client may see (§4.5).
- A connection's `name` is its plugin's name; clients tell connections of one plugin apart
  by `id`. Home draws one row per plugin, titled with that name: its cards follow the
  connection order, then each connection's entity order.
- `ui` is the plugin's built UI, `{entry, css}` as URLs under `/plugins/<plugin>/ui/` (`css`
  is the sheet built from the plugin's own CSS files, docs/ui.md U5, empty when it has none;
  the shell's sheet holds the Tailwind classes of the UIs in this repository, so a UI from
  outside it styles only through its own CSS), or
  null: no UI, or a broken one (the shell draws its placeholder). A plugin's UI is the `ui/`
  folder in its module's directory or the nearest one above it, up to the directory with its
  `pyproject.toml`; the search stops at site-packages. The SDK's Vite preset builds it into `ui/dist/`
  with a `manifest.json` (entry, CSS, SDK major); the hub reads that once when it starts. The
  built UI imports React and the SDK from the shell's shared modules, `/sdk/v<major>/`; the
  major is 2 since the focus manager left them (`SDK_MAJOR` in `shelter.uis`,
  `web/sdk/vite.ts` and `web/sdk/src/index.ts`). A
  manifest that does not parse, names a missing file, was built for another SDK major or
  cannot be read is the UI's problem: its connections show it in their health, `degraded`
  while they run. `shelter typegen` also writes each plugin's own entity types into its UI's
  `src/types.gen.ts` when the UI's sources are in the repository. The module's default
  export is a `PluginUi` (`sizes`, `icon`, `tone`, `card`, `detail`, `page`); `docs/ui.md`
  §7 is its contract.
- **Channels**: a handler implements `opened(client, hello)`, `message(client, msg)` and
  `closed(client)`. A client's first message on a channel opens it (that message is `hello`);
  the socket closing closes all its channels. The handler methods are sync and must be cheap;
  slow work goes to the handler's own tasks. A handler talks back with
  `client.send(channel, msg)`, or `await client.request(channel, msg, timeout=…)` for
  request/response: the hub's request carries `id`, the client answers with `reply` set to it,
  and the reply's body is the result. A lapse is `OperationTimeout`; a socket that closes
  first is `ConnectionUnavailable`. `clients.broadcast(channel, msg, role=)` reaches every
  client of a role that has the channel open. A message's body is its fields other than
  `type`, `channel`, `id` and `reply`. `client.send(channel, msg, latest=key)` sends a
  message that replaces this channel's unsent one of the same key (§5.3's coalescing), for
  a live stream whose frames a slow client may skip.
- **Topics** (`shelter_core.Topics`): a channel handler for live streams that cost something
  to make. A client sends `{do: "watch", topic}` and `{do: "unwatch", topic}`; its socket
  closing unwatches everything. `Topics(channel, changed, allowed=)` calls `changed(topic,
  watched)` when a topic gains its first watcher and loses its last, refuses a topic
  `allowed(client, topic)` denies, `watched()` gives the topics with a watcher, and
  `publish(topic, msg)` sends `{…msg, topic}` to the topic's watchers with `latest=topic`. A plugin names such a channel
  `<connection>.<name>` (`spotify.spectrum`), so two connections of a plugin do not
  collide. The shell counts watches, so views of one topic send one; it sends them again
  after each `hello` and each `connection` message that says the connection runs (a new run
  registers a new handler; a repeated watch counts once), and unwatches while the page is
  hidden. A plugin UI watches with the SDK's `useTopic(channel, topic, onMessage)`.
- **The `pairing` channel**: an owner that opens it gets every pending request,
  `{pending: [{code, name, created_at, expires_at}]}`, and again after each create, approve
  or deny. Guests get nothing on it.
- **The `ping` channel**: the hub answers every message on it with an empty one. A socket
  can look open after a phone sleeps or changes network while nothing gets through, and
  browsers cannot send ping frames; a client that gets no answer in time drops the socket.
- **The `agent` channel** (§5.8): a client sends `{do: "ask", text, request?, spoken?,
  aloud?}`, `{do: "decide", run, call, approve}`, `{do: "cancel", run?}` and
  `{do: "new"}`. The hub sends `AgentEvent`s and `{event: "status", available, reason,
  model, session, runs}`: on open and after `new`. `reason` is an `ErrorOut` (`code`,
  `message`, `issues`) while the client may not ask (the daily limit shows only on an
  `ask`); `model` is for owners; `runs` are the client's current conversation. A refused
  `ask` gets one `done` with an empty `run`, outcome `error` and its `request`. A socket
  runs one request at a time; one that closes cancels its run.
- `locale` in `hello` is `[hub] locale` from `config.toml`. The shell uses it unless the
  person chose a language on the device; before pairing, it uses the browser's language.
- The web's types are generated from these models and from the contract types' values
  (`Television`, `MediaPage`, `MediaDetail`, `MediaSection`, …), which any plugin UI may
  draw: `shelter typegen` prints their JSON Schema, `make typegen` writes
  `web/sdk/src/api.gen.ts`, and `make check` fails when it is out of date. The TV app gets
  only the types it uses (`hello`, channel messages, pairing, `Stream` and the `screen`
  channel's messages) in `webos/app/src/api.gen.ts`, the same way.
- **Admin work is operations too** (D12): managing connections, clients, pairing approvals,
  agent history and automations are owner-only operations with `agent=False`, in the one
  registry. The kernel's are
  `connections.plugins|list|get|add|change|suggest|set_enabled|remove|set_guests|oauth_start`,
  `clients.list|revoke`, `pairing.pending|approve|deny` and
  `agent.runs|conversations|conversation|delete_conversation|facts|forget`.
  `PluginOut.form` is a plugin's settings as a form spec (§4.1), and the generated types
  hold `FormSpec` with its nodes as `FormNode` (not `Node`, the DOM's), a union
  discriminated by `kind`. `connections.suggest(plugin, path, settings, id?)` finds the
  suggestion source of the text field at `path` in the plugin's form (an index matches any
  list item, a union tries each variant), fills in the stored secrets of connection `id`
  that `settings` leaves out, and runs the source (§4.1); it gives `SuggestionOut {value,
  label, detail}`, the label being the value when the plugin gives none. A path without a
  source, or a connection of another plugin, is `InvalidArguments`. An
  owner's view of a connection adds `enabled`, `single`, its settings without secret values
  (as stored when they no longer validate) and its guest overrides. REST keeps only what
  isn't JSON over a socket.
- **Confirmation from a UI:** a call of an operation with `confirm` carries `confirmed`
  only after the person agreed to it on screen. The SDK's `call(op, args, optimistic,
  confirmed)` sends it; a plugin UI asks first (a dialog), then passes `true`. An editor that
  shows all it saves asks nothing more: pressing its Save is the consent (the automation
  editor's `automation.save`).

**HTTP**

| Route | Why HTTP |
|---|---|
| `POST /api/pair`, `/api/pair/check` | before a client has a token |
| `GET /api/oauth/<plugin>/callback` | the provider redirects the browser |
| `GET /api/media/<source>/image/<ref>?w=` | bytes for `<img>`: in-memory LRU, widths rounded up to a few sizes, image types only, sources the caller may see |
| `GET /api/media/<source>/stream/<path>` | bytes for `<video>`: a source's `relay` (§4.4), sources the caller may see; `Range`, `If-Range` and `Accept` go on, the source's status and only its `Content-Type`, `-Length`, `-Range`, `Accept-Ranges` and `Cache-Control` come back, with `nosniff`; a type that is not media, a playlist, WebVTT or plain bytes (a page, an SVG, a script) is refused, since it would be served from the hub's origin; the body is streamed, each piece within 30 s, and the source's response closes however it ends |
| `/api/video/<entity>/webrtc · mse · mjpeg · snapshot.jpg` | video (§5.7) |
| `/api/<plugin>/…` | a single plugin's own routes (push subscribe) |
| `/`, `/sw.js`, `/assets/*`, `/sdk/v2/*`, `/plugins/<plugin>/ui/*` | the shell (built into `web/dist`), shared modules, plugin UIs |
| `/tv/`, `/tv/assets/*` | the TV app (built into `webos/app/dist`), the page the webOS launcher opens |
| `/brand.svg`, `/icon-192.png`, `/icon-512.png`, `/apple-touch-icon.png`, `/manifest.webmanifest` | the brand icons and the web app manifest (`docs/ui.md` §8.4) |

Origin checks, `SameSite=Strict` cookies, close codes 4401/4403 and revocation closing
sockets carry over from v1. A client that takes no message for 30 s is closed with 1013; it
syncs again when it reconnects.

### 5.5 Auth

As in v1: 6-digit pairing approved by an owner (first owner on the PC through the CLI),
long-lived tokens stored hashed, roles `owner` and `guest`, the CLI on a 0600 Unix socket,
nothing trusted because it comes from loopback. Pending pairings are announced to owners on
the `pairing` channel.
One hub runs on a data directory and a runtime directory: it holds an exclusive lock on
`hub.lock` in each for its whole life, taken before it opens the database. The admin socket is
created while the runtime lock is held, so a socket file found then is a crashed hub's and is
replaced.

### 5.6 Processes

As in v1, minus the child runner (D16): `self.processes.ensure(name, argv, env=,
fatal_exit_codes=, restart_seconds=)` runs a transient systemd user unit
`shelter-<connection>-<name>.service` that outlives the hub.

- The unit's description names the hub (a hash of its data directory) and the hash of the
  spec. On the next `ensure`, an equal description adopts the unit, another one of this hub
  restarts it. A unit of the same name that this hub did not start is refused, so a test hub
  on the same machine never touches the real one's units.
- `ensure` and `state` return a `ProcessState`: `running`, `restarting`, `failed` or
  `stopped`, with the exit code and, when it is not running, why in plain words.
- After a start, the connection's processes that it neither ensured nor `keep`-ed are
  stopped. When the hub starts, units of connections that are gone or off are stopped;
  switching a connection off or removing it stops its units. A settings change keeps them:
  the next start ensures the new spec.
- A fatal exit (a code the plugin names) is not restarted; health shows the plugin's message
  as `error`. A unit that systemd restarts makes health `degraded`.
- Secrets reach the process by environment (passed by name to `systemd-run`), never argv.
- `self.processes.directory` is where the connection's processes' files go (a config they
  read): `processes/<connection>/` in the hub's runtime directory, so a test hub never writes
  the real one's. The plugin creates it.
- `shelter serve` uses the user manager; `SHELTER_PROCESSES=off` runs none, and a connection
  that needs one fails to start. Tests use a fake user manager at the command seam
  (`systemctl` and `systemd-run`).
- `shelter service uninstall` stops this hub's units after the hub itself: with the hub
  gone, nothing else would. Units of another hub (v1's) are left.
- A command a plugin runs as a call (`pactl`, `bluetoothctl`), or reads while its
  connection runs (`pactl subscribe`), is I/O, not a process: it is the plugin's own child
  process, bounded by a timeout or by the connection's task. Its test double sits at the
  plugin's command seam.

### 5.7 Streams

The hub decides who gets every stream and hands out its address: a film's bytes come through
`/api/media/<source>/stream/` (§5.4), a camera's through `/api/video/<entity>/`. WebRTC's
picture then flows from go2rtc to the browser directly.

The kernel keeps a small **stream registry**: published sources, each `video` entity's state
(streaming, viewers, size, codec, audio, error), and the access check (who may see the entity
may watch it). The **streams** plugin (single, §6.2) attaches the engine that does the media
work.

- A plugin publishes with one call, `self.streams.publish("desk", "Desk", Source.device(...),
  guests=)`, which adds the `video` entity (capabilities `live`, `snapshot`, and `audio` when
  the source has sound). The hub owns its state; the plugin can only
  `self.streams.report(local_id, error)`. A connection that stops takes its streams with it.
- `Source.device | url | program` as in v1 (`frames` stays for tests). `Source`, `Video`, the
  `Engine` and `Duplex` protocols, `StreamStatus` and `MjpegStream` are in
  `shelter_core.video`; only `Streams` is exported at the top, since `media.Source` is
  another thing.
- The streams plugin runs `self.streams.serve(engine)` (§4.7). The registry syncs the engine's
  list after a quiet second, the first time only once every connection has had its first
  start (20 s at most). It reads the engine's status every 2 s while something streams, and
  for 15 s after a request to watch.
- Routes under `/api/video/<entity>/` (`POST webrtc` `{sdp}` → `{sdp}`, `mjpeg`,
  `snapshot.jpg`, the `mse` WebSocket) check access, wake the status polling, and relay to the
  engine. A guest asking for an entity it may not see, or one of a stopped connection, gets
  404; an owner gets 503 for a stopped connection, a reported error, no engine or an engine
  problem. A failed engine call (`OperationFailed`, or an error outside the
  hierarchy) is 500, one that times out 504. The `mse` socket refuses with
  close code 4000 + that status. A failed engine call is the stream's `error` until it next
  streams.
- A screen (§6.3) plays a camera through the same `mse` socket, with the TV app's own token,
  so the route's access check applies to the TV as to a phone. Chromium 87 on webOS has MSE;
  should webOS refuse go2rtc's MSE stream, an HLS route from go2rtc goes here behind the same
  check.

### 5.8 Agent

The v1 loop stays: OpenAI-compatible endpoint, streaming, max rounds, run timeout, daily
limit, confirmation gate enforced by the hub, history within a character budget, memory
facts, the `show` tool, every run saved.

Changes:
- Transport is the `agent` channel.
- Tools come from the operation catalog (`agent=True`, filtered by role) and are cached
  until the topology changes. With per-plugin ids the tool count doesn't grow with connections.
- **Every tool from the start** (D19). A run gets each operation its role may call and the
  agent's own tools. The system prompt lists the running plugins, a line each with its
  `guidance`. On-demand loading (a core set plus `load_tools(plugin)`) was dropped: it saved
  about 3k tokens, hid actions the model could not know to load (a camera on a TV), and
  each load changed the tools and the prompt, so the next round missed the cache. Should
  the catalog outgrow a prompt (some 80 tools), defer by a token budget, with each
  plugin's line naming the tools it holds back.
- **The home snapshot** (`agent/snapshot.py`) shows each entity as `id: {fields}`: its value's
  top-level scalar fields as compact JSON, a float to two decimals, a `Timestamp` as local
  time to the minute. Lists, objects, empty values and strings over 60 characters are left
  out, so a value with only nested data is `{}`. An offline entity is `offline`, a restored
  one is marked `(last known)`. No type has its own describer.
- **The opening** (D20), in order: the system prompt (rules, plugins, guidance, the entities
  the role may see as `id "name" [type]`, facts), which changes only with the topology and
  facts; the history; the run's messages; then the snapshot (`id: {fields}` per entity, the
  time, the UI language) as a user message, last. It is rebuilt each round and never saved:
  a user message, so endpoints do not fold it into the system prompt.
- **Caching:** `LLM.complete` takes `cache_points`, the messages that end a prefix later
  calls repeat: the system prompt and the run's request. The client marks each as one text
  part with `cache_control: {"type": "ephemeral"}`, which OpenRouter passes to Anthropic
  models. `[llm] cache = false` drops the marks for an endpoint that refuses them.
- Settings in `config.toml [llm]` and `[agent]`, the API key included (D8). The fake LLM is
  a test double.
- The model is a seam (`LLM`). Its client speaks chat completions over the hub's `httpx`
  client, not a provider SDK. Its failures are core errors: an endpoint out of reach is
  `ConnectionUnavailable`, a slow reply `OperationTimeout`, a refusal or a bad answer
  `OperationFailed`.
- A run saves its messages, its steps and what `show` put in the reply: entity ids, which a
  client draws as their cards.
- A tool is named after its operation with the dot as an underscore (`media_play`). The
  agent's own tools are `show` and `state` (while the role sees an entity), and `remember`
  and `forget` (owners only). An operation is a tool for a role only while a running
  connection serves it and, if it targets an entity, the role may see one it can target.
- `state(entities)` (1–3 ids) returns each entity's status and full value as the state
  channel sends it, not compacted. An id the role may not see is `not_found`, as one that
  does not exist; the call fails when none is known. A value whose JSON is over 4000
  characters is cut to its first 4000, with a note that says so.
- A run sends events (`started`, `text`, `step`, `confirm`, `show`, `done`) to an `Emit`
  callback. `done` carries the whole reply as `answer`: `reply` is a channel message's own
  key (§5.4). A refused request raises before it starts: `PermissionDenied` for a guest
  while `[agent] guests` is off, `ConnectionUnavailable` when the agent is off, has no
  model, is at its daily limit or is busy with the client's last request, and
  `InvalidArguments` for an empty request.
- A run is saved even when it is cancelled again during its save (a closed socket's run,
  when the hub stops): the run's task ends only after the save, so the `agent` channel's
  task group waits for it before the database closes.

## 6. Plugins shipped with the hub

### 6.1 Automations (`automation`)

- **One model** (D14): `Automation {name, triggers, conditions, steps}`. Any trigger fires it
  (D18). With no triggers it is what v1 called a scene: shown on home and runnable by
  guests. Entity type `automation` (`shelter_core.automation`; its value counts `triggers`,
  so 0 is a scene, and keeps `summary`, `running`, `next_run` and the last run); operations
  `automation.run` (guests), `automation.enable`, `automation.save` / `automation.delete`
  (confirm, so the agent asks a person first).
- **Triggers:** time (at, days), sun (sunrise/sunset ± minutes), state (entity, field,
  was/to or above/below). State triggers are indexed by entity and fire on a change between
  two live values: a restored value turning live, or an entity going offline or coming back,
  is no change. A state trigger's `field` is a key of the value or a dotted path into it
  (`current.temperature`, `daily.0.precip_prob`), read as trigger references read paths.
  `above` and `below` are a line: the trigger fires when the number crosses it (`above: 4`
  on 4 or less to more than 4) and not again until the value has gone back. A non-number
  counts as below every line. A line needs a field, and a trigger has a line or was/to, not
  both, and one line at most. The run's cause names the path and both values. Time and sun
  are checked by a minute ticker against the system's local wall time; a tick up to 2
  minutes late fires the minutes it missed, a longer gap is not replayed; a repeated wall
  time at the end of DST fires once, and a wall time the clocks skip when DST starts does
  not fire. A fired run whose conditions hold runs in a task of the connection's, so a stop
  ends it; one that fires while its automation runs is skipped.
- **Conditions:** state (is, is_not, above, below; its `field` a key or a dotted path, as
  for a trigger), time window, sun up/down.
- **Steps:** `{op, args}` or `{delay}` (up to 600 s each, 1800 s in all). They are checked
  with `catalog.validate` when saved and run through `hub.run` as the hub (an owner approved
  them by saving). A step's refused arguments keep their issues, each `loc` behind the step's
  place (`steps.<n>.args.<param>`, `n` from 0), so the editor opens that step on its field.
  A run that lasts 3000 s fails its remaining steps and is recorded, under
  `automation.run`'s 3600 s. Saving also checks that the entity of each state trigger and
  state condition has a state, and that its value has something at the named path (null
  counts; a path on through a null, or a list index past the end, does not); an entity of a
  stopped connection keeps its state, so it passes. An automation may run other automations;
  steps that need confirmation, and kernel operations, are refused. A failed step is
  recorded and the next one runs; a run is `ok`, `partial` or `failed`. An automation that
  is running refuses another run, so a loop fails at its second turn. An edit, a switch or a
  delete during a run leaves it running; the run is kept unless its automation was deleted.
- **Operations:** `automation.save {name, steps, triggers, conditions, enabled, automation}`
  (without `automation` a new one, its id made from the name), `automation.delete`,
  `automation.enable`, `automation.run` (the steps now, without the trigger and
  conditions) and the queries `automation.runs` (newest first), `automation.definition`
  (one as saved, the shape `save` takes) and `automation.operations` (the actions a step
  may use: shown in forms, no confirmation, no kernel operation; each with the form spec of
  its arguments as `form`, whose entity, option and connection fields are choices).
  Conditions need a trigger.
- **Trigger references** (D15): string arguments may contain `{entity}`, `{old.<path>}` and
  `{new.<path>}` (dotted keys, or list indexes, into the value's JSON), filled in from the
  trigger's state change at run time. A path the value lacks, and every reference of a run
  without a state change (by hand, time, sun), becomes empty. Saving checks the arguments
  as written, so an entity argument cannot be a reference. Example: the k8s
  alert toast is an automation on `k8s.alerts` changing with
  `tv.toast {message: "⚠ {new.latest.name}: {new.latest.summary}"}`.
- Runs (why, when, every step's result) are kept `keep_days` (30) days, in the hub's
  `automation_runs` table; automations are in `automations`.
- The location for sun times comes from `config.toml [automation]` `latitude` and
  `longitude` (v1 also looked for a weather connection by name; that coupling goes). A sun
  trigger or condition without it is refused when saved.
- **UI:** an owner-only page, `automation.automations`, lists scenes and automations and
  holds the automations that have triggers; scenes stay on home as cards, where guests run
  them. Its queries return `Run`, `SavedAutomation` and `StepOperation`, which `typegen`
  writes into the UI's `types.gen.ts` with the other records of shipped plugins' queries.

### 6.2 Streams (`streams`)

Runs go2rtc through `self.processes` (so a hub restart with the same streams leaves viewers
watching), writes its config file with every stream (go2rtc's API refuses `exec:` sources),
debounces rewrites, and waits for connections to settle before the first one. It polls
go2rtc's status every 2 s only while something streams, and attaches the engine to the
kernel's stream registry. Encoder chosen by trying them (NVENC, V4L2 M2M, libx264).
WebRTC candidates are the LAN and Tailscale addresses. Settings in `config.toml [streams]`;
go2rtc's API credentials are generated once and kept in the connection's store (the DB). Its
config file (0600) and frame lists go in `self.processes.directory`. A missing
ffmpeg or go2rtc does not fail the start: the engine serves with that `problem`, so each
`video` entity and the health (`degraded`) say what to install. A sync that fails (go2rtc
cannot start) is the engine's problem the same way until one works.

### 6.3 Screen (`screen`)

Every `tv` entity gets a player, `screen.<tv>`. The Shelter app on a TV opens the `screen`
channel; the TV whose reported `address` matches the client's address owns it (`[screen]
allow_any` lets any client be a screen while developing). Playing means: `tv.power` →
`tv.open` (the app) → wait for the channel → `Source.stream()` from the item's source with the
screen's decoder profile → `client.request("play", …)` → follow the app's reports into the
player's state, and call `Source.progress()`. `screen.watch(player, video: Ref[Video])` shows
a camera the same way, with a `live` stream (§4.4) in place of the source's: the state takes
no position or duration, `media.seek` and `media.select_track` refuse, and nothing goes to a
source. A guest may watch only a camera it may see (§4.3); a TV paired as a guest shows only
a camera guests may see, since the app watches with its own token (§5.7). Volume is the TV's
(`tv.remote`). Audio-track or subtitle changes that only the source can make reload the
stream at the current position.

The `screen` channel:

```
client → hub   hello (first message)  {profile: "webos22" | "browser", kind?: "tv" | "web"}
               report                 {state: idle|buffering|playing|paused, position?,
                                       duration?, audio_track?, subtitle?, error?}
               reply                  {error}: null when done
hub → client   {player}               the player this client is; null: none (yet)
               request {command, …}   play {stream} · pause · resume · stop · seek {position}
                                      · volume {level, muted} · select_track {kind, track}
```

- A `web` client (the shell on a phone or a laptop; `kind` is `tv` when left out) is never
  matched to a TV: it is always a player of its own, named after the client, `_2`, `_3`…
  while one is taken. Its player stays offline for 30 s after the client goes, so a reload
  keeps it, and is then removed, so a closed tab leaves the pickers. A play the browser
  refuses for want of a tap answers done and reports `paused`.
- A client at no TV's address gets `{player: null}` and is tried again when a TV appears or
  its `address` changes. Without a TV it is a player only with `allow_any`, named after the
  client; that player is offline while its client is gone, a TV's is `off`.
- A play on a screen first waits until the screen's queued channel events and progress
  have gone out, so a stop just reported ("Play on…" moving an item from a web player)
  reaches the source before the new stream asks it where to resume.
- Each playing or paused report with a position goes to the source as progress; an `idle`
  report, a new play, a reload and a closed socket send `stopped`. A play the app refused
  sends nothing. Reports go out one at a time, in order, apart from the player's events.
- Screen players are visible to guests, as in v1.
- The TV app (`webos/app/src/screen.ts`) says `hello` first on every new socket and sends
  nothing on the channel before it. It answers `play` once the video plays or fails, and
  fails it itself after 40 s, inside the hub's 45 s. A new play, a stop or Back fails a play
  still loading. A dropped socket forgets the pending request: its id means nothing to the
  next socket. A `live` stream plays through MSE (`webos/app/src/live.ts`) and reports no
  position; a refusal of the `mse` socket fails the play with the hub's reason.
- The shell (`web/src/player/`) is the same client as the TV app, as a `web` one: it says
  `hello {profile: "browser", kind: "web"}` on every new socket while it runs, plays what it
  is sent through the SDK's `StreamPlayer` (docs/ui.md §8.6), and answers a play the browser
  holds for a tap as done, then reports `paused`.
- The screen's UI (`shelter/screen/ui/`, an npm workspace like `plugins/*/ui`) draws a
  player's card with the SDK's `PlayerCard`.

### 6.4 Push (`notify`)

The hub is its own Web Push sender: VAPID key generated once into the connection's store
(the DB), RFC 8291 encryption (v1's code kept), subscriptions in the hub's
`push_subscriptions` table, gone subscriptions (404/410) forgotten. Each send is posted
with a 15 s bound and a TTL of a day.

- **Operation** `notify.push {message, title}` (an agent tool, and an automation step): to
  every subscription; when none got it, it fails with the push service's reason, or
  `not_found` when there is no subscription.
- **Routes** (owners only): `GET /api/notify/subscriptions` → `{public_key, subscribed}`
  (this client's count), `POST subscribe` (a browser's `PushSubscription.toJSON()`; an
  endpoint already known moves to the caller), `POST unsubscribe {endpoint}` (the
  caller's own), `POST test {message}` → `{delivered}` (the caller's devices only). Their
  models are in the web's generated types.
- **Unpaired clients:** a subscription belongs to a client. Those of a client that is no
  longer paired are forgotten when the connection starts and before each send, so a
  revoked phone gets nothing, even one revoked while `notify` was down.
- `config.toml [notify]` `subject`: the VAPID contact (`mailto:` or `https:`), default
  `mailto:shelter@localhost`.

## 7. Storage

| What | Where |
|---|---|
| Machine settings: port, public URL, locale, `[streams]`, `[screen]`, `[notify]` subject, `[automation]` location and run retention, `[llm]` base URL, model **and API key**, `[agent]` limits, `[backup]` folder and how many archives to keep | `~/.config/shelter/config.toml`, 0600, written only by the person; `config.example.toml` in git |
| Connections (settings + secrets, enabled, visibility overrides), connection key-value storage, last states, clients, automations and runs, agent sessions/runs/facts, push subscriptions, generated secrets (VAPID, go2rtc) | `~/.local/share/shelter/shelter.db` (SQLite, WAL), 0600 |
| The admin socket (`admin.sock`, 0600) | `$XDG_RUNTIME_DIR/shelter/`, else `run/` in the data directory; `SHELTER_RUNTIME_DIR` overrides |
| The single-hub locks (`hub.lock`) | the data directory and the runtime directory |

Migrations from the first commit (Alembic), nightly backup of the DB and config, as in v1.

### Deploy

- The hub runs as the systemd user service `shelter.service` (`shelter service install`,
  `make deploy`), from the checkout's environment, with `Restart=on-failure`. Install
  refuses while `shelter.service` names another checkout's `shelter`.
- When the hub fails after it started (a background task of the lifespan), the server
  stops and `shelter serve` exits with code 1, so systemd restarts it; uvicorn alone would
  keep serving HTTP without a kernel.
- `shelter-backup.timer` runs `shelter backup --scheduled` at 03:30. An archive
  (`shelter-YYYYmmdd-HHMMSS.tar.gz`, 0600) holds a consistent snapshot of the live
  database and `config.toml`; only the newest `[backup] keep` stay. The folder is never
  created: an unmounted share fails the backup. Without `[backup] path` there is none.
- `shelter service tailscale` serves the hub on the tailnet's https URL and prints it; the
  person sets `[hub] public_url` (D8).

## 8. Testing

- **Kernel:** tests define tiny plugins inline (as v1's `tests/fixtures/hello`).
- **Plugins:** each project tests itself against doubles at its I/O edge: `httpx.MockTransport`
  for HTTP services (weather, k8s, jellyfin, Spotify Web API) and a small fake client for
  device libraries (kasa, webOS, PipeWire, Soloist's socket). The connection runs in a real
  `Hub`; `Hub(transport=…)` sends the shared `http` client's requests to the double.
- **Engine, LLM, processes:** test doubles for go2rtc, the model, and the user manager live in
  the hub's tests, never in the runtime.

## 9. What goes away from v1

| v1 | Replaced by |
|---|---|
| `plugins/*/fake.py` (1.6k lines), `FAKE`, `default_config`, `--fake`, `FixedCatalog`, fake DB file, contract tests | I/O-edge doubles in each plugin's tests (D7) |
| `secrets.toml`, `StoredCatalog`/`Catalog`, settings + secrets merging | settings with secrets in the DB (D8) |
| `PluginContext` (15 dependencies), class factories with `ClassVar` | `Connection` members and the advanced tier |
| `PluginHost`, `Hub` glue, six bind/unbind registries | `Connections` + `Scope` |
| `shared.py` stubs, `@implements`, the parameter-name check, `MediaSource` path in `MediaService` | contract interfaces checked by pyright |
| `@data_source`, `PageRegistry.fetch`, `MediaService._call`, `check_steps` | `@query`, one `validate` / `run` |
| `core/events.py` as plumbing, glob subscriptions, `ENTITIES_CHANGED`, `PLUGIN_STATUS`, `ctx.emit` | on_change listeners, scope publish, channels (D11) |
| Full snapshot on every change, `_last_state` global, `available` + `stale` | `connection` slices, encode-once, `live/offline/restored` |
| Screen relay over the bus (`screen_client.*`, `conn` ids, `_waiting`) | the `screen` channel with `request()` |
| `/api/actions`, `/api/data`, `/api/entities`, `/api/pages` and most REST | WebSocket `call` (D12) |
| Separate scenes (model, table, plugin, routes, editor) | automations without a trigger (D14) |
| `notify.py` alert toasts, the weather-location lookup by plugin name | an automation with trigger references; `[automation]` location |
| Per-type describers in `agent/snapshot.py` | the value's top-level fields as the summary (D20) |
| Derived guest visibility | explicit per-entity visibility (D10) |
| `[media] default_players` and `GET /api/media` | `PlayerPicker` preselects the first player that can play |
| Child-process runner at runtime | systemd user units only (D16) |

## 10. Next

The UI milestone (the shell, `@shelter/sdk` and the plugin UIs) is done: slices 24–30 in
`docs/plan.md` rebuilt every area on `docs/ui.md`, its contract. No area keeps v1's design,
and every part of the shell is on the v2 hub. The cutover (slice 22b) is done: v2 runs the
home.
