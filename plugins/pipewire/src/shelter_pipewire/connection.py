import asyncio
import contextlib

from pydantic import TypeAdapter, ValidationError
from shelter_core import (
    Caller,
    Change,
    Connection,
    ConnectionHost,
    InvalidArguments,
    OperationFailed,
    Percent,
    PermissionDenied,
)

from shelter_pipewire.bluetooth import (
    BluetoothDevice,
    PairedDevice,
    Pairing,
    by_name,
    known_audio,
)
from shelter_pipewire.commands import Commands, Subprocess
from shelter_pipewire.entities import Bluetooth, BluetoothState, Output, ScreenOutput
from shelter_pipewire.screens import Screens
from shelter_pipewire.settings import (
    BLUETOOTH,
    BLUETOOTH_ID,
    SCREEN,
    OutputSettings,
    PipewireSettings,
    free_id,
)
from shelter_pipewire.state import in_use, output_state, sink_of
from shelter_pipewire.system import PactlSystem, Sink, pick

STORE_CONNECTIONS = "connections"  # output local id -> the connection used last
RECONNECT_SECONDS = 5.0  # before following sound changes again
SETTLE_SECONDS = 0.3  # changes come in bursts: one refresh per burst
SINK_WAIT_SECONDS = 15.0  # for a Bluetooth device's sink to appear after it connects
SINK_POLL_SECONDS = 0.25
REACH_SECONDS = 30.0  # once the lock is held; set_output's own 120 s bound ends a slow screen

_CONNECTIONS = TypeAdapter(dict[str, str])

# An output's name when neither the person nor the device gives one.
UNNAMED = "Bluetooth audio"


