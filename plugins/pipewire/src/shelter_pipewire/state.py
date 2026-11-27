"""An output's state from what the sound system reports, and from its screen."""

from collections.abc import Sequence

from shelter_media.audio import AudioOutputFeatures, AudioOutputState
from shelter_media.player import PlayerState

from shelter_pipewire.settings import BLUETOOTH, SCREEN, WIRED, OutputSettings
from shelter_pipewire.system import Sink, pick


def in_use(out: OutputSettings, bt: bool, default: str | None) -> str:
    """The connection in use: the screen while its null sink has the sound; else Bluetooth
    while it is connected (the speakers then listen to it, not the cable); else the cable,
    else Bluetooth, else the screen."""
    if out.null_sink is not None and default == out.null_sink:
        return SCREEN
    if bt:
        return BLUETOOTH
    if out.sink:
        return WIRED
    return BLUETOOTH if out.bluetooth else SCREEN


def sink_of(out: OutputSettings, connection: str, sinks: list[Sink]) -> Sink | None:
    if connection == BLUETOOTH:
        return pick(sinks, address=out.bluetooth)
    if connection == SCREEN:
        return pick(sinks, name=out.null_sink)
    return pick(sinks, name=out.sink)


def output_state(
    out: OutputSettings,
    sinks: list[Sink],
    default: str | None,
    bt: bool,
    players: Sequence[str],
    screen: PlayerState | None,
) -> AudioOutputState:
    """`bt`: its Bluetooth device is connected. `players`: the players that play here.
    `screen`: its screen's state while the screen runs."""
    connection = in_use(out, bt, default)
    sink = sink_of(out, connection, sinks)
    if connection == SCREEN:
        connected = screen is not None
        volume = screen.volume if screen else None
        muted = screen.muted if screen else None
    else:
        connected = sink is not None or bt
        volume = sink.volume if sink else None
        muted = sink.muted if sink else None
    return AudioOutputState(
        active=sink is not None and sink.name == default,
        connected=connected,
        connection=connection,
        connections=tuple(out.connections),
        volume=volume,
        muted=muted,
        features=AudioOutputFeatures(bluetooth=out.bluetooth is not None),
        players=tuple(players),
    )
