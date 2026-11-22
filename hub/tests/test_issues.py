"""A refused call says which field is wrong: `ErrorOut.issues` (§5.2, §5.4)."""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any, Self

import pytest
from live import NOTES, Running, call, result, serve, synced
from pydantic import BaseModel, Field, model_validator
from shelter_core import Connection, Plugin, Settings


class Output(BaseModel):
    sink: str
    volume: int = Field(default=50, ge=0, le=100)

    @model_validator(mode="after")
    def _has_sink(self) -> Self:
        if not self.sink:
            raise ValueError("an output needs a sink")
        return self


class MixerSettings(Settings):
    outputs: list[Output]

    @model_validator(mode="after")
    def _each_sink_once(self) -> Self:
        sinks = [o.sink for o in self.outputs]
        if len(set(sinks)) < len(sinks):
            raise ValueError("a sink is used twice")
        return self


class Mixer(Connection[MixerSettings]):
    async def start(self) -> None:
        pass


MIXER = Plugin("mixer", "Mixer", Mixer)


@pytest.fixture
async def running(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES, MIXER]) as running:
        yield running


async def _refused(running: Running, op: str, /, **args: object) -> dict[str, Any]:
    ws, _ = await synced(running)
    async with ws:
        answer = (await call(ws, 1, op, **args))[-1]
    assert answer["ok"] is False
    return answer["error"]


async def test_a_list_item_whose_validator_fails_gives_an_issue_at_that_item(
    running: Running,
) -> None:
    error = await _refused(
        running, "connections.add", plugin="mixer", settings={"outputs": [{"sink": ""}]}
    )
    assert error == {
        "code": "invalid_arguments",
        "message": "mixer: invalid settings: outputs.0: Value error, an output needs a sink",
        "issues": [
            {
                "loc": ["outputs", 0],
                "type": "value_error",
                "message": "Value error, an output needs a sink",
                "ctx": {"error": "an output needs a sink"},
            }
        ],
    }


async def test_a_bad_nested_value_gives_its_full_loc_type_and_ctx(running: Running) -> None:
    settings = {"outputs": [{"sink": "a"}, {"sink": "b", "volume": 101}]}
    error = await _refused(running, "connections.add", plugin="mixer", settings=settings)
    assert error["message"] == (
        "mixer: invalid settings: outputs.1.volume: Input should be less than or equal to 100"
    )
    assert error["issues"] == [
        {
            "loc": ["outputs", 1, "volume"],
            "type": "less_than_equal",
            "message": "Input should be less than or equal to 100",
            "ctx": {"le": 100},
        }
    ]


async def test_a_model_validator_at_the_root_gives_an_empty_loc(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        await result(ws, 1, "connections.add", plugin="mixer", settings={"outputs": []})
        twice = {"outputs": [{"sink": "a"}, {"sink": "a"}]}
        error = (await call(ws, 2, "connections.change", id="mixer", settings=twice))[-1]["error"]
    assert error["message"] == (
        "mixer: invalid settings: settings: Value error, a sink is used twice"
    )
    assert error["issues"] == [
        {
            "loc": [],
            "type": "value_error",
            "message": "Value error, a sink is used twice",
            "ctx": {"error": "a sink is used twice"},
        }
    ]


async def test_an_operation_s_bad_argument_gives_its_issue(running: Running) -> None:
    error = await _refused(running, "notes.burst", note="notes.shopping", times="many")
    assert error["message"] == (
        "notes.burst: times: Input should be a valid integer, unable to parse string as an integer"
    )
    assert error["issues"] == [
        {
            "loc": ["times"],
            "type": "int_parsing",
            "message": "Input should be a valid integer, unable to parse string as an integer",
            "ctx": {},
        }
    ]


@pytest.mark.parametrize(
    ("op", "args", "message"),
    [
        ("connections.add", {"plugin": "nope", "settings": {}}, "plugin 'nope' is not installed"),
        ("notes.write", {"note": "notes.at", "text": "x"}, "notes.write: no entity 'notes.at'"),
        ("notes.fly", {}, "no operation 'notes.fly'"),
    ],
)
async def test_any_other_refusal_gives_no_issues(
    running: Running, op: str, args: dict[str, object], message: str
) -> None:
    error = await _refused(running, op, **args)
    assert (error["message"], error["issues"]) == (message, [])
