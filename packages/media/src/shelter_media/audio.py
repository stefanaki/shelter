"""An audio output: where a machine's sound goes (speakers, a headset)."""

from abc import abstractmethod
from typing import Annotated

from pydantic import Field
from shelter_core import Entity, OneOf, Percent, State, Value, action
from typing_extensions import TypeVar


class AudioOutputFeatures(Value):
    """What an output can do. A value of its own, so it stays out of the state's summary."""

    bluetooth: bool = Field(default=False, description="Reached over Bluetooth: it takes connect")


class AudioOutputState(State):
    active: bool = Field(description="The sound goes here now")
    connected: bool = Field(description="Reachable now: Bluetooth connected, or cable present")
    connection: str | None = Field(
        default=None, description="Which of the output's connections is in use, e.g. wired"
    )
    connections: tuple[str, ...] = Field(
        default=(), description="The ways it is reached, e.g. wired, bluetooth, screen"
    )
    volume: Percent | None = Field(default=None, description="None: no volume to set")
    muted: bool | None = Field(default=None, description="None: no mute")
    features: AudioOutputFeatures = AudioOutputFeatures()
    players: tuple[str, ...] = Field(
        default=(), description="The media players whose sound goes through it"
    )


# A default, so the interface named alone (`hub.get(AudioOutput, …)`) has its own state model.
AudioOutputS = TypeVar("AudioOutputS", bound=AudioOutputState, default=AudioOutputState)


class AudioOutput(Entity[AudioOutputS]):
    @action(
        "Send the sound (e.g. Spotify on the PC) to an output: speakers, a headset or a TV. "
        "Everything playing moves there. A Bluetooth output is connected first; a TV is "
        "turned on. For an output with several connections (the speakers: wired or "
        "bluetooth), `connection` picks one; without it, the one used last.",
        guests=True,
        timeout=120,
    )
    @abstractmethod
    async def set_output(
        self, connection: Annotated[str, OneOf("connections")] | None = None
    ) -> None: ...

    @action(
        "Set an output's own volume (0-100) and/or mute it. Only the given fields change.",
        guests=True,
    )
    @abstractmethod
    async def set_volume(self, level: Percent | None = None, muted: bool | None = None) -> None: ...

    @action(
        "Connect or disconnect a Bluetooth output (a headset, the speakers) without moving "
        "the sound to it.",
        guests=True,
        timeout=30,
    )
    @abstractmethod
    async def connect(self, connected: bool) -> None: ...
