// Writes one fixture per device: its entry in Zigbee2MQTT's `bridge/devices`, made as
// Zigbee2MQTT makes it from its device library, the endpoint Zigbee2MQTT takes when a
// request names none, and a state the device publishes.
//
// The library has no interviews, so each device's endpoints, their clusters and their
// bindings are written below by hand, as such a device answers its interview and its
// configuration binds it, without its maker's own clusters. Zigbee2MQTT names an endpoint
// from its definition, as it does in `bridge/devices`.
//
// Run it from a folder where `npm i zigbee-herdsman-converters` has installed the library and
// zigbee-herdsman with it:
//   node <this file> <the fixtures folder>
const fs = require("fs");
const path = require("path");
const library = (name) =>
  require(require.resolve(name, { paths: [process.cwd()] }));
const zhc = library("zigbee-herdsman-converters");
const { Zcl } = library("zigbee-herdsman");
// The coordinator of the recorded network, as `bridge/info` names it.
const COORDINATOR = "0x00124b0000000000";
const GREEN_POWER = { ID: 242, input: [0x0021], output: [0x0021] };
// By fixture: each endpoint's input and output clusters by ID, and its bindings as
// [cluster, target]; a target is the coordinator or a device's endpoint by fixture.
const ENDPOINTS = {
  colour_bulb: [
    {
      ID: 11,
      input: [0x0000, 0x0003, 0x0004, 0x0005, 0x0006, 0x0008, 0x0300, 0x1000],
      output: [0x0019],
      binds: [
        ["genOnOff", "coordinator"],
        ["genLevelCtrl", "coordinator"],
        ["lightingColorCtrl", "coordinator"],
      ],
    },
    GREEN_POWER,
  ],
  dimmer: [
    {
      ID: 1,
      input: [0x0000, 0x0003, 0x0004, 0x0005, 0x0006, 0x0008, 0x1000],
      output: [0x0005, 0x0019, 0x0020, 0x1000],
      binds: [
        ["genOnOff", "coordinator"],
        ["genLevelCtrl", "coordinator"],
      ],
    },
    GREEN_POWER,
  ],
  metered_plug: [
    {
      ID: 1,
      input: [0x0000, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0702, 0x0b04],
      output: [0x000a, 0x0019],
    },
    GREEN_POWER,
  ],
  two_gang_switch: [
    {
      ID: 1,
      input: [0x0000, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0012, 0x0702],
      output: [0x000a, 0x0019],
    },
    { ID: 2, input: [0x0004, 0x0005, 0x0006, 0x0012], output: [] },
    { ID: 21, input: [0x000c], output: [] },
    GREEN_POWER,
  ],
  blind: [
    {
      ID: 1,
      input: [0x0000, 0x0001, 0x0003, 0x0004, 0x0005, 0x0020, 0x0102],
      output: [0x0019],
      binds: [
        ["genPowerCfg", "coordinator"],
        ["closuresWindowCovering", "coordinator"],
      ],
    },
  ],
  lock: [
    {
      ID: 1,
      input: [0x0000, 0x0001, 0x0003, 0x0009, 0x0020, 0x0101],
      output: [0x000a, 0x0019],
      binds: [
        ["closuresDoorLock", "coordinator"],
        ["genPowerCfg", "coordinator"],
      ],
    },
  ],
  radiator_valve: [
    {
      ID: 1,
      input: [0x0000, 0x0001, 0x0003, 0x000a, 0x0020, 0x0201, 0x0204, 0x0b05],
      output: [0x0019],
      binds: [
        ["genPowerCfg", "coordinator"],
        ["hvacThermostat", "coordinator"],
      ],
    },
  ],
  water_valve: [
    {
      ID: 1,
      input: [0x0000, 0x0001, 0x0003, 0x0004, 0x0005, 0x0006, 0x0008],
      output: [0x0019],
      binds: [
        ["genOnOff", "coordinator"],
        ["genPowerCfg", "coordinator"],
      ],
    },
  ],
  motion_sensor: [
    {
      ID: 1,
      input: [0x0000],
      output: [0x0000, 0x0003, 0x0004, 0x0005, 0x0006, 0x0008],
      binds: [["genOnOff", { device: "dimmer", endpoint: 1 }]],
    },
    {
      ID: 2,
      input: [0x0000, 0x0001, 0x0003, 0x0400, 0x0402, 0x0406],
      output: [0x0019],
      binds: [
        ["genPowerCfg", "coordinator"],
        ["msOccupancySensing", "coordinator"],
        ["msIlluminanceMeasurement", "coordinator"],
        ["msTemperatureMeasurement", "coordinator"],
      ],
    },
  ],
  door_sensor: [
    { ID: 1, input: [0x0000, 0x0003, 0x0006], output: [0x0000, 0x0004] },
  ],
  leak_sensor: [
    { ID: 1, input: [0x0000, 0x0001, 0x0003, 0x0500], output: [0x0019] },
  ],
  remote: [
    {
      ID: 1,
      input: [0x0000],
      output: [0x0000, 0x0003, 0x0004, 0x0005, 0x0006, 0x0008],
      binds: [
        ["genOnOff", "coordinator"],
        ["genLevelCtrl", "coordinator"],
        ["genScenes", "coordinator"],
      ],
    },
    {
      ID: 2,
      input: [0x0000, 0x0001, 0x0003],
      output: [0x0019],
      binds: [["genPowerCfg", "coordinator"]],
    },
  ],
  siren: [
    {
      ID: 1,
      input: [0x0000, 0x0001, 0x0003, 0x0500, 0x0502],
      output: [0x0019],
    },
  ],
};
const LINKQUALITY = new zhc.Numeric("linkquality", zhc.access.STATE)
  .withUnit("lqi")
  .withDescription("Link quality (signal strength)")
  .withValueMin(0)
  .withValueMax(255)
  .withCategory("diagnostic");
