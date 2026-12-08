# Zigbee

Zigbee devices through Zigbee2MQTT. `docs/zigbee/plugin.md` is the spec.

## On the hub

Install Mosquitto (`sudo dnf install mosquitto`; Raspberry Pi OS: `sudo apt install
mosquitto`) and leave its own service off. Install Zigbee2MQTT as its
[guide](https://www.zigbee2mqtt.io/guide/installation/01_linux.html) says. Then add a
Zigbee connection and pick the coordinator's port. The connection runs both programs.

## Without a coordinator

`tests/z2m-simulator` stands in for Zigbee2MQTT: it plays the devices of
`tests/fixtures/` through the connection's own Mosquitto. Mosquitto must be installed.

1. Run the hub from this checkout (`uv run shelter serve`).
2. Add a Zigbee connection. Set **Coordinator** to any path, such as `/dev/null`, and
   **Zigbee2MQTT program** to the full path of `plugins/zigbee/tests/z2m-simulator`.
3. The connection starts Mosquitto and the simulator, and shows the recorded devices.

The simulator answers every request as Zigbee2MQTT does when it succeeds. The door sensor
stays out of the network until the network is opened, and then joins, so the Pairing page
has a join to show. It starts with a change that waits for a restart, as after a device's
throttle was changed in Zigbee2MQTT's own frontend, so the plugin's pages show the restart
card until it restarts. It is a dev tool and never runs on the home.

## The fixtures

Each file in `tests/fixtures/` is a device's entry in `bridge/devices`, as Zigbee2MQTT
makes it from its device library, with its endpoints, their clusters and bindings, and a
state the device publishes.
`tests/fixtures/generate.cjs` writes them; its first lines say how to run it, and `make fmt`
formats what it writes. The files in the repository came from zigbee-herdsman-converters
26.125.0 and zigbee-herdsman 11.2.0 (Zigbee2MQTT 2.14.3).

`tests/bridge_info.json` is Zigbee2MQTT's `bridge/info` for those devices, some of their
options set, and `tests/device_options.json` its answer to a change of an option. Zigbee2MQTT
2.14.3's own bridge publishes both: `tests/fixtures/generate_info.cjs` runs it, and its first
lines say how.
