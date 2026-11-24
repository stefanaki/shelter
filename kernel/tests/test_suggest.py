"""`connections.suggest`: a settings field's suggestions on demand."""

import asyncio
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, cast

import pytest
import shelter.admin.suggest
from pydantic import BaseModel, Field, JsonValue
from shelter.admin import add_admin_operations
from shelter.admin.models import SuggestionOut
from shelter.auth import Pairing
from shelter_core import Connection, InvalidArguments, Plugin, Secret, Settings
from shelter_core.forms import Suggest, Suggestion, SuggestRequest
from supervision import Kernel, supervising


class Door(BaseModel):
    name: str
    lock: Annotated[str, Suggest("locks")] | None = None


class Panel(BaseModel):
    code: Annotated[str, Suggest("locks")]


class Branch(BaseModel):
    """Holds itself: a ref in the form."""

    lock: Annotated[str, Suggest("locks")] = ""
    branches: list["Branch"] = Field(default_factory=list["Branch"])


type Lock = Annotated[str, Suggest("locks")]


class GateSettings(Settings):
    token: Secret[str]
    doors: list[Door] = Field(default_factory=list[Door])
    pair: tuple[str, Lock] = ("", "")
    by_room: dict[str, Lock] = Field(default_factory=dict[str, Lock])
    entry: Door | Panel | None = None
    tree: Branch | None = None
    slow: Annotated[str, Suggest("slow")] = ""
    broken: Annotated[str, Suggest("broken")] = ""
    tired: Annotated[str, Suggest("tired")] = ""
    odd: Annotated[str, Suggest("odd")] = ""
    note: str = ""


class Gates(Connection[GateSettings]):
    async def start(self) -> None:
        pass


class BoltSettings(Settings):
    token: Secret[str]


class Bolts(Connection[BoltSettings]):
    async def start(self) -> None:
        pass


asked: list[SuggestRequest] = []


async def locks(request: SuggestRequest) -> list[Suggestion]:
    asked.append(request)
    return [Suggestion("front", "Front door", "Bolt"), Suggestion("back")]


async def slow(request: SuggestRequest) -> list[Suggestion]:
    await asyncio.Event().wait()
    return []


async def broken(request: SuggestRequest) -> list[Suggestion]:
    raise OSError("the lock bus is down")


async def tired(request: SuggestRequest) -> list[Suggestion]:
    raise TimeoutError("the lock bus timed out")


async def odd(request: SuggestRequest) -> list[Suggestion]:
    return [Suggestion(cast(str, None))]


SOURCES = {"locks": locks, "slow": slow, "broken": broken, "tired": tired, "odd": odd}
GATES = Plugin("gates", "Gates", Gates, suggest=SOURCES)
BOLTS = Plugin("bolts", "Bolts", Bolts)
FRONT_AND_BACK = [
    SuggestionOut(value="front", label="Front door", detail="Bolt"),
    SuggestionOut(value="back", label="back", detail=None),
]


@pytest.fixture
async def kernel(tmp_path: Path) -> AsyncIterator[Kernel]:
    asked.clear()
    async with supervising(tmp_path, [GATES, BOLTS]) as kernel:
        add_admin_operations(kernel.supervisor, kernel.clients, Pairing(time.time))
        yield kernel


async def suggest(kernel: Kernel, path: list[JsonValue], **args: JsonValue) -> object:
    return await kernel.call(
        "connections", "connections.suggest", {"plugin": "gates", "path": path, **args}
    )


async def test_a_nested_field_s_source_gets_the_draft_with_the_stored_secrets(
    kernel: Kernel,
) -> None:
    await kernel.supervisor.add("gates", {"token": "t0k3n"})
    draft: dict[str, JsonValue] = {"doors": [{"name": "Hall"}, {"name": "Yard"}], "note": "typed"}

    found = await suggest(kernel, ["doors", 1, "lock"], settings=draft, id="gates")

    assert found == FRONT_AND_BACK
    assert asked == [SuggestRequest(("doors", 1, "lock"), {**draft, "token": "t0k3n"})]


async def test_a_secret_in_the_draft_wins_and_a_new_connection_has_none(kernel: Kernel) -> None:
    await kernel.supervisor.add("gates", {"token": "t0k3n"})

    await suggest(kernel, ["doors", 0, "lock"], settings={"token": "typed"}, id="gates")
    await suggest(kernel, ["doors", 0, "lock"], settings={})

    assert [request.draft for request in asked] == [{"token": "typed"}, {}]


@pytest.mark.parametrize(
    "path",
    [
        ["pair", 1],
        ["by_room", "hall"],
        ["entry", "code"],
        ["entry", "lock"],
        ["tree", "branches", 2, "branches", 0, "lock"],
    ],
)
async def test_a_source_is_found_through_a_tuple_a_map_a_union_and_a_ref(
    kernel: Kernel, path: list[JsonValue]
) -> None:
    assert await suggest(kernel, path, settings={}) == FRONT_AND_BACK
    assert [request.path for request in asked] == [tuple(path)]


@pytest.mark.parametrize(
    ("field", "logged"),
    [
        ("slow", "suggestions from slow took over 0.05 s"),
        ("broken", "suggestions from broken failed: the lock bus is down"),
        ("tired", "suggestions from tired failed: the lock bus timed out"),
        ("odd", "suggestions from odd failed: 2 validation errors"),
    ],
)
async def test_a_slow_failing_or_odd_source_gives_nothing_and_a_log_line(
    kernel: Kernel,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    field: str,
    logged: str,
) -> None:
    monkeypatch.setattr(shelter.admin.suggest, "SUGGEST_TIMEOUT", 0.05)

    assert await suggest(kernel, [field], settings={}) == []
    assert logged in caplog.text


@pytest.mark.parametrize("path", [["note"], ["doors", "x", "lock"], ["doors"], ["gone"]])
async def test_a_field_without_a_source_is_refused(kernel: Kernel, path: list[JsonValue]) -> None:
    with pytest.raises(InvalidArguments, match="has no suggestions"):
        await suggest(kernel, path, settings={})


async def test_another_plugin_s_connection_is_refused_and_its_secrets_stay(kernel: Kernel) -> None:
    await kernel.supervisor.add("bolts", {"token": "b0lt"})

    with pytest.raises(InvalidArguments, match="bolts is not a connection of gates"):
        await suggest(kernel, ["doors", 0, "lock"], settings={}, id="bolts")
    assert asked == []


async def test_a_plugin_not_installed_is_refused(kernel: Kernel) -> None:
    with pytest.raises(InvalidArguments, match="not installed"):
        await kernel.call(
            "connections", "connections.suggest", {"plugin": "doors", "path": ["x"], "settings": {}}
        )