const out = process.argv[2];
const devices = [
  [
    "colour_bulb",
    "LCA001",
    "Signify Netherlands B.V.",
    "Router",
    "Mains (single phase)",
    "Living room lamp",
    {
      state: "ON",
      brightness: 180,
      color_temp: 366,
      color_mode: "color_temp",
      color: { x: 0.4575, y: 0.4099 },
      power_on_behavior: "previous",
      linkquality: 148,
    },
  ],
  [
    "dimmer",
    "TRADFRI bulb E27 W opal 1000lm",
    "IKEA of Sweden",
    "Router",
    "Mains (single phase)",
    "Hall bulb",
    {
      state: "OFF",
      brightness: 254,
      power_on_behavior: "on",
      linkquality: 120,
    },
  ],
  [
    "metered_plug",
    "lumi.plug.maeu01",
    "LUMI",
    "Router",
    "Mains (single phase)",
    "Washing machine",
    {
      state: "ON",
      power: 412.5,
      energy: 87.21,
      voltage: 231.4,
      current: 1.83,
      device_temperature: 32,
      power_outage_memory: true,
      consumer_connected: true,
      led_disabled_night: false,
      overload_protection: 2300,
      auto_off: false,
      button_lock: false,
      linkquality: 96,
    },
  ],
  [
    "two_gang_switch",
    "lumi.switch.n2aeu1",
    "LUMI",
    "Router",
    "Mains (single phase)",
    "Kitchen switch",
    {
      state_left: "ON",
      state_right: "OFF",
      power: 18.2,
      energy: 4.4,
      operation_mode_left: "control_relay",
      operation_mode_right: "control_relay",
      device_temperature: 35,
      power_outage_memory: true,
      flip_indicator_light: "OFF",
      led_disabled_night: false,
      power_outage_count: 3,
      linkquality: 102,
    },
  ],
  [
    "blind",
    "FYRTUR block-out roller blind",
    "IKEA of Sweden",
    "EndDevice",
    "Battery",
    "Bedroom blind",
    { state: "OPEN", position: 100, battery: 87, linkquality: 72 },
  ],
  [
    "lock",
    "YRD226 TSDB",
    "Yale",
    "EndDevice",
    "Battery",
    "Front door",
    {
      state: "LOCK",
      lock_state: "locked",
      battery: 64,
      auto_relock_time: 30,
      sound_volume: "low_volume",
      battery_low: false,
      linkquality: 80,
    },
  ],
  [
    "radiator_valve",
    "eTRV0100",
    "Danfoss",
    "EndDevice",
    "Battery",
    "Bedroom radiator",
    {
      local_temperature: 19.5,
      occupied_heating_setpoint: 21,
      system_mode: "heat",
      running_state: "heat",
      pi_heating_demand: 40,
      battery: 78,
      keypad_lockout: "unlock",
      window_open_external: false,
      linkquality: 64,
    },
  ],
  [
    "water_valve",
    "VA4220ZB",
    "Sinopé Technologies",
    "EndDevice",
    "Battery",
    "Garden valve",
    { state: "CLOSE", position: 0, battery: 91, linkquality: 58 },
  ],
  [
    "motion_sensor",
    "SML001",
    "Signify Netherlands B.V.",
    "EndDevice",
    "Battery",
    "Hall motion",
    {
      occupancy: false,
      illuminance: 120,
      temperature: 20.4,
      battery: 95,
      motion_sensitivity: "medium",
      led_indication: false,
      occupancy_timeout: 60,
      linkquality: 88,
    },
  ],
  [
    "door_sensor",
    "lumi.sensor_magnet.aq2",
    "LUMI",
    "EndDevice",
    "Battery",
    "Back door",
    {
      contact: true,
      battery: 100,
      voltage: 3045,
      device_temperature: 22,
      power_outage_count: 1,
      trigger_count: 12,
      linkquality: 110,
    },
  ],
  [
    "leak_sensor",
    "lumi.sensor_wleak.aq1",
    "LUMI",
    "EndDevice",
    "Battery",
    "Bathroom leak",
    {
      water_leak: false,
      battery: 100,
      voltage: 3015,
      device_temperature: 21,
      power_outage_count: 0,
      trigger_count: 0,
      battery_low: false,
      linkquality: 76,
    },
  ],
  [
    "remote",
    "RWL021",
    "Signify Netherlands B.V.",
    "EndDevice",
    "Battery",
    "Bedside remote",
    { battery: 82, linkquality: 92 },
  ],
  [
    "siren",
    "WarningDevice",
    "HEIMAN",
    "Router",
    "Mains (single phase)",
    "Hall siren",
    { battery: 100, max_duration: 240, linkquality: 130 },
  ],
];
(async () => {
  let n = 0;
  for (const [
    name,
    modelID,
    manufacturerName,
    type,
    powerSource,
    friendly,
    state,
  ] of devices) {
    n += 1;
    const ieee = ieeeOf(name);
    const endpoints = ENDPOINTS[name].map(({ ID }) => ({ ID }));
    const zh = {
      modelID,
      manufacturerName,
      type,
      endpoints,
      getEndpoint: (ID) => endpoints.find((endpoint) => endpoint.ID === ID),
      customClusters: {},
    };
    const d = await zhc.findByDevice(zh);
    const exposes = [
      ...(typeof d.exposes === "function" ? d.exposes(zh, {}) : d.exposes),
      LINKQUALITY,
    ];
    const entry = {
      ieee_address: ieee,
      type,
      network_address: 0x1000 + n,
      supported: true,
      friendly_name: friendly,
      disabled: false,
      definition: {
        source: "native",
        model: d.model,
        vendor: d.vendor,
        description: d.description,
        exposes,
        supports_ota: !!d.ota,
        options: d.options ?? [],
      },
      power_source: powerSource,
      software_build_id: "1.0." + n,
      date_code: "20240101",
      model_id: modelID,
      interviewing: false,
      interview_completed: true,
      interview_state: "SUCCESSFUL",
      manufacturer: manufacturerName,
      endpoints: endpointsOf(d, zh, ENDPOINTS[name]),
    };
    fs.writeFileSync(
      path.join(out, name + ".json"),
      JSON.stringify(
        { device: entry, default_endpoint: defaultEndpoint(d, zh), state },
        null,
        2,
      ) + "\n",
    );
  }
})();

