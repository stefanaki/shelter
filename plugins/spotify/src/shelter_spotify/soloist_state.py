"""What Soloist reports: its events, and a player's state as of the last one."""

import time
from dataclasses import dataclass, replace

from pydantic import BaseModel, ConfigDict

PLAYING = ("playing", "buffering")


class Dto(BaseModel):
    model_config = ConfigDict(frozen=True)


class Identity(Dto):
    name: str = ""


class Cover(Dto):
    url: str = ""
    size: str | None = None


class VisualIdentity(Dto):
    cover: list[Cover] | None = None


class PlaybackInfo(Dto):
    duration_ms: float | None = None


class Creator(Dto):
    entity: "Item | None" = None


class Parent(Dto):
    entity: "Item | None" = None


class Decorations(Dto):
    identity: Identity | None = None
    creators: list[Creator] | None = None
    visual_identity: VisualIdentity | None = None
    parent: Parent | None = None
    playback: PlaybackInfo | None = None


class Item(Dto):
    """A track, an episode, or what one belongs to, as Soloist describes it."""

    uri: str = ""
    entity_type: str | None = None
    decorations: Decorations | None = None

    @property
    def name(self) -> str:
        d = self.decorations
        return d.identity.name if d and d.identity else ""

    @property
    def creators(self) -> str:
        d = self.decorations
        names = [c.entity.name for c in (d.creators if d and d.creators else ()) if c.entity]
        return ", ".join(n for n in names if n)

    @property
    def parent(self) -> "Item | None":
        d = self.decorations
        return d.parent.entity if d and d.parent else None

    @property
    def cover(self) -> str | None:
        """A cover URL, about 300 px ("default") if there is one; else its parent's."""
        d = self.decorations
        covers = d.visual_identity.cover if d and d.visual_identity else None
        found = [c for c in covers or () if c.url]
        if not found:
            parent = self.parent
            return parent.cover if parent else None
        return next((c for c in found if c.size == "default"), found[0]).url

    @property
    def duration(self) -> float | None:
        d = self.decorations
        ms = d.playback.duration_ms if d and d.playback else None
        return ms / 1000 if ms else None


class Position(Dto):
    position_ms: float = 0.0
    timestamp_ms: float | None = None
    speed: float = 0.0


class Options(Dto):
    shuffle: bool = False
    repeat: str = "off"


NO_OPTIONS = Options()


class QueueEntry(Dto):
    source: str = ""  # context, queue or autoplay
    item: Item | None = None


class Event(Dto):
    """Any message from Soloist; each kind sets some of the fields."""

    type: str
    command: str | None = None
    message: str | None = None
    logged_in: bool | None = None
    is_active: bool | None = None
    device_name: str | None = None
    status: str | None = None
    item: Item | None = None
    context: Item | None = None
    position: Position | None = None
    volume: float | None = None
    options: Options | None = None
    upcoming: list[QueueEntry] | None = None  # queue_changed: from the next to play on


@dataclass(frozen=True, slots=True)
class SoloistState:
    """What a Soloist reports, as of its last event."""

    connected: bool = False
    logged_in: bool | None = None  # None: not heard yet
    is_active: bool = False
    device_name: str = ""
    status: str = "idle"  # idle | playing | paused | buffering
    item: Item | None = None
    context: str | None = None  # the context's URI
    position_ms: float = 0.0
    timestamp_ms: float = 0.0
    speed: float = 0.0
    volume: int | None = None
    options: Options = NO_OPTIONS

    def apply(self, event: Event) -> "SoloistState | None":
        """The state after a state event; None for any other event."""
        match event.type:
            case "auth_state" | "device_changed":
                return replace(
                    self,
                    logged_in=self.logged_in if event.logged_in is None else event.logged_in,
                    is_active=self.is_active if event.is_active is None else event.is_active,
                    device_name=event.device_name or self.device_name,
                )
            case "playback_state":
                return replace(
                    self._at(event.position),
                    status=event.status or "idle",
                    item=_some(event.item),
                    context=_uri(event.context),
                    volume=_volume(event.volume, self.volume),
                    is_active=self.is_active if event.is_active is None else event.is_active,
                    options=event.options or NO_OPTIONS,
                    logged_in=True if self.logged_in is None else self.logged_in,
                )
            case "track_changed":
                return replace(self, item=_some(event.item))
            case "context_changed":
                return replace(self, context=_uri(event.context))
            case "playback_changed":
                return replace(self, status=event.status or self.status)
            case "volume_changed":
                return replace(self, volume=_volume(event.volume, self.volume))
            case "options_changed":
                return replace(self, options=event.options or NO_OPTIONS)
            case "position_sync":
                return self._at(event.position)
            case _:
                return None

    def _at(self, position: Position | None) -> "SoloistState":
        p = position or Position()
        stamp = p.timestamp_ms if p.timestamp_ms is not None else time.time() * 1000
        return replace(self, position_ms=p.position_ms, timestamp_ms=stamp, speed=p.speed)

    def position_now(self, now: float | None = None) -> float:
        """Seconds into the item at `now` (unix seconds)."""
        now_ms = (time.time() if now is None else now) * 1000
        moved = (now_ms - self.timestamp_ms) * self.speed if self.speed else 0.0
        return max(0.0, (self.position_ms + moved) / 1000)

    @property
    def sounding(self) -> bool:
        """Playing or about to (buffering), whether or not this device is the active one."""
        return self.status in PLAYING

    @property
    def playing(self) -> bool:
        """This device is the active one and plays."""
        return self.is_active and self.sounding

    @property
    def item_uri(self) -> str | None:
        return self.item.uri if self.item and self.item.uri else None


def _some(item: Item | None) -> Item | None:
    return item if item and item.uri else None


def _uri(item: Item | None) -> str | None:
    return item.uri if item and item.uri else None


def _volume(value: float | None, old: int | None) -> int | None:
    return old if value is None else max(0, min(100, round(value)))
