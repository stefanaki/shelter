from typing import Annotated, Protocol

from pydantic import Field
from shelter_core import Caller, Entity, OneOf, Percent, State, action
from shelter_media import Feed, Stream, StreamRequest, StreamSource
from shelter_media.audio import AudioOutput, AudioOutputState

from shelter_pipewire.bluetooth import BluetoothDevice, PairedDevice
from shelter_pipewire.commands import COMMAND_TIMEOUT
from shelter_pipewire.settings import BT_ADDRESS, OutputSettings

MAX_SCAN_SECONDS = 30
SCAN_LIMIT_SECONDS = MAX_SCAN_SECONDS + 15.0  # and reading what BlueZ knows
ADD_LIMIT_SECONDS = 90.0  # finding it again, pairing, then connecting
FORGET_LIMIT_SECONDS = 3 * COMMAND_TIMEOUT  # remove, then info and the device list


class Sound(Protocol):
    """The connection's side of an output's operations: a switch moves the sound away from
    every other output, so one lock covers them all."""

    async def switch(self, output: "Output", connection: str | None, caller: Caller) -> None: ...

    async def set_volume(
        self, output: "Output", level: Percent | None, muted: bool | None
    ) -> None: ...

    async def set_connected(self, output: "Output", connected: bool) -> None: ...


class Output(AudioOutput[AudioOutputState]):
    def __init__(self, settings: OutputSettings, sound: Sound) -> None:
        super().__init__(settings.id, name=settings.name, guests=True)
        self.settings = settings
        self._sound = sound

    async def set_output(
        self,
        connection: Annotated[str, OneOf("connections")] | None = None,
        *,
        caller: Caller,
    ) -> None:
        await self._sound.switch(self, connection, caller)

    async def set_volume(self, level: Percent | None = None, muted: bool | None = None) -> None:
        await self._sound.set_volume(self, level, muted)

    async def connect(self, connected: bool) -> None:
        await self._sound.set_connected(self, connected)


class ScreenOutput(Output, StreamSource[AudioOutputState]):
    """An output with a screen: the sound of its null sink is a stream the screen plays."""

    async def stream(self, request: StreamRequest) -> Stream:
        assert self.settings.null_sink is not None
        return Feed.sound(f"{self.settings.null_sink}.monitor")


class BluetoothState(State):
    scanning: bool = False
    devices: list[BluetoothDevice] = Field(
        default_factory=list[BluetoothDevice],
        description="The audio devices to add as outputs, from the last scan",
    )
    paired: list[PairedDevice] = Field(
        default_factory=list[PairedDevice],
        description="The audio devices paired with the machine: its Bluetooth outputs first",
    )


class Adding(Protocol):
    """The connection's side of adding a Bluetooth device as an output."""

    async def scan_bluetooth(self, seconds: int) -> None: ...

    async def add_bluetooth(self, address: str, name: str | None) -> None: ...

    async def forget_bluetooth(self, address: str) -> None: ...


class Bluetooth(Entity[BluetoothState]):
    def __init__(self, local_id: str, adding: Adding) -> None:
        super().__init__(local_id, name="Bluetooth")
        self._adding = adding

    @action(
        "Look for Bluetooth audio devices in range; they show in this entity's devices.",
        agent=False,
        timeout=SCAN_LIMIT_SECONDS,
    )
    async def scan(self, seconds: Annotated[int, Field(ge=3, le=MAX_SCAN_SECONDS)] = 10) -> None:
        await self._adding.scan_bluetooth(seconds)

    @action(
        "Pair a Bluetooth audio device and add it as an output.",
        agent=False,
        timeout=ADD_LIMIT_SECONDS,
    )
    async def add(
        self,
        address: Annotated[str, Field(pattern=BT_ADDRESS)],
        name: Annotated[str, Field(min_length=1, max_length=64)] | None = None,
    ) -> None:
        await self._adding.add_bluetooth(address, name)

    @action(
        "Unpair a Bluetooth audio device. An output that has no other way in goes with it; "
        "one a cable or a screen reaches keeps that way in.",
        agent=False,
        confirm=True,
        timeout=FORGET_LIMIT_SECONDS,
    )
    async def forget(self, address: Annotated[str, Field(pattern=BT_ADDRESS)]) -> None:
        await self._adding.forget_bluetooth(address)
