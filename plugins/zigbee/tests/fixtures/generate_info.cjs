// Writes two files beside the fixtures folder, each as Zigbee2MQTT's own bridge publishes it
// from a configuration that sets some options of the fixtures' devices:
// - `bridge_info.json`: its `bridge/info`, without `os`, which describes the machine that
//   runs this, and `config_schema`, which the plugin does not read;
// - `device_options.json`: its answer to a `device/options` request that changes an option
//   of the metered plug.
// A stand-in coordinator answers for the radio.
//
// Run it from a folder where `npm i zigbee2mqtt@2.14.3` has installed Zigbee2MQTT:
//   node <this file> <the tests folder>
const fs = require("fs");
const os = require("os");
const path = require("path");
const out = process.argv[2];
// A fixed folder, as its path shows in the configuration.
const data = path.join(os.tmpdir(), "zigbee2mqtt-info");
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data);
process.env.ZIGBEE2MQTT_DATA = data;
const z2m = (module) =>
  require(
    require.resolve(`zigbee2mqtt/dist/${module}`, { paths: [process.cwd()] }),
  );

// The options each fixture device has, by its fixture's name.
const OPTIONS = {
  dimmer: { transition: 1.5 },
  metered_plug: { power_calibration: 2.5, power_precision: 1 },
  motion_sensor: { no_occupancy_since: [10, 60], illuminance_raw: true },
  radiator_valve: { thermostat_unit: "celsius" },
  remote: { simulated_brightness: { delta: 20, interval: 200 } },
};
const COORDINATOR = "0x00124b0000000000";

/** The fixtures' devices as `bridge/devices` lists them, with their fixture's name. */
function fixtures() {
  const folder = path.join(out, "fixtures");
  return fs
    .readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({
      name: file.slice(0, -".json".length),
      device: JSON.parse(fs.readFileSync(path.join(folder, file))).device,
    }));
}

function recorded() {
  return Object.fromEntries(
    fixtures().map(({ device }) => [device.ieee_address, device]),
  );
}

function devicesSection() {
  return Object.fromEntries(
    fixtures().map(({ name, device }) => [
      device.ieee_address,
      { friendly_name: device.friendly_name, ...OPTIONS[name] },
    ]),
  );
}

function yamlOf(settings) {
  // JSON is YAML: Zigbee2MQTT reads it as its configuration.
  return JSON.stringify(settings, null, 2) + "\n";
}

const standIn = {
  getCoordinatorVersion: async () => ({
    type: "zStack3x0",
    meta: { revision: 20230507, transportrev: 2, product: 1 },
  }),
  getNetworkParameters: async () => ({
    panID: 6754,
    extendedPanID: "0xdddddddddddddddd",
    channel: 11,
  }),
  firstCoordinatorEndpoint: () => ({ deviceIeeeAddress: COORDINATOR }),
  getPermitJoin: () => false,
  getPermitJoinEnd: () => undefined,
  isStopping: () => false,
  devicesIterator: function* () {},
  resolveEntity: (ieeeAddr) => {
    const Device = z2m("model/device").default;
    const device = new Device({ ieeeAddr, type: "Router" });
    device.definition = { options: recorded()[ieeeAddr].definition.options };
    return device;
  },
  groupsIterator: function* () {},
};

(async () => {
  fs.writeFileSync(
    path.join(data, "configuration.yaml"),
    yamlOf({
      version: 5,
      mqtt: { base_topic: "zigbee2mqtt", server: "mqtt://localhost:1885" },
      serial: { port: "/dev/ttyACM0", adapter: "zstack" },
      advanced: { channel: 11, log_output: ["console"] },
      frontend: { enabled: false },
      homeassistant: { enabled: false },
      devices: devicesSection(),
    }),
  );
  const logger = z2m("util/logger").default;
  logger.init();
  const EventBus = z2m("eventBus").default;
  const Bridge = z2m("extension/bridge").default;
  const published = [];
  const mqtt = {
    info: { version: 4, server: "mqtt://localhost:1885" },
    publish: async (topic, payload) => published.push({ topic, payload }),
  };
  const bridge = new Bridge(
    standIn,
    mqtt,
    {},
    async () => undefined,
    new EventBus(),
    async () => undefined,
    async () => undefined,
    async () => undefined,
  );
  await bridge.start();
  const info = published.filter((message) => message.topic === "bridge/info");
  const payload = JSON.parse(info.at(-1).payload);
  delete payload.os;
  delete payload.config_schema;
  fs.writeFileSync(
    path.join(out, "bridge_info.json"),
    JSON.stringify(payload, null, 2) + "\n",
  );
  const plug = fixtures().find(({ name }) => name === "metered_plug").device
    .ieee_address;
  const answer = await bridge.deviceOptions({
    id: plug,
    options: { power_precision: 2 },
    transaction: "1",
  });
  fs.writeFileSync(
    path.join(out, "device_options.json"),
    JSON.stringify(answer, null, 2) + "\n",
  );
  await bridge.stop();
  fs.rmSync(data, { recursive: true });
  process.exit(0);
})();
