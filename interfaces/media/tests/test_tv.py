from typing import Annotated

import pytest
from pydantic import ValidationError
from shelter_core import Connection, OneOf, OperationSpec, Percent, Plugin, Settings
from shelter_media.tv import COMMANDS, Command, Message, Tv, TvApp, TvInput, TvState


class LgTv(Tv[TvState], package="lgtv", type_name="tv"):
    """A typed implementation: pyright checks each method against the interface."""

    async def power(self, on: bool) -> None: ...

    async def open(
        self,
        app: Annotated[str, OneOf("app_ids")] | None = None,
        input: Annotated[str, OneOf("input_ids")] | None = None,
    ) -> None: ...

    async def remote(
        self, command: Command | None = None, volume: Percent | None = None
    ) -> None: ...

    async def toast(self, message: Message) -> None: ...


class Lg(Connection[Settings]):
    pass


LIVING = TvState(
    on=True,
    apps=(TvApp(id="netflix", name="Netflix"), TvApp(id="youtube", name="YouTube")),
    inputs=(TvInput(id="HDMI_1", name="HDMI 1", connected=True),),
)


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    return dict(Plugin("lgtv", "LG TV", Lg, types=[LgTv]).operations)


def test_operations(ops: dict[str, OperationSpec]) -> None:
    assert sorted(ops) == ["media.tv.open", "media.tv.power", "media.tv.remote", "media.tv.toast"]
    assert {op.meta.timeout for op in ops.values()} == {10, 30, 60}
    assert (ops["media.tv.power"].meta.timeout, ops["media.tv.open"].meta.timeout) == (60, 30)
    assert not any(op.meta.guests or op.meta.confirm for op in ops.values())
    assert all(op.meta.kind == "action" and op.meta.agent for op in ops.values())
    assert all(op.target is Tv for op in ops.values())


def test_open_offers_the_tv_apps_and_inputs(ops: dict[str, OperationSpec]) -> None:
    props = ops["media.tv.open"].json_schema([LIVING])["properties"]
    assert isinstance(props, dict)
    assert props["app"] == {
        "anyOf": [
            {"enum": ["netflix", "youtube"], "type": "string", "x-shelter-one-of": "app_ids"},
            {"type": "null"},
        ],
        "default": None,
        "title": "App",
    }
    app_input = props["input"]
    assert isinstance(app_input, dict)
    assert app_input["anyOf"] == [
        {"enum": ["HDMI_1"], "type": "string", "x-shelter-one-of": "input_ids"},
        {"type": "null"},
    ]


def test_the_ids_follow_the_apps_and_inputs() -> None:
    assert (LIVING.app_ids, LIVING.input_ids) == (("netflix", "youtube"), ("HDMI_1",))
    merged = TvState.model_validate(LIVING.model_dump() | {"apps": [], "app_ids": ["stale"]})
    assert (merged.app_ids, merged.input_ids) == ((), ("HDMI_1",))
    with pytest.raises(ValidationError):
        TvState(on=True, apps=({"id": "netflix"},))  # pyright: ignore[reportArgumentType]


def test_remote_takes_a_command_or_a_volume(ops: dict[str, OperationSpec]) -> None:
    args = ops["media.tv.remote"].args
    assert args.model_validate({"command": "home"})
    assert args.model_validate({"volume": 30})
    for bad in ({"command": "warp"}, {"volume": 101}):
        with pytest.raises(ValidationError):
            args.model_validate(bad)
    description = ops["media.tv.remote"].meta.description
    assert all(command in description for command in COMMANDS if not command.isdigit())


def test_toast_message_is_bounded(ops: dict[str, OperationSpec]) -> None:
    args = ops["media.tv.toast"].args
    for bad in ("", "x" * 201):
        with pytest.raises(ValidationError):
            args.model_validate({"message": bad})


def test_types() -> None:
    assert LgTv.types == ("lgtv.tv", "media.tv")
    assert LgTv.state_model is TvState
