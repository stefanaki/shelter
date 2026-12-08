import asyncio
import logging
from collections.abc import Iterable, Sequence

from shelter_core import (
    Caller,
    Hub,
    OperationFailed,
    Percent,
    PermissionDenied,
    ShelterError,
    describe_error,
)
from shelter_media.player import Player, PlayerState

from shelter_pipewire.entities import Output
from shelter_pipewire.settings import NULL_SINK_PREFIX, OutputSettings
from shelter_pipewire.system import PactlSystem


class Screens:
    """`caller`: who the screens hear asking, the connection."""

    def __init__(self, hub: Hub, audio: PactlSystem, caller: Caller, log: logging.Logger) -> None:
        self._hub = hub
        self._audio = audio
        self._caller = caller
        self._log = log
        # Two refreshes at once would both find a sink missing and load it twice.
        self._loading = asyncio.Lock()

    def state(self, out: OutputSettings) -> PlayerState | None:
        """The state of the output's screen while the screen runs."""
        if out.screen is None:
            return None
        found = self._hub.state(out.screen)
        if found is None or found.status != "live" or not isinstance(found.value, PlayerState):
            return None
        return found.value

    async def keep_null_sinks(
        self, outputs: Sequence[OutputSettings], *, unload_others: bool
    ) -> None:
        """Load each screen output's null sink that is missing. `unload_others`: also unload
        the plugin's null sinks that no output names (an output removed or renamed)."""
        wanted = {out.null_sink: out.name for out in outputs if out.null_sink}
        if not wanted and not unload_others:
            return
        async with self._loading:
            loaded = await self._audio.null_sinks()
            for name, description in wanted.items():
                if name not in loaded:
                    self._log.info("loading the null sink %s", name)
                    await self._audio.load_null_sink(name, description)
            if unload_others:
                for name, index in loaded.items():
                    if name.startswith(NULL_SINK_PREFIX) and name not in wanted:
                        self._log.info("unloading the null sink %s: no output names it", name)
                        await self._audio.unload_module(index)

    async def play(self, output: Output, caller: Caller | None = None) -> None:
        """Ask the output's screen to play its sound: the TV turns on and opens the app."""
        out = output.settings
        assert out.screen is not None
        who = caller or self._caller
        if who.role == "guest":
            info = next((e for e in self._hub.entities(Player) if e.id == out.screen), None)
            if info is None or not info.guests:
                raise PermissionDenied(f"{out.screen} is not visible to guests")
        try:
            await self._hub.get(Player, out.screen).play(output.id, who)
        except PermissionDenied:
            raise
        except ShelterError as err:
            problem = describe_error(err)
            raise OperationFailed(f"could not switch to {out.name}: {problem}") from None

    async def stop(self, output: Output) -> None:
        """Stop the output's screen while it still plays the output."""
        out = output.settings
        playing = self.state(out)
        if out.screen is None or playing is None or playing.stream_source != output.id:
            return  # it shows something else now
        try:
            await self._hub.get(Player, out.screen).control("stop")
        except ShelterError as err:
            self._log.warning("%s: could not stop its screen: %s", out.name, describe_error(err))

    async def stop_others(self, outputs: Iterable[Output], keep: Output | None) -> None:
        """Stop each screen that still plays an output's sound, but `keep`'s."""
        for output in outputs:
            if output is not keep:
                await self.stop(output)

    async def volume(self, out: OutputSettings, level: Percent | None, muted: bool | None) -> None:
        assert out.screen is not None
        try:
            await self._hub.get(Player, out.screen).volume(level, muted)
        except ShelterError as err:
            problem = describe_error(err)
            raise OperationFailed(f"could not change {out.name}: {problem}") from None
