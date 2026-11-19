from typing import Annotated

import pytest
from pydantic import ValidationError
from shelter_core import Connection, Entity, Option, Percent, Plugin, Ref, Settings
from shelter_core.operations import OperationSpec
from shelter_core.tv import COMMANDS, Command, Message, Television, Tv


class LgTv(Connection[Settings], Tv):
    """A typed implementation: pyright checks each override against the contract."""

    async def start(self) -> None: ...

    async def power(self, tv: Ref[Television], on: bool) -> None: ...

    async def open(
        self,
        tv: Ref[Television],
        app: Annotated[str, Option("apps")] | None = None,
        input: Annotated[str, Option("inputs")] | None = None,
    ) -> None: ...

    async def remote(
        self,
        tv: Ref[Television],
        command: Command | None = None,
        volume: Percent | None = None,
    ) -> None: ...

    async def toast(self, tv: Ref[Television], message: Message) -> None: ...


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    return dict(Plugin("lgtv", "LG TV", LgTv).operations)


def test_operations(ops: dict[str, OperationSpec]) -> None:
    assert sorted(ops) == ["tv.open", "tv.power", "tv.remote", "tv.toast"]
    assert {op.meta.timeout for op in ops.values()} == {10, 30, 60}
    assert (ops["tv.power"].meta.timeout, ops["tv.open"].meta.timeout) == (60, 30)
    assert not any(op.meta.guests or op.meta.confirm for op in ops.values())
    assert all(op.meta.kind == "action" and op.meta.agent for op in ops.values())
    assert all(op.entity_type is Television for op in ops.values())


def test_open_offers_the_tv_apps_and_inputs(ops: dict[str, OperationSpec]) -> None:
    entity = Entity.create(
        "lgtv",
        "lgtv",
        "living",
        Television,
        "TV",
        options={"apps": ["netflix", "youtube"], "inputs": ["HDMI_1"]},
    )
    props = ops["tv.open"].json_schema([entity])["properties"]
    assert isinstance(props, dict)
    assert props["tv"] == {
        "description": "Entity id",
        "enum": ["lgtv.living"],
        "title": "Tv",
        "type": "string",
    }
    assert props["app"] == {
        "anyOf": [{"enum": ["netflix", "youtube"], "type": "string"}, {"type": "null"}],
        "default": None,
        "title": "App",
    }


def test_remote_takes_a_command_or_a_volume(ops: dict[str, OperationSpec]) -> None:
    args = ops["tv.remote"].args
    assert args.model_validate({"tv": "lgtv.living", "command": "home"})
    assert args.model_validate({"tv": "lgtv.living", "volume": 30})
    for bad in ({"command": "warp"}, {"volume": 101}):
        with pytest.raises(ValidationError):
            args.model_validate({"tv": "lgtv.living", **bad})
    description = ops["tv.remote"].meta.description
    assert all(command in description for command in COMMANDS if not command.isdigit())


def test_toast_message_is_bounded(ops: dict[str, OperationSpec]) -> None:
    args = ops["tv.toast"].args
    for bad in ("", "x" * 201):
        with pytest.raises(ValidationError):
            args.model_validate({"tv": "lgtv.living", "message": bad})


def test_type_is_the_contract_type_tv() -> None:
    assert Television.type_id("lgtv") == "tv"
    assert Television.check_capabilities({"power", "toast"})


def test_describe() -> None:
    assert Television(on=False).describe() == "off"
    on = Television(on=True, app="netflix", app_name="Netflix", volume=12, muted=True)
    assert on.describe() == "on, showing Netflix, volume 12 (muted)"
