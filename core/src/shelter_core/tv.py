"""The `tv` contract: a TV the hub turns on, switches and drives with its remote."""

import typing
from typing import Annotated, Literal

from pydantic import Field

from shelter_core.contract import Contract
from shelter_core.entities import EntityType, Option, Ref
from shelter_core.operations import action
from shelter_core.values import Percent, Value, with_volume


class TvApp(Value):
    id: str
    name: str


class TvInput(Value):
    id: str = Field(description="e.g. HDMI_1")
    name: str
    connected: bool = Field(description="Something is plugged in")


class Television(
    EntityType,
    contract=True,
    name="tv",
    capabilities={
        "power",
        "wake",
        "volume",
        "mute",
        "media",
        "remote",
        "input",
        "channels",
        "app_launch",
        "toast",
    },
):
    """A TV. Options: `apps` and `inputs`, the ids `tv.open` takes."""

    on: bool
    app: str | None = None
    app_name: str | None = None
    volume: Percent | None = None
    muted: bool | None = None
    sound_output: str | None = None
    apps: tuple[TvApp, ...] = ()
    inputs: tuple[TvInput, ...] = ()
    input: str | None = Field(default=None, description="Input on screen, if any")
    address: str | None = Field(
        default=None,
        description="The TV on the network (host name or IP): the Shelter app connecting "
        "from there is this TV's screen player",
    )
    devmode_hours_left: float | None = None

    def describe(self) -> str:
        if not self.on:
            return "off"
        parts = ["on"]
        if shown := self.app_name or self.app:
            parts.append(f"showing {shown}")
        return ", ".join(with_volume(parts, self.volume, self.muted))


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


class Tv(Contract, namespace="tv", entity_type=Television):
    @action("Turn the TV on (wakes it from standby) or off.", timeout=60)
    async def power(self, tv: Ref[Television], on: bool) -> None: ...

    @action(
        "Put an app (`app`) or an external input such as an HDMI port (`input`) on the TV. "
        "Give exactly one.",
        timeout=30,
    )
    async def open(
        self,
        tv: Ref[Television],
        app: Annotated[str, Option("apps")] | None = None,
        input: Annotated[str, Option("inputs")] | None = None,
    ) -> None: ...

    @action(
        "Use the TV's remote on whatever is on screen. `command`: volume_up / volume_down (one "
        "notch), mute / unmute, channel_up / channel_down; playback (play, pause, stop, rewind, "
        "fast_forward, subtitles, audio_track); navigation (up, down, left, right, ok, back, "
        "exit, home, settings, source: the list of inputs, info, guide, recent: recent apps); "
        "the color keys (red, green, yellow, blue); digits 0-9. Or set the volume with `volume` "
        "(0-100) instead of a command."
    )
    async def remote(
        self, tv: Ref[Television], command: Command | None = None, volume: Percent | None = None
    ) -> None: ...

    @action("Show a short notification message on the TV screen.")
    async def toast(self, tv: Ref[Television], message: Message) -> None: ...
