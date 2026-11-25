"""An output's state from what the sound system reports."""

from collections.abc import Sequence

from shelter_media.audio import AudioOutputFeatures, AudioOutputState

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


def output_state(
    out: OutputSettings,
    sinks: list[Sink],
    default: str | None,
    bt: bool,
    players: Sequence[str],
) -> AudioOutputState:
    """`bt`: its Bluetooth device is connected. `players`: the players that play here."""
    connection = in_use(out, bt)
    sink = sink_of(out, connection, sinks)
    return AudioOutputState(
        active=sink is not None and sink.name == default,
        connected=sink is not None or bt,
        connection=connection,
        connections=tuple(out.connections),
        volume=sink.volume if sink else None,
        muted=sink.muted if sink else None,
        features=AudioOutputFeatures(bluetooth=out.bluetooth is not None),
        players=tuple(players),
    )
