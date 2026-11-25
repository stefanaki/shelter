# Shelter

A self-hosted home hub. Plugins bring devices, media and data sources. A web shell, a webOS
TV app and an AI agent use them.

## The idea

The hub knows nothing about homes. It runs connections, keeps entities and their state,
routes calls and serves bytes. Everything with a domain is a plugin: Tapo lights and LG
TVs, and also media, automations, notifications and the agent.

Every plugin uses the same public SDK. No plugin has private access to the hub. If the
agent or the media plugin could not be written with the SDK, the SDK would be incomplete.

One declaration serves every caller. A plugin writes an operation once, as a typed
method. The shell draws it as a button or a form, the automation editor offers it as a
step, the agent gets it as a tool, and typegen gives the UI a typed call for it.

## Core concepts

| Concept | What it is |
|---|---|
| **Plugin** | The static description: id, name, connection class, entity types, guidance for the agent. One per package. |
| **Connection** | One running use of a plugin, with its own settings: one Spotify account, one Kubernetes cluster. A plugin may have many. The hub supervises each one, restarts it with backoff and reports its health. |
| **Entity** | An object a connection adds: a light, a TV, a forecast. Its id is `<connection>.<local id>`. It has typed state, operations and events. |
| **State** | A pydantic model. The entity sets it; the hub stores the last one and pushes each change to every client. A device fact is a field, and `None` means the device lacks it. |
| **Operation** | A method marked `@action` (changes something) or `@query` (reads something), on an entity or on a connection. Its id is `<type id>.<method>`, such as `tapo.light.set`. Metadata sets who may call it: guests, the agent, with or without confirmation. |
| **Event** | A typed message an entity emits, such as a button press. Automations trigger on events and on state. |
| **Interface** | An abstract entity class in an interface package, such as `media.Player` in `shelter-media`. Plugins implement it, and other plugins call it without knowing which plugin is behind it. |
| **Hub door** | `self.hub` on a connection: other entities' state, typed proxies (`hub.get(Tv, id)`), watchers, the catalog of every operation. |
| **Store** | Key-value data and collections of typed records, per connection. No tables, SQL or migrations in plugins. |
| **Channel, route** | A channel carries live messages with chosen clients. A route serves bytes over HTTP under `/c/<connection>/`. |
| **Client** | A paired device, as an owner or a guest. Each entity says whether guests see it. |

## Write a plugin

A plugin is a package under `plugins/<id>/`. Every plugin has the same files, so you can
read any of them. `plugins/weather` is the smallest complete one; the code below is from it.

```
plugins/weather/
  pyproject.toml
  src/shelter_weather/
    __init__.py      PLUGIN = Plugin(...)
    settings.py      the settings model, drawn as the connection's form
    entities.py      the entity classes, their state and operations
    connection.py    start, stop, health, polling
    open_meteo.py    the service's client: a leaf module, tested alone
  tests/
    test_weather.py  the connection in a real hub, with a double of the HTTP service
  ui/src/
    index.tsx        the cards, details and pages the plugin gives the shell
```

**1. Register the package.** The hub finds plugins by entry point:

```toml
[project.entry-points."shelter.plugins"]
weather = "shelter_weather"
```

**2. Settings.** A pydantic model. The shell draws its form; field types, bounds and
descriptions become inputs, limits and help text.

```python
class WeatherSettings(Settings):
    name: str = Field("Home", description="Shown as the location name")
    latitude: Annotated[float, Unit("°")] = Field(ge=-90, le=90)
    longitude: Annotated[float, Unit("°")] = Field(ge=-180, le=180)
    poll_minutes: Annotated[int, Unit("min"), ADVANCED] = Field(10, ge=1, le=120)
```

**3. Entities.** A state model and an entity class. Operations are methods. The
description is written for the model, since it is also the agent's tool description.

```python
class ForecastState(State):
    location: str
    temperature: float
    rain_prob: float
    alert: str
    hourly: list[WeatherHour]

class Forecast(Entity[ForecastState]):            # type id: weather.forecast
    def __init__(self, local_id: str, name: str, poll: Callable[[], Awaitable[None]]) -> None:
        super().__init__(local_id, name=name, guests=True)
        self._poll = poll

    @action("Fetch the latest weather now.", guests=True, agent=False, timeout=30)
    async def refresh(self) -> None:
        await self._poll()
```

**4. The connection.** `start` adds entities and schedules work. `self.http`,
`self.every`, `self.store` and `self.hub` are ready in `__init__`.

```python
class Weather(Connection[WeatherSettings]):
    async def start(self) -> None:
        self._forecast = self.add(Forecast("home", self.settings.name, self.poll))
        await self.poll()  # a failed first fetch fails the start, and the hub retries
        self.every(self.settings.poll_minutes * 60, self.poll, now=False)

    async def poll(self) -> None:
        reading = await open_meteo.fetch(self.http, ...)
        self._forecast.state = forecast_state(reading, ...)
```

**5. The plugin.** `guidance` tells the agent how to read the plugin's state.

```python
PLUGIN = Plugin("weather", "Weather (Open-Meteo)", Weather, types=[Forecast], guidance="...")
```

**6. The UI.** A runtime bundle on `@shelter/sdk`. It registers views per entity type. An
entity without a card of its own gets its interface's card.

```tsx
export default {
  entities: {
    "weather.forecast": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 5] },
      icon: () => CloudSunIcon,
      card: ForecastCard,
    },
  },
} satisfies PluginUi;
```

**7. Generate, test, run.**

```sh
uv sync --all-packages && npm install   # pick up the new workspace members
make typegen                            # ui/src/types.gen.ts from the Python models
make check                              # the gate
npm run -w apps/web dev                 # the shell, with hot reload of the plugin UI
```

Then add a connection of the plugin in the shell's Connections screen.

### Talking to other plugins

A plugin never imports another plugin. It imports an interface package and calls through
a typed proxy, which pyright checks:

```python
tv = self.hub.get(Tv, screen.tv)
await tv.open(app=SHELTER_APP)
```

The proxy finds the entity at call time, bounds the call and raises
`ConnectionUnavailable` while that connection is down. To share a new concept between
plugins, add an interface package under `packages/`, not a type in core.

## Layout

```
apps/hub/        the hub, the `shelter` CLI, the SQLite database
apps/web/        the web shell
apps/tv/         the TV app and its webOS launcher
packages/sdk/    shelter-core: the Python SDK
packages/ui/     @shelter/sdk: the plugin UI SDK
packages/media/  the media interfaces, in Python and TypeScript
plugins/<id>/    one plugin each
```

Dependencies point one way: plugins → interfaces → core. Nothing depends on a plugin.
`make check` enforces it.

## Run it

You need Linux with systemd, Python 3.12+ with [uv](https://docs.astral.sh/uv/), and
Node.js.

```sh
make install && make build
uv run shelter serve                    # 0.0.0.0:8080
uv run shelter clients approve <code>   # pair the code a new browser shows
make deploy                             # run as a systemd user service, with nightly backups
make tv-install                         # package and install the TV launcher
```

Machine settings are in `~/.config/shelter/config.toml` (see
`apps/hub/config.example.toml`). Connections and their settings are in the database.
`make help` lists every target.

## Documents

- [`docs/architecture.md`](docs/architecture.md): the SDK, the hub, the interfaces and the
  decisions. The contract for every plugin.
- [`docs/ui.md`](docs/ui.md): the shell, the UI SDK and plugin UIs.
- [`docs/plan.md`](docs/plan.md): the build order, one slice at a time.
- [`docs/parity.md`](docs/parity.md): where each function of v2 went.
