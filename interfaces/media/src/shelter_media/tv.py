"""A TV that the hub turns on, switches and drives with its remote."""

import typing
from abc import abstractmethod
from typing import Annotated, Literal, cast

from pydantic import Field, TypeAdapter, model_validator
from shelter_core import Entity, OneOf, Percent, State, Value, action


class TvApp(Value):
    id: str
    name: str


class TvInput(Value):
    id: str = Field(description="e.g. HDMI_1")
    name: str
    connected: bool = Field(description="Something is plugged in")


_APPS = TypeAdapter(tuple[TvApp, ...])
_INPUTS = TypeAdapter(tuple[TvInput, ...])


class TvState(State):
    on: bool
    app: str | None = None
    app_name: str | None = None
    volume: Percent | None = Field(default=None, description="None: no volume to set")
    muted: bool | None = Field(default=None, description="None: no mute")
    sound_output: str | None = None
    apps: tuple[TvApp, ...] = ()
    inputs: tuple[TvInput, ...] = ()
    app_ids: tuple[str, ...] = Field(
        default=(), description="The ids of `apps`: the apps `open` takes"
    )
    input_ids: tuple[str, ...] = Field(
        default=(), description="The ids of `inputs`: the inputs `open` takes"
    )
    input: str | None = Field(default=None, description="Input on screen, if any")
    address: str | None = Field(
        default=None,
        description="The TV on the network (host name or IP): the Shelter app connecting "
        "from there is this TV's screen player",
    )

    # `OneOf` takes a list of strings, so the ids are fields of their own. They follow
    # `apps` and `inputs`, so a merge of either keeps them right.
    @model_validator(mode="before")
    @classmethod
    def _ids_of_apps_and_inputs(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data
        fields = cast(dict[str, object], data)
        apps = _APPS.validate_python(fields.get("apps", ()))
        inputs = _INPUTS.validate_python(fields.get("inputs", ()))
        return {
            **fields,
            "apps": apps,
            "inputs": inputs,
            "app_ids": tuple(app.id for app in apps),
            "input_ids": tuple(found.id for found in inputs),
        }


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


class Tv[S: TvState](Entity[S]):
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
        app: Annotated[str, OneOf("app_ids")] | None = None,
        input: Annotated[str, OneOf("input_ids")] | None = None,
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
