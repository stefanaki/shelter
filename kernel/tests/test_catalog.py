import json

import pytest
from hello_plugin import HELLO, OTHER, Door, Hello, Lamp, LampState, Other, Radio, Tower
from hub_assembly import TestHub
from pydantic import JsonValue
from shelter.operations import TARGETS_KEY
from shelter.registry import EntityRecord
from shelter_core import (
    Call,
    Caller,
    InvalidArguments,
    Issue,
    NotFound,
    PermissionDenied,
    Range,
    action,
)

GUEST = Caller("guest", "visitor")


@pytest.fixture
def hub() -> TestHub:
    return TestHub(HELLO, OTHER)


@pytest.fixture
async def home(hub: TestHub) -> Hello:
    home = await hub.start("home", "hello", Hello)
    home.add(Lamp("desk", effects=["Aurora"], color_temp_range=Range(min=2500, max=6500)))
    home.add(Lamp("hall", effects=["Disco"], color_temp_range=Range(min=2700, max=4000)))
    home.add(Door("front"))
    return home


class Desk:
    @action("Rename the hub.", agent=False)
    async def rename(self, name: str) -> str:
        return name


def validate(hub: TestHub, target: str, op: str, args: dict[str, JsonValue]) -> None:
    hub.operations.catalog.validate(Call(target=target, op=op, args=args))


class TestOperations:
    def test_every_plugin_s_operations_are_known_while_none_runs(self, hub: TestHub) -> None:
        ids = [spec.id for spec in hub.operations.catalog.operations()]

        assert ids == sorted(HELLO.operations.keys() | OTHER.operations.keys())
        assert "audio.speaker.set_volume" in ids
        assert hub.operations.catalog.spec("hello.door.unlock").meta.confirm

    def test_the_kernel_s_operations_are_not_in_the_catalog(self, hub: TestHub) -> None:
        hub.operations.add_kernel("connections", Desk())

        assert "connections.rename" not in [s.id for s in hub.operations.catalog.operations()]
        with pytest.raises(NotFound, match=r"connections\.rename"):
            hub.operations.catalog.spec("connections.rename")
        with pytest.raises(NotFound, match=r"connections\.rename"):
            validate(hub, "connections", "connections.rename", {"name": "x"})

    def test_an_unknown_operation_is_not_found(self, hub: TestHub) -> None:
        with pytest.raises(NotFound, match=r"hello\.nope"):
            hub.operations.catalog.spec("hello.nope")


class TestSchema:
    async def test_the_schema_lists_the_entities_it_may_target_now(
        self, hub: TestHub, home: Hello
    ) -> None:
        cabin = await hub.start("cabin", "hello", Hello)
        cabin.add(Lamp("porch"))
        hub.know("attic", "hello")
        hub.restore(EntityRecord("attic.bulb", "Bulb", Lamp.types, False), LampState())

        schema = hub.operations.catalog.schema("hello.lamp.set")

        assert schema[TARGETS_KEY] == ["cabin.porch", "home.desk", "home.hall"]

    async def test_the_schema_offers_what_its_targets_offer(
        self, hub: TestHub, home: Hello
    ) -> None:
        catalog = hub.operations.catalog

        effect = catalog.schema("hello.lamp.set")["properties"]
        kelvin = catalog.schema("hello.lamp.set_white")["properties"]

        assert isinstance(effect, dict) and isinstance(kelvin, dict)
        assert effect["effect"] == {
            "anyOf": [
                {"enum": ["Aurora", "Disco"], "type": "string", "x-shelter-one-of": "effects"},
                {"type": "null"},
            ],
            "default": None,
            "title": "Effect",
        }
        assert kelvin["kelvin"] == {
            "maximum": 6500,
            "minimum": 2500,
            "title": "Kelvin",
            "type": "integer",
            "x-shelter-within": "color_temp_range",
        }

    async def test_an_interface_operation_targets_the_entities_of_every_plugin(
        self, hub: TestHub, home: Hello
    ) -> None:
        home.add(Radio("radio"))
        other = await hub.start("other", "other", Other)
        other.add(Tower("tower"))

        schema = hub.operations.catalog.schema("audio.speaker.set_volume")

        assert schema[TARGETS_KEY] == ["home.radio", "other.tower"]

    async def test_a_connection_operation_targets_the_running_connections_of_its_plugin(
        self, hub: TestHub, home: Hello
    ) -> None:
        await hub.start("cabin", "hello", Hello)
        await hub.start("other", "other", Other)
        hub.know("attic", "hello")

        schema = hub.operations.catalog.schema("hello.scan")

        assert schema[TARGETS_KEY] == ["cabin", "home"]
        assert schema["properties"] == {
            "seconds": {"default": 1, "title": "Seconds", "type": "integer"}
        }

    async def test_a_guest_s_schema_shows_only_what_guests_see(
        self, hub: TestHub, home: Hello
    ) -> None:
        hub.registry.override_guests("home", {"hall": True})

        schema = hub.operations.catalog.schema("hello.lamp.set", caller=GUEST)

        assert schema[TARGETS_KEY] == ["home.hall"]
        assert "Aurora" not in json.dumps(schema)
        with pytest.raises(PermissionDenied, match="guests"):
            hub.operations.catalog.schema("hello.lamp.set_white", caller=GUEST)

    def test_an_operation_targets_nothing_while_no_connection_runs(self, hub: TestHub) -> None:
        assert hub.operations.catalog.schema("hello.lamp.set")[TARGETS_KEY] == []
        assert hub.operations.catalog.schema("hello.scan")[TARGETS_KEY] == []


