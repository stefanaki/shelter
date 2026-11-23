"""The audio outputs of the machine the hub runs on: PipeWire sinks and Bluetooth devices,
as `audio_output` entities.

An output is reached over a cable (a sink that is always there), over Bluetooth (a device
to connect first; its sink appears once it is), or both. Switching to an output makes its
sink the default and moves everything that plays there. State comes from polling, and
from `pactl subscribe` soon after the sound system changes.

Owners add a Bluetooth device from the plugin's page: a scan lists the audio devices in
range on the `bluetooth` entity, and adding one pairs it and saves it as an output.
"""

import asyncio
import contextlib
from collections.abc import Sequence
from typing import Annotated

from pydantic import Field, TypeAdapter, ValidationError
from shelter_core import (
    Connection,
    InvalidArguments,
    OperationFailed,
    Option,
    Page,
    Percent,
    Plugin,
    Ref,
    Scope,
    action,
    audio,
)
from shelter_core.audio import AudioOutput

from shelter_pipewire.bluetooth import Bluetooth, Pairing
from shelter_pipewire.commands import Subprocess
from shelter_pipewire.settings import (
    BLUETOOTH,
    BT_ADDRESS,
    OutputSettings,
    PipewireSettings,
    free_id,
)
from shelter_pipewire.sources import suggestions
from shelter_pipewire.state import in_use, sink_of, value_of
from shelter_pipewire.system import PactlSystem, Sink, pick

STORE_CONNECTIONS = "connections"  # output local id -> the connection used last
RECONNECT_SECONDS = 5.0  # before following sound changes again
SETTLE_SECONDS = 0.3  # changes come in bursts: one refresh per burst
SINK_WAIT_SECONDS = 15.0  # for a Bluetooth device's sink to appear after it connects
SINK_POLL_SECONDS = 0.25
REACH_SECONDS = 30.0  # once the lock is held; within audio.set_output's 40 s
BLUETOOTH_ID = "bluetooth"  # the entity and the page that add Bluetooth devices
MAX_SCAN_SECONDS = 30
SCAN_LIMIT_SECONDS = MAX_SCAN_SECONDS + 15.0  # and reading what BlueZ knows
ADD_LIMIT_SECONDS = 90.0  # finding it again, pairing, then connecting

_CONNECTIONS = TypeAdapter(dict[str, str])


