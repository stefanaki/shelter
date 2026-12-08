from typing import Annotated

import pytest
from shelter_core import Caller, Connection, OneOf, OperationSpec, Percent, Plugin, Settings
from shelter_media.audio import AudioOutput, AudioOutputFeatures, AudioOutputState


class Output(AudioOutput[AudioOutputState], package="pipewire"):
    """A typed implementation: pyright checks each method against the interface."""

    async def set_output(
        self,
        connection: Annotated[str, OneOf("connections")] | None = None,
        *,
        caller: Caller,
    ) -> None: ...

    async def set_volume(self, level: Percent | None = None, muted: bool | None = None) -> None: ...

    async def connect(self, connected: bool) -> None: ...


class PipeWire(Connection[Settings]):
    async def start(self) -> None: ...


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    return dict(Plugin("pipewire", "PipeWire", PipeWire, types=[Output]).operations)


def test_operations(ops: dict[str, OperationSpec]) -> None:
    timeouts = {op_id: op.meta.timeout for op_id, op in ops.items()}
    assert timeouts == {
        "media.audio_output.connect": 30,
        "media.audio_output.set_output": 120,
        "media.audio_output.set_volume": 10,
    }
    assert all(op.meta.guests and op.meta.agent for op in ops.values())
    assert all(op.target is AudioOutput for op in ops.values())


def test_set_output_offers_the_output_connections(ops: dict[str, OperationSpec]) -> None:
    speakers = AudioOutputState(
        active=True,
        connected=True,
        connections=("wired", "bluetooth"),
        features=AudioOutputFeatures(bluetooth=True),
    )
    props = ops["media.audio_output.set_output"].json_schema([speakers])["properties"]
    assert isinstance(props, dict)
    connection = props["connection"]
    assert isinstance(connection, dict)
    assert connection["anyOf"] == [
        {"enum": ["bluetooth", "wired"], "type": "string", "x-shelter-one-of": "connections"},
        {"type": "null"},
    ]


def test_set_volume_level_is_a_percent(ops: dict[str, OperationSpec]) -> None:
    props = ops["media.audio_output.set_volume"].args.model_json_schema()["properties"]
    assert props["level"]["anyOf"][0] == {"maximum": 100, "minimum": 0, "type": "integer"}


def test_what_an_output_can_do_is_its_state() -> None:
    headset = AudioOutputState(active=False, connected=False)
    assert (headset.volume, headset.muted, headset.features.bluetooth) == (None, None, False)
    assert (headset.connections, headset.players) == ((), ())


def test_types() -> None:
    assert Output.types == ("pipewire.output", "media.audio_output")