class TestValidate:
    async def test_a_call_that_would_run_passes(self, hub: TestHub, home: Hello) -> None:
        validate(hub, "home.desk", "hello.lamp.set", {"on": True, "effect": "Aurora"})
        validate(hub, "home", "hello.scan", {"seconds": 3})

    @pytest.mark.parametrize(
        ("target", "op", "args", "error"),
        [
            ("home.desk", "hello.nope", {}, r"hello\.nope"),
            ("home.attic", "hello.lamp.set", {"on": True}, r"home\.attic"),
            ("cabin", "hello.scan", {}, "cabin"),
        ],
    )
    async def test_an_unknown_operation_or_target_is_not_found(
        self,
        hub: TestHub,
        home: Hello,
        target: str,
        op: str,
        args: dict[str, JsonValue],
        error: str,
    ) -> None:
        with pytest.raises(NotFound, match=error):
            validate(hub, target, op, args)

    @pytest.mark.parametrize(
        ("target", "op", "args", "error"),
        [
            ("home.front", "hello.lamp.set", {"on": True}, r"home\.front"),
            ("home.desk", "hello.lamp.set", {"on": "maybe"}, "on"),
            ("home.desk", "hello.lamp.set", {"on": True, "effect": "Disco"}, "Disco"),
            ("home.desk", "hello.lamp.follow", {"door": "home.hall"}, r"home\.hall"),
            ("home.desk", "hello.lamp.follow", {"door": "home.attic"}, r"home\.attic"),
            ("home.desk", "audio.speaker.set_volume", {"level": 1}, r"home\.desk"),
        ],
    )
    async def test_a_call_that_would_not_run_is_refused(
        self,
        hub: TestHub,
        home: Hello,
        target: str,
        op: str,
        args: dict[str, JsonValue],
        error: str,
    ) -> None:
        with pytest.raises(InvalidArguments, match=error):
            validate(hub, target, op, args)

    async def test_a_refused_argument_gives_an_issue_at_its_parameter(
        self, hub: TestHub, home: Hello
    ) -> None:
        with pytest.raises(InvalidArguments) as refused:
            validate(hub, "home.desk", "hello.lamp.set", {})

        assert refused.value.issues == (
            Issue(loc=("on",), type="missing", message="Field required", ctx={}),
        )

    async def test_a_call_on_a_stopped_connection_passes_once_its_arguments_parse(
        self, hub: TestHub, home: Hello
    ) -> None:
        hub.stop("home")

        validate(hub, "home.desk", "hello.lamp.set_white", {"kelvin": 99999})
        validate(hub, "home.desk", "hello.lamp.follow", {"door": "home.front"})
        validate(hub, "home", "hello.scan", {})
        with pytest.raises(InvalidArguments, match="kelvin"):
            validate(hub, "home.desk", "hello.lamp.set_white", {"kelvin": "warm"})

    async def test_a_call_on_a_disabled_connection_passes(self, hub: TestHub, home: Hello) -> None:
        hub.disable("home")

        validate(hub, "home.desk", "hello.lamp.set", {"on": True})

    def test_a_call_on_a_restored_entity_passes(self, hub: TestHub) -> None:
        hub.know("attic", "hello")
        hub.restore(EntityRecord("attic.bulb", "Bulb", Lamp.types, False), LampState())

        validate(hub, "attic.bulb", "hello.lamp.set", {"on": True})

    async def test_a_connection_of_another_plugin_is_refused(
        self, hub: TestHub, home: Hello
    ) -> None:
        hub.know("other", "other")

        with pytest.raises(InvalidArguments, match="other"):
            validate(hub, "other", "hello.scan", {})