class PipeWire(Connection[PipewireSettings]):
    def __init__(
        self, host: ConnectionHost[PipewireSettings], commands: Commands | None = None
    ) -> None:
        super().__init__(host)
        self._audio = PactlSystem(commands or Subprocess())
        self._outputs: dict[str, Output] = {}
        self._bluetooth = Bluetooth(BLUETOOTH_ID, self)
        self._pairing = Pairing(self._audio, self._show_found)
        self._found = BluetoothState()
        # A switch moves the default sink and every stream.
        self._lock = asyncio.Lock()
        # Outputs being switched: refreshes leave them alone.
        self._busy: set[str] = set()
        self._last: dict[str, str] = {}
        self._changed = asyncio.Event()
        self._screens = Screens(self.hub, self._audio, Caller("owner", self.id), self.log)
        self._switches = 0  # switches asked for: the last one wins
        self._wanted: tuple[str, str] | None = None  # the output and connection asked last

    async def start(self) -> None:
        # A second PipeWire connection on the same host would unload the first's null sinks.
        plugins = self.hub.catalog.plugins()
        active = next((p.connections for p in plugins if self.id in p.connections), ())
        if active[:1] != (self.id,):
            other = active[0] if active else "another"
            raise InvalidArguments(f"only one pipewire connection can run, and {other} is on")
        await self._audio.sinks()  # fails the start when the sound system is not reachable
        self._last = await self._load_last()
        for out in self.settings.outputs:
            self._add_output(out)
        self.add(self._bluetooth).state = self._found
        await self._show_paired()
        await self._screens.keep_null_sinks(self.settings.outputs, unload_others=True)
        await self.refresh()
        for screen in {out.screen for out in self.settings.outputs if out.screen}:
            self.hub.watch(self._screen_changed, entity=screen)
        self.every(self.settings.poll_seconds, self.refresh, now=False)
        self.spawn(self._follow())
        self.spawn(self._refresh_on_change())

    def _add_output(self, out: OutputSettings) -> Output:
        output = ScreenOutput(out, self) if out.screen else Output(out, self)
        self._outputs[out.id] = self.add(output)
        return output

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

    def _screen_changed(self, change: Change) -> None:
        self._changed.set()

    async def refresh(self) -> None:
        """Read every output. If the sound system does not answer, they are offline."""
        outputs = list(self._outputs.values())
        try:
            await self._screens.keep_null_sinks(self.settings.outputs, unload_others=False)
        except OperationFailed as err:  # the other outputs still read
            self.log.warning("could not load a null sink: %s", err)
        try:
            sinks, default = await asyncio.gather(self._audio.sinks(), self._audio.default_sink())
        except OperationFailed:
            for output in outputs:
                output.offline()
            raise
        bts = await asyncio.gather(*(self._bt_connected(o.settings) for o in outputs))
        for output, bt in zip(outputs, bts, strict=True):
            if output.local_id not in self._busy:
                output.state = output_state(
                    output.settings,
                    sinks,
                    default,
                    bt,
                    self.settings.players,
                    self._screens.state(output.settings),
                )

    async def _bt_connected(self, out: OutputSettings) -> bool:
        if not out.bluetooth:
            return False
        try:
            return await self._audio.bt_connected(out.bluetooth)
        except OperationFailed:
            return False

    # -- the outputs' operations --

    async def switch(self, output: Output, connection: str | None, caller: Caller) -> None:
        out = output.settings
        if connection is None:
            last = self._last.get(out.id)
            connection = last if last in out.connections else out.connections[0]
        self._switches += 1
        switch = self._switches
        self._wanted = (out.id, connection)
        try:
            if connection == SCREEN:
                # The screen plays first, so a screen that cannot leaves the sound where it is.
                await self._screens.keep_null_sinks(self.settings.outputs, unload_others=False)
                try:
                    await self._screens.play(output, caller)
                except (OperationFailed, PermissionDenied):
                    if switch == self._switches:  # nothing asked for wants this screen now
                        self._wanted = None
                    raise
            try:
                await self._move_sound(output, connection, switch)
            except (OperationFailed, asyncio.CancelledError):
                if connection == SCREEN and not self._screen_wanted_later(output, switch):
                    await self._screens.stop(output)
                raise
            keep = output if connection == SCREEN else None
            await self._screens.stop_others(self._outputs.values(), keep)
        finally:
            # Also after a failure: `_reach` may have shown the output as disconnected.
            with contextlib.suppress(OperationFailed):
                await self.refresh()

    def _screen_wanted_later(self, output: Output, switch: int) -> bool:
        """A switch after `switch` asked for this output's screen too: it keeps playing."""
        return switch != self._switches and self._wanted == (output.settings.id, SCREEN)

    async def _move_sound(self, output: Output, connection: str, switch: int) -> None:
        out = output.settings
        async with self._lock:
            if switch != self._switches:
                raise OperationFailed(
                    f"could not switch to {out.name}: a later switch took its place"
                )
            self._busy.add(out.id)
            try:
                sink = await self._reach_within(output, connection)
                await self._audio.set_default(sink.name)
                await self._audio.move_streams(sink.name)
            except OperationFailed as err:
                raise OperationFailed(f"could not switch to {out.name}: {err}") from None
            finally:
                self._busy.discard(out.id)
            if self._last.get(out.id) != connection:
                self._last[out.id] = connection
                await self.store.set(STORE_CONNECTIONS, dict(self._last))

    async def _reach_within(self, output: Output, connection: str) -> Sink:
        try:
            async with asyncio.timeout(REACH_SECONDS):
                return await self._reach(output, connection)
        except TimeoutError:
            raise OperationFailed("it took too long to connect") from None

    async def _reach(self, output: Output, connection: str) -> Sink:
        """Connect or disconnect what this connection needs; its sink."""
        out = output.settings
        if connection == SCREEN:
            await self._screens.keep_null_sinks(self.settings.outputs, unload_others=False)
            sink = pick(await self._audio.sinks(), name=out.null_sink)
            if sink is None:
                raise OperationFailed(f"its null sink {out.null_sink} is missing")
            return sink
        if connection == BLUETOOTH:
            assert out.bluetooth
            if not await self._bt_connected(out):
                output.update(connected=False, active=False)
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

    async def set_volume(self, output: Output, level: Percent | None, muted: bool | None) -> None:
        out = output.settings
        bt = await self._bt_connected(out)
        connection = in_use(out, bt, await self._audio.default_sink())
        if connection == SCREEN:
            # The screen's state changes, and this output's follows it.
            await self._screens.volume(out, level, muted)
            return
        sink = sink_of(out, connection, await self._audio.sinks())
        if sink is None:
            raise OperationFailed(f"{out.name} is not connected")
        try:
            await self._audio.set_volume(sink.name, level, muted)
        except OperationFailed as err:
            raise OperationFailed(f"could not change {out.name}: {err}") from None
        with contextlib.suppress(OperationFailed):  # the change is made; polling catches up
            await self.refresh()

    async def set_connected(self, output: Output, connected: bool) -> None:
        out = output.settings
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

    # -- adding Bluetooth devices --

    def _show_found(self, scanning: bool, devices: list[BluetoothDevice]) -> None:
        self._found = self._found.model_copy(update={"scanning": scanning, "devices": devices})
        self._bluetooth.state = self._found

    async def _show_paired(self) -> None:
        """The outputs reached over Bluetooth, then the other audio devices BlueZ has paired.
        A BlueZ that does not answer leaves out only the others."""
        outputs = [o.settings for o in self._outputs.values() if o.settings.bluetooth]
        paired = [
            PairedDevice(address=o.bluetooth, name=o.name, output=f"{self.id}.{o.id}")
            for o in outputs
            if o.bluetooth
        ]
        try:
            known = await known_audio(self._audio)
        except OperationFailed as err:
            self.log.info("could not list the paired Bluetooth devices: %s", err)
            known = []
        own = {o.bluetooth for o in outputs}
        others = sorted(
            (d for d in known if d.paired and d.address not in own), key=lambda d: by_name(d.name)
        )
        paired += [PairedDevice(address=d.address, name=d.name, output=None) for d in others]
        self._found = self._found.model_copy(update={"paired": paired})
        self._bluetooth.state = self._found

    async def scan_bluetooth(self, seconds: int) -> None:
        added = (o.settings.bluetooth for o in self._outputs.values() if o.settings.bluetooth)
        await self._pairing.scan(seconds, added)

    async def add_bluetooth(self, address: str, name: str | None) -> None:
        address = address.upper()
        if same := next(
            (o for o in self._outputs.values() if o.settings.bluetooth == address), None
        ):
            raise InvalidArguments(f"{same.name} is that device already")
        try:
            found = await self._pairing.pair(address)
        except OperationFailed as err:
            raise OperationFailed(f"could not pair: {err}") from None
        named = name or found or UNNAMED
        out = OutputSettings(
            id=free_id(named, {*self._outputs, BLUETOOTH_ID}),
            name=named,
            bluetooth=address,
        )
        outputs = [o.settings for o in self._outputs.values()] + [out]
        await self.save_settings(outputs=[o.model_dump(exclude_none=True) for o in outputs])
        output = self._add_output(out)
        self._pairing.forget(address)
        await self._show_paired()
        # Paired and saved: if it does not connect now, its card offers to.
        with contextlib.suppress(OperationFailed):
            await self.set_connected(output, connected=True)
        with contextlib.suppress(OperationFailed):
            await self.refresh()

    async def forget_bluetooth(self, address: str) -> None:
        address = address.upper()
        async with self._lock:  # not in the middle of a switch
            output = next(
                (o for o in self._outputs.values() if o.settings.bluetooth == address), None
            )
            # Without its Bluetooth, an output is gone unless a cable or a screen still
            # reaches it; checked before BlueZ forgets the device, so a refusal changes nothing.
            kept = (
                None if output is None else output.settings.model_copy(update={"bluetooth": None})
            )
            outputs: list[OutputSettings] = []
            if output is not None and kept is not None:
                outputs = [
                    kept if o.settings is output.settings else o.settings
                    for o in self._outputs.values()
                    if o.settings is not output.settings or kept.connections
                ]
                if not outputs:
                    raise InvalidArguments(f"{output.name} is the only output")
            try:
                await self._audio.bt_remove(address)
            except OperationFailed as err:
                raise OperationFailed(f"could not unpair it: {err}") from None
            if output is not None and kept is not None:
                await self.save_settings(outputs=[o.model_dump(exclude_none=True) for o in outputs])
                self._replace_output(output, kept)
        self._pairing.forget(address)
        await self._show_paired()
        with contextlib.suppress(OperationFailed):
            await self.refresh()

    def _replace_output(self, output: Output, kept: OutputSettings) -> None:
        """`output`'s entity, gone, and back as `kept` when a cable or a screen reaches it."""
        local_id = output.settings.id
        order = list(self._outputs)
        self.remove(local_id)
        del self._outputs[local_id]
        if kept.connections:
            self._add_output(kept)
            self._outputs = {k: self._outputs[k] for k in order}
