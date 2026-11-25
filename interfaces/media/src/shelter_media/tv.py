"""A TV that the hub turns on, switches and drives with its remote."""

import typing
from abc import abstractmethod
from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Entity, OneOf, Percent, State, Value, action
from typing_extensions import TypeVar


class TvApp(Value):
    id: str
    name: str


class TvInput(Value):
    id: str = Field(description="e.g. HDMI_1")
    name: str
    connected: bool = Field(description="Something is plugged in")


class TvState(State):
    on: bool
    app: str | None = None
    app_name: str | None = None
    volume: Percent | None = Field(default=None, description="None: no volume to set")
    muted: bool | None = Field(default=None, description="None: no mute")
    sound_output: str | None = None
    apps: tuple[TvApp, ...] = ()
    inputs: tuple[TvInput, ...] = ()
    input: str | None = Field(default=None, description="Input on screen, if any")
    address: str | None = Field(
        default=None,
        description="The TV on the network (host name or IP): the Shelter app connecting "
        "from there is this TV's screen player",
    )


Command = Literal[
    # volume, sound, channels
    "volume_up", "volume_down", "mute", "unmute", "channel_up", "channel_down",
    # playback in the app on screen
    "play", "pause", "stop", "rewind", "fast_forward", "subtitles", "audio_track",
    # navigation
    "up", "down", "left", "right", "ok", "back", "exit", "home", "settings", "source",
    "info", "guide", "recent",
    # color keys and digits
    "red", "green", "yellow", "blue",
    "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
]  # fmt: skip
COMMANDS: tuple[str, ...] = typing.get_args(Command)

Message = Annotated[str, Field(min_length=1, max_length=200)]


# A default, so the interface named alone (`hub.get(Tv, …)`) has its own state model.
TvS = TypeVar("TvS", bound=TvState, default=TvState)


class Tv(Entity[TvS]):
    @action("Turn the TV on (wakes it from standby) or off.", timeout=60)
    @abstractmethod
    async def power(self, on: bool) -> None: ...

    @action(
        "Put an app (`app`) or an external input such as an HDMI port (`input`) on the TV. "
        "Give exactly one.",
        timeout=30,
    )
    @abstractmethod
    async def open(
        self,
        app: Annotated[str, OneOf("apps")] | None = None,
        input: Annotated[str, OneOf("inputs")] | None = None,
    ) -> None: ...

    @action(
        "Use the TV's remote on whatever is on screen. `command`: volume_up / volume_down (one "
        "notch), mute / unmute, channel_up / channel_down; playback (play, pause, stop, rewind, "
        "fast_forward, subtitles, audio_track); navigation (up, down, left, right, ok, back, "
        "exit, home, settings, source: the list of inputs, info, guide, recent: recent apps); "
        "the color keys (red, green, yellow, blue); digits 0-9. Or set the volume with `volume` "
        "(0-100) instead of a command."
    )
    @abstractmethod
    async def remote(
        self, command: Command | None = None, volume: Percent | None = None
    ) -> None: ...

    @action("Show a short notification message on the TV screen.")
    @abstractmethod
    async def toast(self, message: Message) -> None: ...
