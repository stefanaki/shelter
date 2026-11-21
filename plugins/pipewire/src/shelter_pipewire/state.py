"""An output's state from what the sound system reports."""

from shelter_core.audio import AudioOutput

from shelter_pipewire.settings import BLUETOOTH, WIRED, OutputSettings
from shelter_pipewire.system import Sink, pick


def in_use(out: OutputSettings, bt: bool) -> str:
    """The connection in use: Bluetooth while it is connected (the speakers then listen to
    it, not the cable), else the cable, else Bluetooth."""
    if bt:
        return BLUETOOTH
    return WIRED if out.sink else BLUETOOTH


def sink_of(out: OutputSettings, connection: str, sinks: list[Sink]) -> Sink | None:
    if connection == BLUETOOTH:
        return pick(sinks, address=out.bluetooth)
    return pick(sinks, name=out.sink)


def value_of(out: OutputSettings, sinks: list[Sink], default: str | None, bt: bool) -> AudioOutput:
    connection = in_use(out, bt)
    sink = sink_of(out, connection, sinks)
    return AudioOutput(
        active=sink is not None and sink.name == default,
        connected=sink is not None or bt,
        connection=connection,
        volume=sink.volume if sink else None,
        muted=sink.muted if sink else None,
    )
