"""The `audio_output` contract: where a machine's sound goes (speakers, a headset)."""

from typing import Annotated

from pydantic import Field

from shelter_core.contract import Contract
from shelter_core.entities import EntityType, Option, Ref
from shelter_core.operations import action
from shelter_core.values import Percent, with_volume


class AudioOutput(EntityType, contract=True, capabilities={"volume", "mute", "connect"}):
    """Speakers or a headset. `connect`: reached over Bluetooth. Options: `connections`
    (e.g. wired, bluetooth) and `players` (media players whose sound goes through it)."""

    active: bool = Field(description="The sound goes here now")
    connected: bool = Field(description="Reachable now: Bluetooth connected, or cable present")
    connection: str | None = Field(
        default=None, description="Which of the output's connections is in use, e.g. wired"
    )
    volume: Percent | None = None
    muted: bool | None = None

    def describe(self) -> str:
        if self.active:
            parts = ["in use (the sound plays here)"]
        else:
            parts = ["connected" if self.connected else "not connected"]
        if self.connection:
            parts.append(f"via {self.connection}")
        return ", ".join(with_volume(parts, self.volume, self.muted))


class Output(Contract, namespace="audio", entity_type=AudioOutput):
    @action(
        "Send the sound (e.g. Spotify on the PC) to an output: speakers or a headset. "
        "Everything playing moves there. A Bluetooth output is connected first. For an output "
        "with several connections (the speakers: wired or bluetooth), `connection` picks one; "
        "without it, the one used last.",
        guests=True,
        timeout=40,
    )
    async def set_output(
        self,
        output: Ref[AudioOutput],
        connection: Annotated[str, Option("connections")] | None = None,
    ) -> None: ...

    @action(
        "Set an output's own volume (0-100) and/or mute it. Only the given fields change.",
        guests=True,
    )
    async def set_volume(
        self, output: Ref[AudioOutput], level: Percent | None = None, muted: bool | None = None
    ) -> None: ...

    @action(
        "Connect or disconnect a Bluetooth output (a headset, the speakers) without moving "
        "the sound to it.",
        guests=True,
        timeout=30,
    )
    async def connect(self, output: Ref[AudioOutput], connected: bool) -> None: ...
