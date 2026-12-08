from pathlib import Path
from typing import Literal

import pytest
from pydantic import BaseModel, JsonValue
from shelter_core import Call, InvalidArguments, OperationFailed, Range
from shelter_zigbee.entities.group import Group, GroupState
from shelter_zigbee.entities.light import LightState
from shelter_zigbee.entities.switch import SwitchState
from shelter_zigbee.operations import GroupCreated
from z2m_double import COORDINATOR, Json, fixture, payloads
from zigbee_home import Network, network, until

BULB = fixture("colour_bulb")
DIMMER = fixture("dimmer")
PLUG = fixture("metered_plug")
SWITCH = fixture("two_gang_switch")

DOWNSTAIRS = "zigbee.group-1"
BULB_LIGHT = f"zigbee.{BULB.ieee_address}-light"
DIMMER_LIGHT = f"zigbee.{DIMMER.ieee_address}-light"
PLUG_SWITCH = f"zigbee.{PLUG.ieee_address}-switch"
LEFT = f"zigbee.{SWITCH.ieee_address}-switch-left"


def group(net: Network, entity_id: str = DOWNSTAIRS) -> GroupState:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, GroupState), entity_id
    return state.value


def name(net: Network, entity_id: str) -> str | None:
    info = net.hub.registry.info(entity_id)
    return info.name if info is not None else None


def switch_group(members: list[JsonValue]) -> Json:
    return {"id": 2, "friendly_name": "Machines", "members": members}


