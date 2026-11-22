"""A screen player's live record: which TV it is, which client shows it, what it plays."""

import asyncio
from dataclasses import dataclass, field

from shelter_core import ChannelClient
from shelter_core.media import PlayerProfile, PlayState, Stream, StreamRequest

from shelter.screen.messages import Hello
from shelter.screen.profiles import PROFILES


@dataclass(slots=True, eq=False)
class Player:
    local_id: str
    name: str
    tv: str | None  # the TV's entity; None: a client's own screen (a web client, `allow_any`)
    client: ChannelClient | None = None
    hello: Hello = field(default_factory=Hello)
    connected: asyncio.Event = field(default_factory=asyncio.Event)
    stream: Stream | None = None
    request: StreamRequest | None = None
    left: int = 0  # how often its client went: a later removal knows it came back since

    @property
    def web(self) -> bool:
        return self.tv is None and self.hello.kind == "web"

    @property
    def profile(self) -> PlayerProfile:
        return PROFILES[self.hello.profile]


@dataclass(frozen=True, slots=True)
class Progress:
    """A report for the item's source."""

    item: str
    position: float
    state: PlayState
    session: str | None