// As Zigbee2MQTT's bridge publishes a device's endpoints; it has no scenes nor reportings.
function endpointsOf(definition, zh, recorded) {
  const names = definition.endpoint ? definition.endpoint(zh) : {};
  const nameOf = (ID) => {
    const found = Object.keys(names).find((name) => names[name] === ID);
    return found === "default" ? undefined : found;
  };
  const clusterName = (ID) => Zcl.Utils.getCluster(ID, undefined, {}).name;
  const entries = {};
  for (const { ID, input, output, binds = [] } of recorded) {
    entries[ID] = {
      name: nameOf(ID),
      scenes: [],
      bindings: binds.map(([cluster, target]) => ({
        cluster,
        target: targetOf(target),
      })),
      configured_reportings: [],
      clusters: {
        input: input.map(clusterName),
        output: output.map(clusterName),
      },
    };
  }
  return entries;
}

// As Zigbee2MQTT's `endpoint("default")`: the definition's `default`, else the first.
function defaultEndpoint(definition, zh) {
  const names = definition.endpoint ? definition.endpoint(zh) : {};
  return names.default ?? zh.endpoints[0].ID;
}

function targetOf(target) {
  const ieee_address =
    target === "coordinator" ? COORDINATOR : ieeeOf(target.device);
  const endpoint = target === "coordinator" ? 1 : target.endpoint;
  return { type: "endpoint", ieee_address, endpoint };
}

function ieeeOf(name) {
  const n = devices.findIndex(([fixture]) => fixture === name) + 1;
  return "0x00158d0001" + n.toString(16).padStart(6, "0");
}