async def test_a_group_shows_the_union_of_its_members(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        assert name(net, DOWNSTAIRS) == "Downstairs"
        assert group(net) == GroupState(
            group_id=1,
            kind="light",
            on=True,
            brightness=71,
            color=None,
            color_temp=2732,
            color_temp_range=Range(min=2000, max=6536),
            members=[BULB_LIGHT, DIMMER_LIGHT],
        )


async def test_a_groups_state_follows_its_members(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        await net.z2m.publish("Hall bulb", {"state": "ON", "brightness": 254})
        await until(lambda: group(net).brightness == 86)

        await net.z2m.publish("Hall bulb", {"state": "OFF"})
        await net.z2m.publish("Living room lamp", {"state": "OFF"})
        await until(lambda: group(net).on is False)
        assert group(net).brightness is None

        await net.z2m.publish("Living room lamp/availability", {"state": "offline"})
        await net.z2m.publish("Hall bulb/availability", {"state": "offline"})
        await until(lambda: group(net).on is None)
        assert group(net).members == [BULB_LIGHT, DIMMER_LIGHT]


async def test_set_sends_one_request_to_the_group(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        await net.hub.call(
            DOWNSTAIRS,
            "zigbee.group.set",
            {"on": True, "brightness": 50, "color_temp": 4000, "transition": 1},
        )
        await net.hub.call(DOWNSTAIRS, "zigbee.group.toggle")

        await until(lambda: len(net.z2m.sets) == 2)
        assert payloads(net.z2m.sets, "Downstairs") == [
            {"state": "ON", "brightness": 127, "color_temp": 250, "transition": 1},
            {"state": "TOGGLE"},
        ]
        with pytest.raises(InvalidArguments):
            await net.hub.call(DOWNSTAIRS, "zigbee.group.set", {"color_temp": 7000})


async def test_a_group_of_switches_only_switches(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        net.z2m.groups.append(
            switch_group(
                [
                    {"ieee_address": PLUG.ieee_address, "endpoint": PLUG.endpoint(None)},
                    {"ieee_address": SWITCH.ieee_address, "endpoint": SWITCH.endpoint("left")},
                ]
            )
        )
        await net.z2m.publish_groups()
        await net.add()
        await until(lambda: net.hub.registry.state("zigbee.group-2") is not None)

        machines = group(net, "zigbee.group-2")
        assert (machines.kind, machines.on, machines.members) == (
            "switch",
            True,
            [PLUG_SWITCH, LEFT],
        )
        with pytest.raises(InvalidArguments, match="not a group of lights"):
            await net.hub.call("zigbee.group-2", "zigbee.group.set", {"brightness": 10})
        await net.hub.call("zigbee.group-2", "zigbee.group.set", {"on": False})
        await until(lambda: net.z2m.sets)
        assert payloads(net.z2m.sets, "Machines") == [{"state": "OFF"}]


@pytest.mark.parametrize("kelvin", [0, 3000])
async def test_a_group_without_a_colour_temperature_refuses_one(
    tmp_path: Path, kelvin: int
) -> None:
    async with network(tmp_path) as net:
        net.z2m.groups.append(
            {
                "id": 2,
                "friendly_name": "Hall",
                "members": [
                    {"ieee_address": DIMMER.ieee_address, "endpoint": DIMMER.endpoint(None)}
                ],
            }
        )
        await net.z2m.publish_groups()
        await net.add()
        await until(lambda: net.hub.registry.state("zigbee.group-2") is not None)

        with pytest.raises(InvalidArguments):
            await net.hub.call("zigbee.group-2", "zigbee.group.set", {"color_temp": kelvin})
        assert net.z2m.sets == []


async def test_a_group_captures_its_state(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        entity = net.hub.registry.entity(DOWNSTAIRS)

        assert isinstance(entity, Group)
        assert entity.capture() == Call(
            target=DOWNSTAIRS,
            op="zigbee.group.set",
            args={"on": True, "brightness": 71, "color_temp": 2732},
        )


@pytest.mark.parametrize(
    ("op", "args", "topic", "sent"),
    [
        ("create_group", {"name": "Upstairs"}, "group/add", {"friendly_name": "Upstairs"}),
        (
            "create_group",
            {"name": "Upstairs", "group_id": 7},
            "group/add",
            {"friendly_name": "Upstairs", "id": 7},
        ),
        (
            "rename_group",
            {"group": DOWNSTAIRS, "name": "Ground floor"},
            "group/rename",
            {"from": "Downstairs", "to": "Ground floor"},
        ),
        ("delete_group", {"group": DOWNSTAIRS}, "group/remove", {"id": "Downstairs"}),
        (
            "add_to_group",
            {"group": DOWNSTAIRS, "member": LEFT},
            "group/members/add",
            {"group": "Downstairs", "device": SWITCH.ieee_address, "endpoint": "left"},
        ),
        (
            "remove_from_group",
            {"group": DOWNSTAIRS, "member": DIMMER_LIGHT},
            "group/members/remove",
            {"group": "Downstairs", "device": DIMMER.ieee_address},
        ),
    ],
)
async def test_each_group_operation_sends_its_request_and_maps_a_failure(
    tmp_path: Path, op: str, args: dict[str, JsonValue], topic: str, sent: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        net.z2m.failing[topic] = "no such group"
        with pytest.raises(OperationFailed, match="no such group"):
            await net.hub.call("zigbee", f"zigbee.{op}", args)
        del net.z2m.failing[topic]

        await net.hub.call("zigbee", f"zigbee.{op}", args)

        assert net.z2m.request(topic) == [sent, sent]


async def test_groups_come_and_go_with_bridge_groups(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        created = await net.hub.call("zigbee", "zigbee.create_group", {"name": "Kitchen"})
        assert created == GroupCreated(group="zigbee.group-2", group_id=2)
        await until(lambda: net.hub.registry.state("zigbee.group-2") is not None)
        assert group(net, "zigbee.group-2").kind is None

        await net.hub.call(
            "zigbee", "zigbee.add_to_group", {"group": "zigbee.group-2", "member": LEFT}
        )
        await until(lambda: group(net, "zigbee.group-2").members == [LEFT])

        await net.hub.call(
            "zigbee", "zigbee.rename_group", {"group": "zigbee.group-2", "name": "Cooking"}
        )
        await until(lambda: name(net, "zigbee.group-2") == "Cooking")
        assert group(net, "zigbee.group-2").members == [LEFT]

        await net.hub.call("zigbee", "zigbee.delete_group", {"group": "zigbee.group-2"})
        await until(lambda: net.hub.registry.state("zigbee.group-2") is None)


@pytest.mark.parametrize(
    ("op", "args", "error"),
    [
        ("rename_group", {"group": BULB_LIGHT, "name": "X"}, "not a group"),
        ("delete_group", {"group": "other.group-1"}, "not a group"),
        ("add_to_group", {"group": DOWNSTAIRS, "member": DOWNSTAIRS}, "not a light or a switch"),
        (
            "add_to_group",
            {"group": DOWNSTAIRS, "member": f"zigbee.{BULB.ieee_address}"},
            "not a light or a switch",
        ),
    ],
)
async def test_a_group_operation_refuses_what_is_not_a_group_or_a_member(
    tmp_path: Path, op: str, args: dict[str, JsonValue], error: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        with pytest.raises(InvalidArguments, match=error):
            await net.hub.call("zigbee", f"zigbee.{op}", args)
        assert net.z2m.requests == []


async def test_create_group_takes_the_id_it_is_given_and_refuses_one_in_use(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        created = await net.hub.call(
            "zigbee", "zigbee.create_group", {"name": "Upstairs", "group_id": 7}
        )

        assert created == GroupCreated(group="zigbee.group-7", group_id=7)
        await until(lambda: name(net, "zigbee.group-7") == "Upstairs")
        with pytest.raises(InvalidArguments, match="group ID 7 is taken"):
            await net.hub.call("zigbee", "zigbee.create_group", {"name": "Attic", "group_id": 7})
        assert net.z2m.request("group/add") == [{"friendly_name": "Upstairs", "id": 7}]


@pytest.mark.parametrize("group_id", [0, 65528])
async def test_create_group_refuses_an_id_zigbee_does_not_give_a_group(
    tmp_path: Path, group_id: int
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match="group_id"):
            await net.hub.call(
                "zigbee", "zigbee.create_group", {"name": "Upstairs", "group_id": group_id}
            )
        assert net.z2m.request("group/add") == []


# -- names --


class RefusedName(BaseModel):
    name: str
    why: Literal["empty", "long", "slash", "number", "wildcard", "control"]


class GroupNames(BaseModel):
    accepted: list[str]
    refused: list[RefusedName]


# The names Zigbee2MQTT takes for a group and those it refuses. The UI's check reads the same
# file, so the two cannot drift.
GROUP_NAMES = GroupNames.model_validate_json(
    (Path(__file__).parent / "group_names.json").read_bytes()
)
WHY = {
    "empty": "at least 1 character",
    "long": "at most 100 characters",
    "slash": "start or end with /",
    "number": "end with / and a number",
    "wildcard": r"\+ or #",
    "control": "control character",
}


@pytest.mark.parametrize("wanted", GROUP_NAMES.accepted)
async def test_a_new_group_takes_a_name_zigbee2mqtt_takes(tmp_path: Path, wanted: str) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        await net.hub.call("zigbee", "zigbee.create_group", {"name": wanted})

        assert net.z2m.request("group/add") == [{"friendly_name": wanted}]


@pytest.mark.parametrize("wanted", GROUP_NAMES.accepted)
async def test_a_group_is_renamed_to_a_name_zigbee2mqtt_takes(tmp_path: Path, wanted: str) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        await net.hub.call("zigbee", "zigbee.rename_group", {"group": DOWNSTAIRS, "name": wanted})

        assert net.z2m.request("group/rename") == [{"from": "Downstairs", "to": wanted}]


@pytest.mark.parametrize("refused", GROUP_NAMES.refused)
async def test_a_name_zigbee2mqtt_refuses_is_refused_before_it_is_sent(
    tmp_path: Path, refused: RefusedName
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        with pytest.raises(InvalidArguments, match=WHY[refused.why]):
            await net.hub.call("zigbee", "zigbee.create_group", {"name": refused.name})
        with pytest.raises(InvalidArguments, match=WHY[refused.why]):
            await net.hub.call(
                "zigbee", "zigbee.rename_group", {"group": DOWNSTAIRS, "name": refused.name}
            )
        assert net.z2m.requests == []


@pytest.mark.parametrize(
    "taken",
    ["Downstairs", "Hall bulb", BULB.ieee_address, "1", "Coordinator", "coordinator", COORDINATOR],
    ids=[
        "a group's name",
        "a device's name",
        "a device's address",
        "a group's ID",
        "the coordinator's name",
        "the coordinator's name in any case",
        "the coordinator's address",
    ],
)
async def test_a_name_zigbee2mqtt_finds_a_device_or_a_group_by_is_taken(
    tmp_path: Path, taken: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)
        await net.hub.call("zigbee", "zigbee.create_group", {"name": "Kitchen"})
        await until(lambda: net.hub.registry.state("zigbee.group-2") is not None)

        with pytest.raises(InvalidArguments, match="is taken"):
            await net.hub.call("zigbee", "zigbee.create_group", {"name": taken})
        with pytest.raises(InvalidArguments, match="is taken"):
            await net.hub.call(
                "zigbee", "zigbee.rename_group", {"group": "zigbee.group-2", "name": taken}
            )
        assert net.z2m.request("group/add") == [{"friendly_name": "Kitchen"}]
        assert net.z2m.request("group/rename") == []


BULB_DEVICE = f"zigbee.{BULB.ieee_address}"


@pytest.mark.parametrize("wanted", GROUP_NAMES.accepted)
async def test_a_device_is_renamed_to_a_name_zigbee2mqtt_takes(tmp_path: Path, wanted: str) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(BULB_DEVICE) is not None)

        await net.hub.call(BULB_DEVICE, "zigbee.device.rename", {"name": wanted})

        assert net.z2m.request("device/rename") == [{"from": BULB.ieee_address, "to": wanted}]


@pytest.mark.parametrize("refused", GROUP_NAMES.refused)
async def test_a_device_name_zigbee2mqtt_refuses_is_refused_before_it_is_sent(
    tmp_path: Path, refused: RefusedName
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(BULB_DEVICE) is not None)

        with pytest.raises(InvalidArguments, match=WHY[refused.why]):
            await net.hub.call(BULB_DEVICE, "zigbee.device.rename", {"name": refused.name})
        assert net.z2m.requests == []


@pytest.mark.parametrize(
    "taken",
    ["Downstairs", "Hall bulb", DIMMER.ieee_address, "1", "COORDINATOR", COORDINATOR],
    ids=[
        "a group's name",
        "a device's name",
        "a device's address",
        "a group's ID",
        "the coordinator's name",
        "the coordinator's address",
    ],
)
async def test_a_device_may_not_take_a_name_zigbee2mqtt_finds_another_by(
    tmp_path: Path, taken: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(BULB_DEVICE) is not None)
        await until(lambda: net.hub.registry.state(DOWNSTAIRS) is not None)

        with pytest.raises(InvalidArguments, match="is taken"):
            await net.hub.call(BULB_DEVICE, "zigbee.device.rename", {"name": taken})
        assert net.z2m.request("device/rename") == []


# -- members --


async def test_a_light_and_a_switch_name_the_endpoint_they_are_made_from(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(LEFT) is not None)
        await until(lambda: net.hub.registry.state(BULB_LIGHT) is not None)

        left = net.hub.registry.state(LEFT)
        bulb = net.hub.registry.state(BULB_LIGHT)

        assert left is not None and isinstance(left.value, SwitchState)
        assert left.value.endpoint == "left"
        assert bulb is not None and isinstance(bulb.value, LightState)
        assert bulb.value.endpoint is None
