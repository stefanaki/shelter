import asyncio
from dataclasses import dataclass, field

from shelter_core import ChannelClient
from shelter_media import PlayerProfile, PlayState, StreamRequest

from shelter_media_plugin.screen.messages import FileStream, LiveStream, ScreenHello
from shelter_media_plugin.screen.profiles import PROFILES


@dataclass(frozen=True, slots=True)
class Loaded:
    """What a screen was told to play, from the stream source `source`. `request`: what the
    source made a file from; None for a live picture."""

    source: str
    stream: FileStream | LiveStream
    request: StreamRequest | None


@dataclass(slots=True, eq=False)
class Screen:
    local_id: str
    name: str
    tv: str | None  # the TV's entity; None: a client's own screen (web, `allow_any_screen`)
    client: ChannelClient | None = None
    hello: ScreenHello = field(default_factory=ScreenHello)
    connected: asyncio.Event = field(default_factory=asyncio.Event)
    loaded: Loaded | None = None
    left: int = 0  # how often its client went: a later removal knows it came back since
    owner: str | None = None  # the web client's id: its screen is kept for that client only
    guests: bool = True  # False for an owner's web browser, so guests cannot control it

    @property
    def web(self) -> bool:
        return self.tv is None and self.hello.kind == "web"

    @property
    def profile(self) -> PlayerProfile:
        return PROFILES[self.hello.profile]


@dataclass(frozen=True, slots=True)
class Progress:
    """A report for the library `source` of `item`."""

    source: str
    item: str
    position: float
    state: PlayState
    session: str | None
