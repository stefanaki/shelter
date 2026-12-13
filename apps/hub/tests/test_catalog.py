import json
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from hello_plugin import (
    HELLO,
    OTHER,
    PLUGINS,
    Door,
    Hello,
    Lamp,
    Other,
    Radio,
    Tower,
    keep_down,
    store_attic,
)
from pydantic import JsonValue
from shelter_core import (
    TARGETS_KEY,
    Call,
    EntityTypeInfo,
    EventInfo,
    FormSpec,
    InvalidArguments,
    Issue,
    NotFound,
    PermissionDenied,
    PluginInfo,
    Range,
    action,
)
from shelter_core.form_spec import BooleanNode, ChoiceNode, ChoiceOption, ObjectNode, Slot
from supervision import GUEST, SupervisedHub, supervising


@asynccontextmanager
async def started_hub(tmp_path: Path) -> AsyncGenerator[tuple[SupervisedHub, Hello]]:
    """The hub with the connection `home` running."""
    async with supervising(tmp_path, PLUGINS) as hub:
        home = await hub.start("hello", "home", Hello)
        home.add(Lamp("desk", effects=["Aurora"], color_temp_range=Range(min=2500, max=6500)))
        home.add(Lamp("hall", effects=["Disco"], color_temp_range=Range(min=2700, max=4000)))
        home.add(Door("front"))
        yield hub, home


class Desk:
    @action("Rename the hub.", agent=False)
    async def rename(self, name: str) -> str:
        return name


def validate(hub: SupervisedHub, target: str, op: str, args: dict[str, JsonValue]) -> None:
    hub.operations.catalog.validate(Call(target=target, op=op, args=args))


class TestOperations:
    async def test_every_plugin_s_operations_are_known_while_none_runs(
        self, tmp_path: Path
    ) -> None:
        async with supervising(tmp_path, PLUGINS) as hub:
            catalog = hub.operations.catalog

            ids = [spec.id for spec in catalog.operations()]

            assert ids == sorted(HELLO.operations.keys() | OTHER.operations.keys())
            assert "audio.speaker.set_volume" in ids
            assert catalog.spec("hello.door.unlock").meta.confirm

    async def test_the_hub_s_operations_are_not_in_the_catalog(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, home):
            hub.operations.add_hub("connections", Desk())
            rename = Call(target="connections", op="connections.rename", args={"name": "x"})

            for catalog in (hub.operations.catalog, home.hub.catalog):
                assert "connections.rename" not in [s.id for s in catalog.operations()]
                with pytest.raises(NotFound, match=r"connections\.rename"):
                    catalog.spec("connections.rename")
                with pytest.raises(NotFound, match=r"connections\.rename"):
                    catalog.validate(rename)
                with pytest.raises(NotFound, match=r"connections\.rename"):
                    catalog.schema("connections.rename")

    async def test_an_unknown_operation_is_not_found(self, tmp_path: Path) -> None:
        async with supervising(tmp_path, PLUGINS) as hub:
            with pytest.raises(NotFound, match=r"hello\.nope"):
                hub.operations.catalog.spec("hello.nope")
            with pytest.raises(NotFound, match=r"hello\.nope"):
                hub.operations.catalog.schema("hello.nope")


