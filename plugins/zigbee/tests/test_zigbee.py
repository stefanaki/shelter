import stat
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter.supervisor import Health
from shelter_core import Change, InvalidArguments, OperationFailed, StateChanged
from shelter_zigbee import link
from shelter_zigbee.entities.device import OptionsChanged
from shelter_zigbee.entities.device_state import DeviceState, DeviceValue
from z2m_double import fixture, payloads
from zigbee_home import MQTT_UNIT, PORT, PROGRAMS, Z2M_UNIT, network, until

BULB = fixture("colour_bulb")
PLUG = fixture("metered_plug")
MOTION = fixture("motion_sensor")
LEAK = fixture("leak_sensor")
REMOTE = fixture("remote")
SWITCH = fixture("two_gang_switch")


def entity(ieee_address: str) -> str:
    return f"zigbee.{ieee_address}"


def value(values: list[DeviceValue], prop: str) -> JsonValue:
    return next(v.value for v in values if v.expose.property == prop)


# -- the processes --


async def test_both_programs_run_with_their_configs_and_the_password_only_in_files_and_env(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        settings = net.zigbee.settings
        assert settings.mqtt_password is not None
        password = settings.mqtt_password.get_secret_value()
        run = tmp_path / "run" / "processes" / "zigbee"
        data = tmp_path / "data" / "processes" / "zigbee"
        mqtt, z2m = net.unit(MQTT_UNIT), net.unit(Z2M_UNIT)
        assert mqtt.argv == ["/usr/sbin/mosquitto", "-c", str(run / "mosquitto.conf")]
        config = (run / "mosquitto.conf").read_text()
        assert "listener 1884 127.0.0.1\n" in config
        assert "allow_anonymous false\n" in config
        assert f"persistence_location {data}/mosquitto/\n" in config
        assert (run / "mosquitto.passwd").read_text().startswith("shelter:$7$101$")
        assert stat.S_IMODE((run / "mosquitto.passwd").stat().st_mode) == 0o600
        assert z2m.argv == ["/usr/bin/zigbee2mqtt"]
        assert z2m.env["ZIGBEE2MQTT_DATA"] == str(data / "z2m")
        assert z2m.env["ZIGBEE2MQTT_CONFIG_MQTT_SERVER"] == "mqtt://127.0.0.1:1884"
        assert z2m.env["ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD"] == password
        assert z2m.env["ZIGBEE2MQTT_CONFIG_SERIAL_PORT"] == PORT
        assert z2m.env["ZIGBEE2MQTT_CONFIG_ADVANCED_CHANNEL"] == "11"
        assert "ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER" not in z2m.env
        assert not any(password in arg for command in net.systemd.commands for arg in command)
        assert net.broker.logins[-1].password == password


async def test_the_channel_is_given_only_until_z2m_has_written_its_config(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add({"adapter_port": PORT, "channel": 15, "adapter": "ember"})
        assert net.unit(Z2M_UNIT).env["ZIGBEE2MQTT_CONFIG_ADVANCED_CHANNEL"] == "15"
        (tmp_path / "data" / "processes" / "zigbee" / "z2m" / "configuration.yaml").write_text("")

        await net.hub.supervisor.change(
            "zigbee", {"adapter_port": PORT, "channel": 20, "adapter": "ember"}
        )
        await net.hub.until_status("zigbee", "running")

        env = net.unit(Z2M_UNIT).env
        assert "ZIGBEE2MQTT_CONFIG_ADVANCED_CHANNEL" not in env
        assert env["ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER"] == "ember"


async def test_the_password_is_made_once(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        first = net.unit(Z2M_UNIT).env["ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD"]
        await net.hub.supervisor.set_enabled("zigbee", False)
        await net.hub.supervisor.set_enabled("zigbee", True)
        await net.hub.until_status("zigbee", "running")

        assert net.unit(Z2M_UNIT).env["ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD"] == first


async def test_a_z2m_folder_runs_with_node(tmp_path: Path) -> None:
    folder = tmp_path / "opt" / "zigbee2mqtt"
    folder.mkdir(parents=True)
    (folder / "index.js").write_text("")
    async with network(tmp_path) as net:
        await net.add({"adapter_port": PORT, "zigbee2mqtt": str(folder)})

        assert net.unit(Z2M_UNIT).argv == ["/usr/bin/node", str(folder / "index.js")]


@pytest.mark.parametrize(
    ("missing", "hint"),
    [
        ("mosquitto", "Mosquitto is not installed (looked for mosquitto)"),
        ("zigbee2mqtt", "Zigbee2MQTT is not installed (looked for zigbee2mqtt)"),
    ],
)
async def test_a_missing_program_fails_the_start_with_an_install_hint(
    tmp_path: Path, missing: str, hint: str
) -> None:
    programs = {name: path for name, path in PROGRAMS.items() if name != missing}
    async with network(tmp_path, programs=programs) as net:
        await net.hub.supervisor.add("zigbee", {"adapter_port": PORT})
        await net.hub.until_status("zigbee", "error")

        health = await net.hub.supervisor.health("zigbee")
        assert health.level == "error"
        assert health.problem is not None and hint in health.problem


async def test_a_z2m_folder_without_node_fails_the_start(tmp_path: Path) -> None:
    folder = tmp_path / "zigbee2mqtt"
    folder.mkdir()
    (folder / "index.js").write_text("")
    programs = {name: path for name, path in PROGRAMS.items() if name != "node"}
    async with network(tmp_path, programs=programs) as net:
        await net.hub.supervisor.add("zigbee", {"adapter_port": PORT, "zigbee2mqtt": str(folder)})
        await net.hub.until_status("zigbee", "error")

        health = await net.hub.supervisor.health("zigbee")
        assert health.problem is not None and "Node.js is not installed" in health.problem


# -- health --


async def test_health_follows_the_bridge_state(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert await net.hub.supervisor.health("zigbee") == Health(level="ok")

        error = f"Failed to start zigbee-herdsman: no adapter at {PORT}"

        await net.z2m.go_offline(error)

        health = await net.hub.until_health("zigbee", lambda h: h.level != "ok")
        assert health == Health(level="degraded", problem=f"Zigbee2MQTT is offline: {error}")


async def test_a_restarting_z2m_makes_health_degraded(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        net.systemd.exit(Z2M_UNIT, 1)

        health = await net.hub.until_health("zigbee", lambda h: h.level != "ok")
        assert health.level == "degraded"
        assert health.problem == "z2m: exited with code 1; restarting"


async def test_a_lost_broker_makes_health_degraded_until_the_link_is_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(link, "RETRY_FIRST", 0.01)
    monkeypatch.setattr(link, "RETRY_MAX", 0.01)
    async with network(tmp_path) as net:
        await net.add()
        net.broker.refusal = "connection refused"

        net.broker.drop("shelter-zigbee")

        health = await net.hub.until_health("zigbee", lambda h: h.problem == "connection refused")
        assert health.level == "degraded"
        net.broker.refusal = None
        await net.hub.until_health("zigbee", lambda h: h.level == "ok")


# -- requests --


async def test_a_failed_response_is_operation_failed(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.failing["permit_join"] = "adapter is busy"

        with pytest.raises(OperationFailed, match="adapter is busy"):
            await net.hub.call("zigbee", "zigbee.close_network")


# -- the device entities --


async def test_each_recorded_device_is_a_device_entity_with_its_facts(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        devices = net.hub.registry.entities("zigbee.device")
        assert sorted(info.id for info in devices) == sorted(
            entity(d.ieee_address) for d in net.z2m.devices
        )
        for recorded in net.z2m.devices:
            state = net.device(recorded.ieee_address)
            definition = recorded.device["definition"]
            assert isinstance(definition, dict)
            assert state.info.model == definition["model"]
            assert state.info.interview_state == "SUCCESSFUL"
            assert state.link_quality == recorded.state["linkquality"]
            assert state.battery == recorded.state.get("battery")
            status = net.hub.registry.state(entity(recorded.ieee_address))
            assert status is not None and status.status == "live"
        info = net.hub.registry.info(entity(PLUG.ieee_address))
        assert info is not None and info.name == "Washing machine"


async def test_a_device_splits_its_settings_from_its_values(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        plug = net.device(PLUG.ieee_address)
        assert value(plug.values, "device_temperature") == 32
        assert value(plug.values, "consumer_connected") is True
        assert value(plug.config, "power_outage_memory") is True
        assert "power" not in plug.writable
        assert {"state", "overload_protection", "auto_off"} <= set(plug.writable)
        assert [o.expose.property for o in plug.options][:2] == [
            "power_calibration",
            "power_precision",
        ]
        motion = net.device(MOTION.ieee_address)
        assert value(motion.config, "motion_sensitivity") == "medium"
        assert value(motion.values, "led_indication") is False
        assert not any(v.expose.property == "battery" for v in motion.values)


async def test_an_unavailable_device_is_offline_with_its_last_state(tmp_path: Path) -> None:
    door = entity(fixture("door_sensor").ieee_address)
    async with network(tmp_path) as net:
        await net.add()
        reported: list[str] = []

        def watch(change: Change) -> None:
            if isinstance(change, StateChanged):
                reported.append(change.new.status)

        net.hub.registry.watch(watch, entity=door)

        await net.z2m.publish("Back door/availability", {"state": "offline"})
        await net.z2m.publish("Back door", {"contact": False})
        await until(lambda: reported)

        state = net.hub.registry.state(door)
        assert state is not None and state.status == "offline"
        assert isinstance(state.value, DeviceState) and state.value.battery == 100
        await net.z2m.publish("Back door/availability", {"state": "online"})
        await until(lambda: reported[-1:] == ["live"])
        assert reported == ["offline", "live"]


async def test_a_battery_reading_out_of_range_is_left_out(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish("Back door", {"battery": 127.5, "linkquality": 40})

        door = fixture("door_sensor").ieee_address
        await until(lambda: net.device(door).link_quality == 40)
        assert net.device(door).battery is None
        assert await net.hub.status("zigbee") == "running"


async def test_an_action_is_no_value_of_the_device(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish(
            "Bedside remote", {"action": "on_press", "action_duration": 0, "linkquality": 33}
        )

        await until(lambda: net.device(REMOTE.ieee_address).link_quality == 33)
        remote = net.device(REMOTE.ieee_address)
        assert not any(v.expose.property in ("action", "action_duration") for v in remote.values)


async def test_set_value_sends_the_property_to_the_device(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(
            entity(PLUG.ieee_address),
            "zigbee.device.set_value",
            {"property": "state", "value": "OFF"},
        )
        await net.hub.call(
            entity(SWITCH.ieee_address),
            "zigbee.device.set_value",
            {"property": "state_left", "value": "TOGGLE"},
        )
        await net.hub.call(
            entity(BULB.ieee_address),
            "zigbee.device.set_value",
            {"property": "color", "value": {"x": 0.3, "y": 0.3}},
        )

        await until(lambda: len(net.z2m.sets) == 3)
        assert payloads(net.z2m.sets, "Washing machine") == [{"state": "OFF"}]
        assert payloads(net.z2m.sets, "Kitchen switch") == [{"state_left": "TOGGLE"}]
        assert payloads(net.z2m.sets, "Living room lamp") == [{"color": {"x": 0.3, "y": 0.3}}]


@pytest.mark.parametrize(
    ("device", "prop", "bad"),
    [
        ("metered_plug", "power", 10),
        ("colour_bulb", "brightness", 300),
        ("colour_bulb", "power_on_behavior", "sometimes"),
        ("metered_plug", "state", "MAYBE"),
        ("colour_bulb", "color", {"z": 1}),
    ],
)
async def test_set_value_refuses_what_the_device_does_not_take(
    tmp_path: Path, device: str, prop: str, bad: JsonValue
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(
                entity(fixture(device).ieee_address),
                "zigbee.device.set_value",
                {"property": prop, "value": bad},
            )
        assert net.z2m.sets == []


@pytest.mark.parametrize(
    ("op", "args", "topic", "sent"),
    [
        (
            "rename",
            {"name": "Hall lamp"},
            "device/rename",
            {"from": BULB.ieee_address, "to": "Hall lamp"},
        ),
        ("interview", {}, "device/interview", {"id": BULB.ieee_address}),
        ("configure", {}, "device/configure", {"id": BULB.ieee_address}),
        (
            "set_options",
            {"options": {"transition": 2}},
            "device/options",
            {"id": BULB.ieee_address, "options": {"transition": 2}},
        ),
        (
            "remove",
            {"force": True},
            "device/remove",
            {"id": BULB.ieee_address, "force": True, "block": False},
        ),
    ],
)
async def test_each_admin_operation_sends_its_request_and_maps_a_failure(
    tmp_path: Path, op: str, args: dict[str, JsonValue], topic: str, sent: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        target = entity(BULB.ieee_address)

        net.z2m.failing[topic] = "device did not answer"
        with pytest.raises(OperationFailed, match="device did not answer"):
            await net.hub.call(target, f"zigbee.device.{op}", args, confirmed=True)
        del net.z2m.failing[topic]

        await net.hub.call(target, f"zigbee.device.{op}", args, confirmed=True)

        assert net.z2m.request(topic) == [sent, sent]


async def test_a_rename_keeps_the_entity_id_under_the_new_name(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        target = entity(BULB.ieee_address)

        await net.hub.call(target, "zigbee.device.rename", {"name": "Hall lamp"})

        def renamed() -> bool:
            info = net.hub.registry.info(target)
            return info is not None and info.name == "Hall lamp"

        await until(renamed)
        assert net.device(BULB.ieee_address).info.model == "9290022166"


async def test_a_removed_device_leaves_its_entity(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(entity(LEAK.ieee_address), "zigbee.device.remove", {}, confirmed=True)

        await until(lambda: not net.known(LEAK.ieee_address))


async def test_set_options_refuses_an_option_the_device_does_not_have(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match="no option 'speed'"):
            await net.hub.call(
                entity(BULB.ieee_address), "zigbee.device.set_options", {"options": {"speed": 1}}
            )
        with pytest.raises(InvalidArguments):
            await net.hub.call(
                entity(MOTION.ieee_address),
                "zigbee.device.set_options",
                {"options": {"illuminance_raw": "yes"}},
            )


def option(state: DeviceState, prop: str) -> JsonValue:
    return value(state.options, prop)


async def test_a_device_shows_its_options_as_zigbee2mqtt_keeps_them(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        plug = net.device(PLUG.ieee_address)
        assert option(plug, "power_calibration") == 2.5
        assert option(plug, "power_precision") == 1
        # Not set: Zigbee2MQTT uses its default.
        assert option(plug, "energy_calibration") is None
        assert plug.restart_required is False
        motion = net.device(MOTION.ieee_address)
        assert option(motion, "no_occupancy_since") == [10, 60]
        assert option(motion, "illuminance_raw") is True
        assert option(net.device(REMOTE.ieee_address), "simulated_brightness") == {
            "delta": 20,
            "interval": 200,
        }


async def test_set_options_shows_the_new_value_and_whether_it_waits_for_a_restart(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        target = entity(PLUG.ieee_address)

        changed = await net.hub.call(
            target, "zigbee.device.set_options", {"options": {"power_precision": 2}}
        )

        assert changed == OptionsChanged(restart_required=False)
        await until(lambda: option(net.device(PLUG.ieee_address), "power_precision") == 2)
        assert option(net.device(PLUG.ieee_address), "power_calibration") == 2.5

        # Another change, through Zigbee2MQTT's frontend, waits for a restart.
        net.z2m.restart_required = True
        changed = await net.hub.call(
            target, "zigbee.device.set_options", {"options": {"energy_precision": 1}}
        )

        assert changed == OptionsChanged(restart_required=True)
        await until(lambda: net.device(PLUG.ieee_address).restart_required)
        assert net.device(MOTION.ieee_address).restart_required


async def test_set_options_with_null_puts_back_the_default(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(
            entity(PLUG.ieee_address),
            "zigbee.device.set_options",
            {"options": {"power_calibration": None}},
        )

        await until(lambda: option(net.device(PLUG.ieee_address), "power_calibration") is None)
        assert net.z2m.request("device/options") == [
            {"id": PLUG.ieee_address, "options": {"power_calibration": None}}
        ]


async def test_identify_makes_the_device_identify_itself_if_it_can(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(entity(MOTION.ieee_address), "zigbee.device.identify")

        await until(lambda: net.z2m.sets)
        assert payloads(net.z2m.sets, "Hall motion") == [{"identify": "identify"}]
        with pytest.raises(InvalidArguments, match="cannot identify itself"):
            await net.hub.call(entity(LEAK.ieee_address), "zigbee.device.identify")
