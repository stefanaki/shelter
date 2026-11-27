from shelter_core import Plugin

from shelter_pipewire.commands import Subprocess
from shelter_pipewire.connection import PipeWire
from shelter_pipewire.entities import Bluetooth, Output, ScreenOutput
from shelter_pipewire.sources import suggestions
from shelter_pipewire.system import PactlSystem

PLUGIN = Plugin(
    "pipewire",
    "PipeWire audio",
    PipeWire,
    types=[Output, ScreenOutput, Bluetooth],
    suggest=suggestions(lambda: PactlSystem(Subprocess())),
    guidance=(
        "Audio outputs (media.audio_output) are where the hub machine's sound goes, including "
        "Spotify on the PC. 'Play it on my headset' means media.audio_output.set_output on the "
        "headset; music keeps playing. Speakers may have two connections: wired (cable) and "
        "bluetooth. An output with the connection screen plays on a TV: switching to it turns "
        "the TV on. Turning a headset on is up to the person: if it does not connect, ask "
        "them to switch it on."
    ),
)
