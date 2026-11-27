"""Suggestions for an output's settings: the machine's wired sinks and its Bluetooth audio
devices."""

from collections.abc import Callable

from shelter_core.forms import Suggestion, SuggestRequest, SuggestSource

from shelter_pipewire.bluetooth import known_audio
from shelter_pipewire.settings import NULL_SINK_PREFIX
from shelter_pipewire.system import PactlSystem


def suggestions(system: Callable[[], PactlSystem]) -> dict[str, SuggestSource]:
    """The sources for `outputs[].sink` and `outputs[].bluetooth`; `system` reaches the
    machine at each ask."""

    async def sinks(request: SuggestRequest) -> list[Suggestion]:
        # A Bluetooth output is found by its address: its sink comes and goes with the device.
        # A screen output's null sink is the plugin's own.
        found = await system().sinks()
        return [
            Suggestion(s.name, s.description)
            for s in found
            if s.bluetooth is None and not s.name.startswith(NULL_SINK_PREFIX)
        ]

    async def bluetooth(request: SuggestRequest) -> list[Suggestion]:
        devices = await known_audio(system())
        return [Suggestion(d.address, d.name, d.address) for d in devices]

    return {"sinks": sinks, "bluetooth": bluetooth}
