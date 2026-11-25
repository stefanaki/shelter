"""A v2 step `{op, args}` as a v3 `Call` (§10): its target is the v2 operation's entity
argument, or its connection, and its op is the v3 id. `docs/plan-v3.md` slice 39 holds the
table."""

from collections.abc import Mapping
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import Call


@dataclass(frozen=True, slots=True)
class OnEntity:
    """A v2 operation whose argument `entity` named its entity; the other arguments stay."""

    op: str
    entity: str


ON_ENTITY: Mapping[str, OnEntity] = {
    "weather.refresh": OnEntity("weather.forecast.refresh", "forecast"),
    "tapo.set_light": OnEntity("tapo.light.set", "light"),
    "tapo.toggle": OnEntity("tapo.light.toggle", "light"),
    "automation.run": OnEntity("automation.automation.run", "automation"),
    "automation.enable": OnEntity("automation.automation.enable", "automation"),
    "tv.power": OnEntity("media.tv.power", "tv"),
    "tv.open": OnEntity("media.tv.open", "tv"),
    "tv.remote": OnEntity("media.tv.remote", "tv"),
    "tv.toast": OnEntity("media.tv.toast", "tv"),
    "audio.set_output": OnEntity("media.audio_output.set_output", "output"),
    "audio.set_volume": OnEntity("media.audio_output.set_volume", "output"),
    "audio.connect": OnEntity("media.audio_output.connect", "output"),
    "pipewire.scan_bluetooth": OnEntity("pipewire.bluetooth.scan", "bluetooth"),
    "pipewire.add_bluetooth": OnEntity("pipewire.bluetooth.add", "bluetooth"),
    "jellyfin.set_played": OnEntity("jellyfin.library.set_played", "source"),
    "spotify.save": OnEntity("spotify.library.save", "source"),
    "spotify.add_to_queue": OnEntity("spotify.player.add_to_queue", "player"),
    "spotify.activate": OnEntity("spotify.player.activate", "player"),
    "spotify.queue": OnEntity("spotify.player.queue", "player"),
    "media.play": OnEntity("media.player.play", "player"),
    "media.control": OnEntity("media.player.control", "player"),
    "media.seek": OnEntity("media.player.seek", "player"),
    "media.volume": OnEntity("media.player.volume", "player"),
    "media.select_track": OnEntity("media.player.select_track", "player"),
    "media.shuffle": OnEntity("media.player.shuffle", "player"),
    "media.repeat": OnEntity("media.player.repeat", "player"),
    "media.browse": OnEntity("media.library.browse", "source"),
    "media.search": OnEntity("media.library.search", "source"),
    "media.detail": OnEntity("media.library.detail", "source"),
    "media.home": OnEntity("media.library.home", "source"),
}

# v2 operations that keep their id and act on their plugin's connection. A `connection`
# argument named it when the plugin may have several.
ON_CONNECTION = frozenset(
    {
        "k8s.refresh",
        "k8s.cpu_by_namespace",
        "k8s.memory_by_namespace",
        "k8s.unhealthy_pods",
        "k8s.query_prometheus",
        "news.refresh",
        "notify.push",
    }
)

# Setup actions now, and a setup action is no step (§4.3).
SETUP_ACTIONS: Mapping[str, str] = {
    "lgtv.renew_devmode": "the connection's daily job renews Developer Mode",
}

# v2 refused them as steps too; v3's operation asks the person to confirm (§7.3).
CONFIRMED: Mapping[str, str] = {
    "automation.save": "automation.save",
    "automation.delete": "automation.automation.delete",
}

# v2's screens were its `screen` connection's; v3's are the media connection's.
_V2_SCREENS = "screen."
_SCREENS = "media."


@dataclass(frozen=True, slots=True)
class Dropped:
    """A step v3 has no place for, on purpose."""

    op: str
    reason: str


@dataclass(frozen=True, slots=True)
class Unmapped:
    """A step the import cannot turn into a call: the person must decide."""

    op: str
    reason: str


type Mapped = Call | Dropped | Unmapped


def entity_id(v2_id: str) -> str:
    if v2_id.startswith(_V2_SCREENS):
        return _SCREENS + v2_id.removeprefix(_V2_SCREENS)
    return v2_id


class Steps:
    """`connections`: each connection's plugin, by connection id, those the import adds
    included."""

    def __init__(self, connections: Mapping[str, str]) -> None:
        self._connections = connections

    def call(self, op: str, args: Mapping[str, JsonValue]) -> Mapped:
        rest = dict(args)
        if op in SETUP_ACTIONS:
            return Dropped(op, f"it is a setup action now: {SETUP_ACTIONS[op]}")
        if op in CONFIRMED:
            return Unmapped(op, f"v3's {CONFIRMED[op]} asks the person to confirm: no step may")
        if op == "screen.watch":
            return self._watch(rest)
        on_entity = ON_ENTITY.get(op)
        if on_entity is not None:
            target = rest.pop(on_entity.entity, None)
            if not isinstance(target, str):
                return Unmapped(op, f"its argument {on_entity.entity!r} names no entity")
            return Call(target=entity_id(target), op=on_entity.op, args=rest)
        if op in ON_CONNECTION:
            return self._on_connection(op, rest)
        return Unmapped(op, "no v3 operation takes its place")

    def _watch(self, args: dict[str, JsonValue]) -> Mapped:
        player = args.get("player")
        camera = args.get("video")
        if not isinstance(player, str) or not isinstance(camera, str):
            return Unmapped("screen.watch", "it names no player and camera")
        return Call(target=entity_id(player), op="media.player.play", args={"item": camera})

    def _on_connection(self, op: str, args: dict[str, JsonValue]) -> Mapped:
        named = args.pop("connection", None)
        if isinstance(named, str):
            return Call(target=named, op=op, args=args)
        plugin = op.partition(".")[0]
        found = [id for id, of in self._connections.items() if of == plugin]
        if len(found) != 1:
            return Unmapped(op, f"it names no connection, and there are {len(found)} of {plugin}")
        return Call(target=found[0], op=op, args=args)