class PipeWire(Connection[PipewireSettings], audio.Output):
    def __init__(self, scope: Scope, settings: PipewireSettings) -> None:
        super().__init__(scope, settings)
        self._audio = PactlSystem(Subprocess())
        self._outputs = {o.id: o for o in settings.outputs}
        self._lock = asyncio.Lock()  # switches move the default sink and every stream
        self._busy: set[str] = set()  # outputs being switched: refreshes leave them alone
        self._last: dict[str, str] = {}
        self._changed = asyncio.Event()
        self._pairing = Pairing(self._audio, lambda found: self.entities[BLUETOOTH_ID].set(found))

    async def start(self) -> None:
        await self._audio.sinks()  # fails the start when the sound system is not reachable
        self._last = await self._load_last()
        for out in self._outputs.values():
            self._add_output(out)
        self.entities.add(BLUETOOTH_ID, Bluetooth, "Bluetooth").set(Bluetooth())
        await self.refresh()
        self.every(self.settings.poll_seconds, self.refresh, now=False)
        self.spawn(self._follow())
        self.spawn(self._refresh_on_change())

    def _add_output(self, out: OutputSettings) -> None:
        self.entities.add(
            out.id,
            AudioOutput,
            out.name,
            capabilities=("volume", "mute", *(("connect",) if out.bluetooth else ())),
            options={"connections": out.connections, "players": self.settings.players},
            guests=True,
        )

    def pages(self) -> Sequence[Page]:
        return [Page(BLUETOOTH_ID, "Bluetooth", icon="bluetooth", entities=[BLUETOOTH_ID])]

    async def _load_last(self) -> dict[str, str]:
        stored = await self.store.get(STORE_CONNECTIONS)
        if stored is None:
            return {}
        try:
            return _CONNECTIONS.validate_python(stored)
        except ValidationError as err:
            self.log.warning("forgetting the connections used last, they do not read: %s", err)
            return {}

    # -- state --

    async def _follow(self) -> None:
        """If following stops (PipeWire restarted), start again a little later; polling
        covers the gap."""
        while True:
            try:
                async for _ in self._audio.changes():
                    self._changed.set()
            except OperationFailed as err:
                self.log.info("stopped following sound changes (%s); again soon", err)
            await asyncio.sleep(RECONNECT_SECONDS)

    async def _refresh_on_change(self) -> None:
        while True:
            await self._changed.wait()
            await asyncio.sleep(SETTLE_SECONDS)
            self._changed.clear()
            try:
                await self.refresh()
            except OperationFailed as err:
                self.log.info("refresh after a change failed: %s", err)

    async def refresh(self) -> None:
        """Read every output. If the sound system does not answer, they are offline."""
        outputs = list(self._outputs.values())
        try:
            sinks, default = await asyncio.gather(self._audio.sinks(), self._audio.default_sink())
        except OperationFailed:
            for out in outputs:
                self.entities[out.id].offline()
            raise
        bts = await asyncio.gather(*(self._bt_connected(out) for out in outputs))
        for out, bt in zip(outputs, bts, strict=True):
            if out.id not in self._busy:
                self.entities[out.id].set(value_of(out, sinks, default, bt))

    async def _bt_connected(self, out: OutputSettings) -> bool:
        if not out.bluetooth:
            return False
        try:
            return await self._audio.bt_connected(out.bluetooth)
        except OperationFailed:
            return False

    # -- operations --

    def _output(self, output: Ref[AudioOutput]) -> OutputSettings:
        return self._outputs[output.local_id]

    async def set_output(
        self,
        output: Ref[AudioOutput],
        connection: Annotated[str, Option("connections")] | None = None,
    ) -> None:
        out = self._output(output)
        if connection is None:
            last = self._last.get(out.id)
            connection = last if last in out.connections else out.connections[0]
        try:
            async with self._lock:
                self._busy.add(out.id)
                try:
                    sink = await self._reach_within(out, connection)
                    await self._audio.set_default(sink.name)
                    await self._audio.move_streams(sink.name)
                except OperationFailed as err:
                    raise OperationFailed(f"could not switch to {out.name}: {err}") from None
                finally:
                    self._busy.discard(out.id)
                if self._last.get(out.id) != connection:
                    self._last[out.id] = connection
                    await self.store.set(STORE_CONNECTIONS, dict(self._last))
        finally:
            # Also after a failure: `_reach` may have shown the output as disconnected.
            with contextlib.suppress(OperationFailed):
                await self.refresh()

    async def _reach_within(self, out: OutputSettings, connection: str) -> Sink:
        try:
            async with asyncio.timeout(REACH_SECONDS):
                return await self._reach(out, connection)
        except TimeoutError:
            raise OperationFailed("it took too long to connect") from None

    async def _reach(self, out: OutputSettings, connection: str) -> Sink:
        """Connect or disconnect what this connection needs; its sink."""
        if connection == BLUETOOTH:
            assert out.bluetooth
            if not await self._bt_connected(out):
                self.entities[out.id].update(connected=False, active=False)
                await self._connect(out.bluetooth)
            await self._wait_sink(out.bluetooth)
            try:
                await self._audio.bt_music_profile(out.bluetooth)
            except OperationFailed as err:  # music may still play, in lower quality
                self.log.warning("%s: could not select the music profile: %s", out.name, err)
            return await self._wait_sink(out.bluetooth)
        # Wired. The speakers listen to Bluetooth while it is connected, so let go of it.
        if out.bluetooth and await self._bt_connected(out):
            await self._audio.bt_disconnect(out.bluetooth)
        sink = pick(await self._audio.sinks(), name=out.sink)
        if sink is None:
            raise OperationFailed(f"its wired output {out.sink} is missing")
        return sink

    async def _connect(self, address: str) -> None:
        try:
            await self._audio.bt_connect(address)
        except OperationFailed as err:
            raise OperationFailed(
                f"it did not connect over Bluetooth; is it on and nearby? ({err})"
            ) from None

    async def _wait_sink(self, address: str) -> Sink:
        try:
            async with asyncio.timeout(SINK_WAIT_SECONDS):
                while (sink := pick(await self._audio.sinks(), address=address)) is None:  # noqa: ASYNC110
                    await asyncio.sleep(SINK_POLL_SECONDS)
                return sink
        except TimeoutError:
            raise OperationFailed("it connected, but no sound output appeared for it") from None

    async def set_volume(
        self, output: Ref[AudioOutput], level: Percent | None = None, muted: bool | None = None
    ) -> None:
        out = self._output(output)
        bt = await self._bt_connected(out)
        sink = sink_of(out, in_use(out, bt), await self._audio.sinks())
        if sink is None:
            raise OperationFailed(f"{out.name} is not connected")
        try:
            await self._audio.set_volume(sink.name, level, muted)
        except OperationFailed as err:
            raise OperationFailed(f"could not change {out.name}: {err}") from None
        with contextlib.suppress(OperationFailed):  # the change is made; polling catches up
            await self.refresh()

    async def connect(self, output: Ref[AudioOutput], connected: bool) -> None:
        await self._set_connected(self._output(output), connected)

    async def _set_connected(self, out: OutputSettings, connected: bool) -> None:
        if not out.bluetooth:
            raise InvalidArguments(f"{out.name} has no Bluetooth")
        try:
            async with self._lock:  # not in the middle of a switch
                if connected:
                    await self._connect(out.bluetooth)
                else:
                    await self._audio.bt_disconnect(out.bluetooth)
        except OperationFailed as err:
            raise OperationFailed(f"{out.name}: {err}") from None
        with contextlib.suppress(OperationFailed):
            await self.refresh()

    @action(
        "Look for Bluetooth audio devices in range; they show on the bluetooth entity.",
        agent=False,
        timeout=SCAN_LIMIT_SECONDS,
    )
    async def scan_bluetooth(
        self,
        bluetooth: Ref[Bluetooth],
        seconds: Annotated[int, Field(ge=3, le=MAX_SCAN_SECONDS)] = 10,
    ) -> None:
        added = (o.bluetooth for o in self._outputs.values() if o.bluetooth)
        await self._pairing.scan(seconds, added)

    @action(
        "Pair a Bluetooth audio device and add it as an output.",
        agent=False,
        timeout=ADD_LIMIT_SECONDS,
    )
    async def add_bluetooth(
        self,
        bluetooth: Ref[Bluetooth],
        address: Annotated[str, Field(pattern=BT_ADDRESS)],
        name: Annotated[str, Field(min_length=1, max_length=64)] | None = None,
    ) -> None:
        address = address.upper()
        if same := next((o for o in self._outputs.values() if o.bluetooth == address), None):
            raise InvalidArguments(f"{same.name} is that device already")
        try:
            found = await self._pairing.pair(address)
        except OperationFailed as err:
            raise OperationFailed(f"could not pair: {err}") from None
        out = OutputSettings(
            id=free_id(name or found, {*self._outputs, BLUETOOTH_ID}),
            name=name or found,
            bluetooth=address,
        )
        outputs = [o.model_dump(exclude_none=True) for o in (*self._outputs.values(), out)]
        await self.save_settings(outputs=outputs)
        self._outputs[out.id] = out
        self._add_output(out)
        self._pairing.forget(address)
        # Paired and saved: if it does not connect now, its card offers to.
        with contextlib.suppress(OperationFailed):
            await self._set_connected(out, connected=True)
        with contextlib.suppress(OperationFailed):
            await self.refresh()


PLUGIN = Plugin(
    "pipewire",
    "PipeWire audio",
    PipeWire,
    types=[Bluetooth],
    suggest=suggestions(lambda: PactlSystem(Subprocess())),
    guidance=(
        "Audio outputs (audio_output) are where the hub machine's sound goes, including "
        "Spotify on the PC. 'Play it on my headset' means audio.set_output on the headset; "
        "music keeps playing. Speakers may have two connections: wired (cable) and "
        "bluetooth. Turning a headset on is up to the person: if it does not connect, ask "
        "them to switch it on."
    ),
)