class TestPlugins:
    async def test_every_installed_plugin_is_listed_with_its_guidance_and_whether_it_runs(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, home):
            await hub.supervisor.add("other", {"hang": True}, connection="tower")
            await hub.until_status("tower", "starting")

            for catalog in (hub.operations.catalog, home.hub.catalog):
                assert catalog.plugins() == [
                    PluginInfo(
                        "hello",
                        "Hello",
                        "Lamps dim.",
                        running=True,
                        connections=("home",),
                        names={"home": "Hello · Home"},
                    ),
                    PluginInfo(
                        "other",
                        "Other",
                        "",
                        running=False,
                        connections=("tower",),
                        names={"tower": "Other · Tower"},
                    ),
                ]

    async def test_a_plugin_lists_the_connections_that_run_or_start_running_ones_first(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            supervisor = hub.supervisor
            await supervisor.add("hello", {}, connection="attic", enabled=False)
            await supervisor.add("hello", {}, connection="porch")
            await hub.until_status("porch", "running")
            await supervisor.add("other", {"hang": True}, connection="tower")
            await hub.until_status("tower", "starting")
            await supervisor.add("other", {}, connection="spire")
            await hub.until_status("spire", "running")

            def connections(plugin: str) -> tuple[str, ...]:
                plugins = hub.operations.catalog.plugins()
                return next(p for p in plugins if p.id == plugin).connections

            assert connections("hello") == ("home", "porch")
            # `tower` is still starting.
            assert connections("other") == ("spire", "tower")
            await supervisor.set_enabled("home", False)
            await supervisor.set_enabled("attic", True)
            await hub.until_status("attic", "running")
            assert connections("hello") == ("attic", "porch")


class TestTypes:
    async def test_every_entity_type_is_listed_with_the_schema_of_each_of_its_events(
        self, tmp_path: Path
    ) -> None:
        knocked = EventInfo(
            "hello.knocked",
            {
                "additionalProperties": False,
                "properties": {"times": {"title": "Times", "type": "integer"}},
                "required": ["times"],
                "title": "Knocked",
                "type": "object",
            },
        )
        muted = EventInfo(
            "audio.muted",
            {"additionalProperties": False, "properties": {}, "title": "Muted", "type": "object"},
        )

        async with started_hub(tmp_path) as (hub, home):
            for catalog in (hub.operations.catalog, home.hub.catalog):
                assert catalog.types() == [
                    EntityTypeInfo("audio.speaker", (muted,)),
                    EntityTypeInfo("hello.door", (knocked,)),
                    EntityTypeInfo("hello.lamp", ()),
                    EntityTypeInfo("hello.radio", (muted,)),
                    EntityTypeInfo("other.tower", (muted,)),
                ]


class TestSchema:
    async def test_the_schema_lists_the_entities_it_may_target_now(self, tmp_path: Path) -> None:
        await store_attic(tmp_path)

        async with started_hub(tmp_path) as (hub, _):
            cabin = await hub.start("hello", "cabin", Hello)
            cabin.add(Lamp("porch"))

            schema = hub.operations.catalog.schema("hello.lamp.set")

            assert schema[TARGETS_KEY] == ["cabin.porch", "home.desk", "home.hall"]

    async def test_the_schema_offers_what_its_targets_offer(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _):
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
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, home):
            home.add(Radio("radio"))
            other = await hub.start("other", "other", Other)
            other.add(Tower("tower"))

            schema = hub.operations.catalog.schema("audio.speaker.set_volume")

            assert schema[TARGETS_KEY] == ["home.radio", "other.tower"]

    async def test_a_connection_operation_targets_the_running_connections_of_its_plugin(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            await hub.start("hello", "cabin", Hello)
            await hub.start("other", "other", Other)
            await hub.supervisor.add("hello", {"hang": True}, connection="attic")
            await hub.supervisor.add("hello", {}, connection="shed", enabled=False)

            schema = hub.operations.catalog.schema("hello.scan")

            assert schema[TARGETS_KEY] == ["cabin", "home"]
            assert schema["properties"] == {
                "seconds": {"default": 1, "title": "Seconds", "type": "integer"}
            }

    async def test_a_guest_s_schema_shows_only_what_guests_see(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _):
            catalog = hub.operations.catalog
            await hub.supervisor.set_guests("home.hall", True)

            schema = catalog.schema("hello.lamp.set", caller=GUEST)

            assert schema[TARGETS_KEY] == ["home.hall"]
            assert "Aurora" not in json.dumps(schema)
            with pytest.raises(PermissionDenied, match="guests"):
                catalog.schema("hello.lamp.set_white", caller=GUEST)

    async def test_an_operation_targets_nothing_while_no_connection_runs(
        self, tmp_path: Path
    ) -> None:
        async with supervising(tmp_path, PLUGINS) as hub:
            catalog = hub.operations.catalog

            assert catalog.schema("hello.lamp.set")[TARGETS_KEY] == []
            assert catalog.schema("hello.scan")[TARGETS_KEY] == []


def slot(form: FormSpec, name: str) -> Slot:
    assert isinstance(form.root, ObjectNode)
    return next(s for s in form.root.fields if s.name == name)


class TestForm:
    async def test_the_values_its_targets_offer_are_a_choice(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, home):
            for catalog in (hub.operations.catalog, home.hub.catalog):
                form = catalog.form("hello.lamp.set")

                assert slot(form, "on").node == BooleanNode(label="On")
                assert slot(form, "effect").node == ChoiceNode(
                    label="Effect",
                    nullable=True,
                    options=[
                        ChoiceOption(value="Aurora", label="Aurora"),
                        ChoiceOption(value="Disco", label="Disco"),
                    ],
                )

    async def test_one_value_or_none_is_still_a_choice(self, tmp_path: Path) -> None:
        async with supervising(tmp_path, PLUGINS) as hub:
            home = await hub.start("hello", "home", Hello)
            catalog = hub.operations.catalog
            assert slot(catalog.form("hello.lamp.set"), "effect").node.kind == "choice"

            home.add(Lamp("desk", effects=["Aurora"]))

            effect = slot(catalog.form("hello.lamp.set"), "effect").node
            assert isinstance(effect, ChoiceNode)
            assert [o.value for o in effect.options] == ["Aurora"]

    async def test_an_entity_argument_is_a_choice_of_the_entities_of_its_type(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, home):
            home.add(Door("back", guests=True))
            catalog = hub.operations.catalog

            door = slot(catalog.form("hello.lamp.follow"), "door")
            seen = slot(catalog.form("hello.lamp.follow", caller=GUEST), "door")

            assert door.required
            assert door.node == ChoiceNode(
                label="Door",
                help="Entity id",
                options=[
                    ChoiceOption(value="home.back", label="Home.back"),
                    ChoiceOption(value="home.front", label="Home.front"),
                ],
            )
            assert isinstance(seen.node, ChoiceNode)
            assert [o.value for o in seen.node.options] == ["home.back"]

    async def test_a_guest_gets_no_form_of_an_operation_not_for_guests(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            with pytest.raises(PermissionDenied):
                hub.operations.catalog.form("hello.lamp.set_white", caller=GUEST)
            with pytest.raises(NotFound):
                hub.operations.catalog.form("hello.nope")


class TestValidate:
    async def test_a_call_that_would_run_passes_and_does_not_run(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, home):
            validate(hub, "home.desk", "hello.lamp.set", {"on": True, "effect": "Aurora"})
            validate(hub, "home", "hello.scan", {"seconds": 3})

            desk = home.entities["desk"]
            assert isinstance(desk, Lamp) and desk.calls == []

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
        tmp_path: Path,
        target: str,
        op: str,
        args: dict[str, JsonValue],
        error: str,
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            with pytest.raises(NotFound, match=error):
                validate(hub, target, op, args)

    @pytest.mark.parametrize(
        ("target", "op", "args", "error"),
        [
            ("home.front", "hello.lamp.set", {"on": True}, r"home\.front"),
            ("home.desk", "hello.lamp.set", {"on": "maybe"}, "on"),
            ("home.desk", "hello.lamp.set", {"on": True, "colour": "red"}, "colour"),
            ("home.desk", "hello.lamp.set", {"on": True, "effect": "Disco"}, "Disco"),
            ("home.desk", "hello.lamp.follow", {"door": "home.hall"}, r"home\.hall"),
            ("home.desk", "hello.lamp.follow", {"door": "home.attic"}, r"home\.attic"),
            ("home.desk", "hello.lamp.follow", {"door": "ghost.door"}, r"ghost\.door"),
            ("home.desk", "audio.speaker.set_volume", {"level": 1}, r"home\.desk"),
        ],
    )
    async def test_a_call_that_would_not_run_is_refused(
        self,
        tmp_path: Path,
        target: str,
        op: str,
        args: dict[str, JsonValue],
        error: str,
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            with pytest.raises(InvalidArguments, match=error):
                validate(hub, target, op, args)

    async def test_a_refused_argument_gives_an_issue_at_its_parameter(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _):
            with pytest.raises(InvalidArguments) as refused:
                validate(hub, "home.desk", "hello.lamp.set", {})

            assert refused.value.issues == (
                Issue(loc=("on",), type="missing", message="Field required", ctx={}),
            )

    async def test_a_call_on_a_stopped_connection_passes_once_its_arguments_parse(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _):
            await keep_down(hub, "home")

            validate(hub, "home.desk", "hello.lamp.set_white", {"kelvin": 99999})
            validate(hub, "home.desk", "hello.lamp.follow", {"door": "home.front"})
            validate(hub, "home", "hello.scan", {})
            with pytest.raises(InvalidArguments, match="kelvin"):
                validate(hub, "home.desk", "hello.lamp.set_white", {"kelvin": "warm"})

    async def test_a_call_on_a_disabled_connection_passes(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _):
            await hub.supervisor.set_enabled("home", False)

            validate(hub, "home.desk", "hello.lamp.set", {"on": True})
            validate(hub, "home", "hello.scan", {})

    async def test_a_call_on_a_restored_entity_passes(self, tmp_path: Path) -> None:
        await store_attic(tmp_path)

        async with supervising(tmp_path, PLUGINS) as hub:
            validate(hub, "attic.bulb", "hello.lamp.set", {"on": True})

    async def test_a_connection_of_another_plugin_is_refused(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _):
            await hub.start("other", "other", Other)
            await hub.supervisor.add("other", {}, connection="spare", enabled=False)

            for connection in ("other", "spare"):
                with pytest.raises(InvalidArguments, match=connection):
                    validate(hub, connection, "hello.scan", {})
