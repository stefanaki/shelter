import type { JsonValue } from "../../../packages/ui/src/wire.gen";
import { NOW } from "./admin";
import {
  fixture,
  sized,
  type Fixture,
  type Sizes,
  type SizedFixture,
} from "./fixture";

const CEILING_IEEE = "0x0017880108a1b2c3";
const WASHER_IEEE = "0xa4c1380b6c5e9d01";
const STAIRS_IEEE = "0x54ef44100059c8a2";
const BLIND_IEEE = "0xa4c138d2e5f60718";

// A colour bulb: white and colour, effects and its power-on behaviour; its device on a weak
// link.
const CEILING: Fixture = fixture(
  `zigbee.${CEILING_IEEE}-light`,
  "Ceiling",
  ["zigbee.light"],
  {
    on: true,
    brightness: 64,
    color: null,
    color_temp: 2900,
    effect: null,
    power_on_behavior: "previous",
    color_temp_range: { min: 2203, max: 6535 },
    effects: ["blink", "breathe", "okay", "channel_change", "stop_effect"],
    power_on_behaviors: ["off", "on", "toggle", "previous"],
    features: { brightness: true, color: true },
  },
);

// A bulb that only switches, which has not said yet whether it is on, and whose device is not
// in Shelter.
const PORCH: Fixture = fixture("zigbee.porch", "Porch", ["zigbee.light"], {
  on: null,
  features: { brightness: false, color: false },
});

// A plug with a meter that stores its power and energy; its device on a weak link.
const WASHER: Fixture = fixture(
  `zigbee.${WASHER_IEEE}-switch`,
  "Washer",
  ["zigbee.switch"],
  {
    on: true,
    power: 412.6,
    energy: 128.4,
    voltage: 231.8,
    current: 1.84,
    measured: ["power", "energy"],
  },
);

// One relay of a two-gang wall switch: no meter, on a healthy device.
const STAIRS: Fixture = fixture(
  `zigbee.${STAIRS_IEEE}-switch-left`,
  "Stairs",
  ["zigbee.switch"],
  { on: false, measured: [] },
);

const DOWNSTAIRS: Fixture = fixture(
  "zigbee.downstairs",
  "Downstairs",
  ["zigbee.group"],
  {
    kind: "light",
    on: true,
    brightness: 64,
    color: null,
    color_temp: 2900,
    color_temp_range: { min: 2203, max: 6535 },
    members: [`${CEILING.entity.id}_default`, `${PORCH.entity.id}_default`],
  },
);

const SOCKETS: Fixture = fixture(
  "zigbee.sockets",
  "Sockets",
  ["zigbee.group"],
  {
    kind: "switch",
    on: true,
    members: [`${WASHER.entity.id}_default`, `${STAIRS.entity.id}_default`],
  },
);

const EMPTY_GROUP: Fixture = fixture(
  "zigbee.new_group",
  "New group",
  ["zigbee.group"],
  { kind: null, members: [] },
);

// A venetian blind: position and tilt; its device on a low battery.
const BLIND: Fixture = fixture(
  `zigbee.${BLIND_IEEE}-cover`,
  "Blind",
  ["zigbee.cover"],
  {
    state: "open",
    position: 60,
    tilt: 30,
    features: { position: true, tilt: true },
  },
);

// A curtain motor that only opens, stops and closes, whose device is not in Shelter.
const CURTAIN: Fixture = fixture(
  "zigbee.curtain",
  "Curtain",
  ["zigbee.cover"],
  {
    state: "stopped",
    features: { position: false, tilt: false },
  },
);

const HALL_IEEE = "0x0017880106f7a1b2";
const SINK_IEEE = "0x00158d0004a3c2d1";
const FRONT_IEEE = "0x00158d0004b1e7f0";
const BEDSIDE_IEEE = "0x001788010c4d2e93";
const BUTTON_IEEE = "0x00158d0005c9a0b4";
const LANDING_IEEE = "0x00158d0006d2b8e5";
const ENTRANCE_IEEE = "0x00158d0007e3a5c1";
const GARAGE_IEEE = "0x00158d0007f4b6d2";
const PATIO_IEEE = "0x00158d0007a1c3e4";
const SHED_IEEE = "0x00158d0007b2d4f5";
const YARD_IEEE = "0x00158d000100000d";
const ATTIC_IEEE = "0x00158d000100000f";
const LOUNGE_IEEE = "0x00158d0002b5c7e1";
const STUDY_IEEE = "0x0015bc001b02a4f3";
const LOFT_IEEE = "0x00158d0002c6d8f2";
const BEDROOM_FAN_IEEE = "0x00158d0008a1b2c3";
const OFFICE_FAN_IEEE = "0x00158d0008b2c3d4";
const LANDING_FAN_IEEE = "0x00158d0008c3d4e5";
const GARDEN_VALVE_IEEE = "0x00158d0001000008";
const MAINS_VALVE_IEEE = "0x00158d0001000010";
const SHED_VALVE_IEEE = "0x00158d0001000011";
const PANTRY_IEEE = "0x00158d0009a1b2c3";

// A motion sensor that measures the room too: motion now, and readings of each kind.
const HALL: Fixture = fixture(
  `zigbee.${HALL_IEEE}-sensor`,
  "Hall",
  ["zigbee.sensor"],
  {
    occupancy: true,
    temperature: 20.4,
    humidity: 48,
    pressure: 1013.2,
    illuminance: 120,
    tamper: false,
    fields: [
      "temperature",
      "humidity",
      "pressure",
      "occupancy",
      "illuminance",
      "tamper",
    ],
    measured: ["temperature", "humidity", "pressure", "illuminance"],
  },
);

// A leak sensor that found water, on a low battery and a weak link.
const SINK: Fixture = fixture(
  `zigbee.${SINK_IEEE}-sensor`,
  "Under the sink",
  ["zigbee.sensor"],
  {
    water_leak: true,
    fields: ["water_leak"],
    measured: [],
  },
);

// A door sensor: one field, the fewest a sensor has.
const FRONT: Fixture = fixture(
  `zigbee.${FRONT_IEEE}-sensor`,
  "Front door",
  ["zigbee.sensor"],
  {
    contact: true,
    fields: ["contact"],
    measured: [],
  },
);

// A smoke alarm that senses motion too, going off while someone is there: the smoke is red,
// the motion keeps the `on` colour.
const LANDING: Fixture = fixture(
  `zigbee.${LANDING_IEEE}-sensor`,
  "Landing",
  ["zigbee.sensor"],
  {
    smoke: true,
    occupancy: true,
    temperature: 23.1,
    fields: ["temperature", "occupancy", "smoke"],
    measured: ["temperature"],
  },
);

// A keypad lock that sees its door, locked by the keypad after a wrong code.
const ENTRANCE: Fixture = fixture(
  `zigbee.${ENTRANCE_IEEE}-lock`,
  "Entrance",
  ["zigbee.lock"],
  {
    locked: true,
    lock_state: "locked",
    door_state: "closed",
    recent: [
      { action: "lock", source: "keypad", user: 3, at: NOW - 300 },
      {
        action: "unlock_failure_invalid_pin_or_id",
        source: "keypad",
        user: null,
        at: NOW - 420,
      },
      { action: "manual_unlock", source: "manual", user: null, at: NOW - 3600 },
      { action: "auto_lock", source: null, user: null, at: NOW - 7200 },
    ],
  },
);

// A lock with the fewest fields: it has not said whether it is locked, nor done anything.
const GARAGE: Fixture = fixture(
  `zigbee.${GARAGE_IEEE}-lock`,
  "Garage",
  ["zigbee.lock"],
  { recent: [] },
);

// An unlocked lock with its door open, unlocked by hand a minute ago, whose device is not in
// Shelter: no facts at its foot.
const PATIO: Fixture = fixture(
  `zigbee.${PATIO_IEEE}-lock`,
  "Patio",
  ["zigbee.lock"],
  {
    locked: false,
    lock_state: "unlocked",
    door_state: "open",
    recent: [
      { action: "manual_unlock", source: "manual", user: null, at: NOW - 60 },
    ],
  },
);

// A lock that did not lock fully, and a door forced open: a jam and the alarm.
const SHED: Fixture = fixture(
  `zigbee.${SHED_IEEE}-lock`,
  "Shed",
  ["zigbee.lock"],
  {
    locked: false,
    lock_state: "not_fully_locked",
    door_state: "error_forced_open",
    recent: [{ action: "lock", source: "rf", user: null, at: NOW - 90 }],
  },
);

// An outdoor siren that takes every part of a warning, sounding for four minutes and a half yet.
// Its state says the device's Max duration of ten minutes caps its warning's half hour.
const YARD: Fixture = fixture(
  `zigbee.${YARD_IEEE}-siren`,
  "Yard siren",
  ["zigbee.siren"],
  {
    alarm_until: NOW + 270,
    modes: ["burglar", "fire", "emergency", "police_panic"],
    levels: ["low", "medium", "high", "very_high"],
    strobe_levels: ["low", "medium", "high", "very_high"],
    strobe_duty_cycle_range: { min: 0, max: 10 },
    seconds_range: { min: 1, max: 600 },
    max_duration: 600,
    features: { strobe: true },
  },
);

// A siren with the fewest fields, quiet: one mode, no levels and no strobe.
const ATTIC: Fixture = fixture(
  `zigbee.${ATTIC_IEEE}-siren`,
  "Attic siren",
  ["zigbee.siren"],
  {
    alarm_until: null,
    modes: ["emergency"],
    levels: [],
    strobe_levels: [],
    seconds_range: { min: 1, max: 65535 },
    features: { strobe: false },
  },
);

// A thermostat with every field, heating to its target with the window open: heating and
// cooling, its modes, presets and fan modes.
const LOUNGE: Fixture = fixture(
  `zigbee.${LOUNGE_IEEE}-climate`,
  "Lounge",
  ["zigbee.climate"],
  {
    local_temperature: 20.4,
    heating_setpoint: 21.5,
    cooling_setpoint: 25,
    system_mode: "heat",
    running_state: "heat",
    preset: "comfort",
    fan_mode: "auto",
    valve_position: 62,
    window_open: true,
    heating_range: { min: 5, max: 30, step: 0.5 },
    cooling_range: { min: 16, max: 32, step: 0.5 },
    system_modes: ["off", "heat", "cool", "auto"],
    presets: ["comfort", "eco", "boost", "away"],
    fan_modes: ["auto", "low", "medium", "high"],
    measured: ["local_temperature"],
  },
);

// A radiator valve as the fixture's Danfoss: heat only, idle at its target, its keypad locked.
const STUDY: Fixture = fixture(
  `zigbee.${STUDY_IEEE}-climate`,
  "Study",
  ["zigbee.climate"],
  {
    local_temperature: 21,
    heating_setpoint: 21,
    system_mode: "heat",
    running_state: "idle",
    valve_position: 0,
    heating_range: { min: 5, max: 35, step: 0.5 },
    system_modes: ["heat"],
    measured: ["local_temperature"],
  },
);

// A climate with the fewest fields: it has said nothing and takes no setpoint.
const LOFT: Fixture = fixture(
  `zigbee.${LOFT_IEEE}-climate`,
  "Loft",
  ["zigbee.climate"],
  { system_modes: [], presets: [], fan_modes: [], measured: [] },
);

// A ceiling fan with modes, as inventory 2.3 describes it, running at medium.
const BEDROOM_FAN: Fixture = fixture(
  `zigbee.${BEDROOM_FAN_IEEE}-fan`,
  "Bedroom fan",
  ["zigbee.fan"],
  {
    on: true,
    mode: "medium",
    modes: ["off", "low", "medium", "high", "auto"],
  },
);

// A fan with a speed of 1 to 254 in place of modes, off.
const OFFICE_FAN: Fixture = fixture(
  `zigbee.${OFFICE_FAN_IEEE}-fan`,
  "Office fan",
  ["zigbee.fan"],
  { on: false, speed: 160, modes: [], speed_range: { min: 1, max: 254 } },
);

// A fan with the fewest fields: it has said nothing and offers no mode or speed.
const LANDING_FAN: Fixture = fixture(
  `zigbee.${LANDING_FAN_IEEE}-fan`,
  "Landing fan",
  ["zigbee.fan"],
  { modes: [] },
);

// The fixture's garden valve, open part way.
const GARDEN_VALVE: Fixture = fixture(
  `zigbee.${GARDEN_VALVE_IEEE}-valve`,
  "Garden valve",
  ["zigbee.valve"],
  { open: true, position: 40, features: { position: true, dry: false } },
);

// A mains valve that says when no water reaches it, closed on a leak its device detects.
const MAINS_VALVE: Fixture = fixture(
  `zigbee.${MAINS_VALVE_IEEE}-valve`,
  "Mains valve",
  ["zigbee.valve"],
  { open: false, dry: false, features: { position: false, dry: true } },
);

// The mains valve's device detects a leak and measures the flow.
const MAINS_SENSOR: Fixture = fixture(
  `zigbee.${MAINS_VALVE_IEEE}-sensor`,
  "Mains valve",
  ["zigbee.sensor"],
  {
    water_leak: true,
    flow: 0,
    fields: ["water_leak", "flow"],
    measured: ["flow"],
  },
);

// A valve with the fewest fields: it has not said whether it is open.
const SHED_VALVE: Fixture = fixture(
  `zigbee.${SHED_VALVE_IEEE}-valve`,
  "Shed valve",
  ["zigbee.valve"],
  { features: { position: false, dry: false } },
);

// A four-button dimmer remote, pressed a minute ago.
const BEDSIDE: Fixture = fixture(
  `zigbee.${BEDSIDE_IEEE}-remote`,
  "Bedside",
  ["zigbee.remote"],
  {
    battery: 82,
    actions: [
      "on_press",
      "on_press_release",
      "on_hold",
      "on_hold_release",
      "up_press",
      "up_press_release",
      "up_hold",
      "up_hold_release",
      "down_press",
      "down_press_release",
      "down_hold",
      "down_hold_release",
      "off_press",
      "off_press_release",
      "off_hold",
      "off_hold_release",
    ],
    last: { action: "up_hold_release", endpoint: null, at: NOW - 60 },
  },
);

// A button not pressed since the connection started, whose device reports no battery.
const BUTTON: Fixture = fixture(
  `zigbee.${BUTTON_IEEE}-remote`,
  "Button",
  ["zigbee.remote"],
  {
    actions: [],
  },
);

function device(
  ieee: string,
  name: string,
  facts: Record<string, JsonValue>,
): Fixture {
  return fixture(`zigbee.${ieee}`, name, ["zigbee.device"], {
    writable: [],
    info: {
      ieee_address: ieee,
      device_type: "EndDevice",
      interview_state: "SUCCESSFUL",
      supported: true,
      power_source: "Battery",
      supports_ota: false,
    },
    config: [],
    values: [],
    options: [],
    restart_required: false,
    endpoints: [],
    ...facts,
  });
}

// A keypad lock's codes and users: one composite value, none set.
const PIN_CODE: JsonValue = {
  expose: {
    type: "composite",
    name: "pin_code",
    label: "Pin code",
    property: "pin_code",
    access: 7,
    features: [
      {
        type: "numeric",
        name: "user",
        label: "User",
        property: "user",
        access: 2,
        description: "User ID to set or clear the pincode for",
      },
      {
        type: "enum",
        name: "user_type",
        label: "User type",
        property: "user_type",
        access: 2,
        values: [
          "unrestricted",
          "year_day_schedule",
          "week_day_schedule",
          "master",
          "non_access",
        ],
      },
      {
        type: "binary",
        name: "user_enabled",
        label: "User enabled",
        property: "user_enabled",
        access: 2,
        description: "Whether the user is enabled/disabled",
        value_on: true,
        value_off: false,
      },
      {
        type: "numeric",
        name: "pin_code",
        label: "PIN code",
        property: "pin_code",
        access: 2,
        description: "Pincode to set, set pincode to null to clear",
      },
    ],
  },
  value: null,
};

export const ZIGBEE_DEVICES: Fixture[] = [
  device(CEILING_IEEE, "Ceiling", {
    link_quality: 28,
    last_seen: NOW - 20,
  }),
  device(WASHER_IEEE, "Washer", {
    link_quality: 34,
    last_seen: NOW - 15,
  }),
  device(STAIRS_IEEE, "Stairs", {
    link_quality: 186,
    last_seen: NOW - 300,
  }),
  device(BLIND_IEEE, "Blind", {
    battery: 14,
    link_quality: 118,
    last_seen: NOW - 600,
  }),
  device(HALL_IEEE, "Hall", {
    battery: 95,
    link_quality: 132,
    last_seen: NOW - 240,
  }),
  device(SINK_IEEE, "Under the sink", {
    battery: 12,
    link_quality: 24,
    last_seen: NOW - 900,
  }),
  device(FRONT_IEEE, "Front door", {
    battery: 100,
    link_quality: 88,
    last_seen: NOW - 3 * 3600,
  }),
  device(BEDSIDE_IEEE, "Bedside", {
    battery: 82,
    link_quality: 156,
    last_seen: NOW - 60,
  }),
  device(BUTTON_IEEE, "Button", {
    link_quality: 210,
    last_seen: NOW - 2 * 86400,
  }),
  device(LANDING_IEEE, "Landing", {
    battery: 88,
    link_quality: 120,
    last_seen: NOW - 30,
  }),
  device(ENTRANCE_IEEE, "Entrance", {
    battery: 64,
    link_quality: 80,
    last_seen: NOW - 120,
    writable: ["pin_code", "auto_relock_time", "sound_volume"],
    values: [PIN_CODE],
  }),
  device(GARAGE_IEEE, "Garage", {
    battery: 15,
    link_quality: 30,
    last_seen: NOW - 1800,
  }),
  device(YARD_IEEE, "Yard siren", {
    battery: 100,
    link_quality: 130,
    last_seen: NOW - 45,
    writable: ["max_duration"],
  }),
  device(ATTIC_IEEE, "Attic siren", {
    battery: 11,
    link_quality: 35,
    last_seen: NOW - 600,
  }),
  device(LOUNGE_IEEE, "Lounge", {
    link_quality: 168,
    last_seen: NOW - 90,
    writable: ["child_lock"],
    values: [
      {
        expose: {
          type: "binary",
          name: "child_lock",
          property: "child_lock",
          access: 3,
          value_on: "LOCK",
          value_off: "UNLOCK",
        },
        value: "UNLOCK",
      },
    ],
  }),
  device(BEDROOM_FAN_IEEE, "Bedroom fan", {
    link_quality: 196,
    last_seen: NOW - 40,
  }),
  device(OFFICE_FAN_IEEE, "Office fan", {
    link_quality: 32,
    last_seen: NOW - 900,
  }),
  device(GARDEN_VALVE_IEEE, "Garden valve", {
    battery: 91,
    link_quality: 58,
    last_seen: NOW - 240,
  }),
  device(MAINS_VALVE_IEEE, "Mains valve", {
    battery: 17,
    link_quality: 142,
    last_seen: NOW - 60,
  }),
  MAINS_SENSOR,
  device(STUDY_IEEE, "Study", {
    battery: 78,
    link_quality: 64,
    last_seen: NOW - 300,
    config: [
      {
        expose: {
          type: "enum",
          name: "keypad_lockout",
          property: "keypad_lockout",
          access: 7,
          category: "config",
          values: ["unlock", "lock"],
        },
        value: "lock",
      },
    ],
  }),
];

// A device card's own devices: a sensor an update waits for, with every fact; a router that
// updates now; and a device Zigbee2MQTT does not know, with the fewest.
const PANTRY_DEVICE: Fixture = device(PANTRY_IEEE, "Pantry sensor", {
  battery: 86,
  link_quality: 142,
  last_seen: NOW - 240,
  writable: ["identify"],
  info: {
    ieee_address: PANTRY_IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "WSDCGQ11LM",
    vendor: "Aqara",
    description: "Temperature, humidity and pressure sensor",
    model_id: "lumi.weather",
    manufacturer: "LUMI",
    firmware: "3000-0001",
    date_code: "20191205",
    power_source: "Battery",
    supports_ota: true,
    update: {
      state: "available",
      installed_version: 0x17,
      latest_version: 0x19,
    },
  },
});

const REPEATER_DEVICE: Fixture = device("0x00158d0009b2c3d4", "Repeater", {
  link_quality: 36,
  last_seen: NOW - 20,
  info: {
    ieee_address: "0x00158d0009b2c3d4",
    device_type: "Router",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "E1746",
    vendor: "IKEA",
    description: "TRADFRI signal repeater",
    firmware: "2.3.086",
    power_source: "Mains (single phase)",
    supports_ota: true,
    update: {
      state: "updating",
      installed_version: 0x23086631,
      latest_version: 0x23094631,
      progress: 42,
      remaining: 754,
    },
  },
});

const UNKNOWN_DEVICE: Fixture = fixture(
  "zigbee.0x00158d0009c3d4e5",
  "Unknown device",
  ["zigbee.device"],
  {
    writable: [],
    info: {
      ieee_address: "0x00158d0009c3d4e5",
      device_type: "EndDevice",
      interview_state: "FAILED",
      supported: false,
    },
    config: [],
    values: [],
    options: [],
    restart_required: false,
    endpoints: [],
  },
);

// A radiator valve's device with settings of every plain kind, the values it takes beside
// them, what it only reports, and its diagnostics.
const RADIATOR_IEEE = "0x000b57fffe3c4d5e";
const RADIATOR_DEVICE: Fixture = device(RADIATOR_IEEE, "Bedroom radiator", {
  battery: 64,
  link_quality: 118,
  last_seen: NOW - 120,
  writable: [
    "external_measured_room_sensor",
    "keypad_lockout",
    "day_of_week",
    "load_balancing_enable",
    "programming_operation_mode",
    "regulation_setpoint_offset",
    "thermostat_orientation",
    "trigger_time",
    "window_open_feature",
  ],
  info: {
    ieee_address: RADIATOR_IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "014G2461",
    vendor: "Danfoss",
    description: "Ally thermostat",
    firmware: "01.12",
    power_source: "Battery",
    supports_ota: true,
  },
  config: [
    {
      expose: {
        type: "numeric",
        name: "regulation_setpoint_offset",
        label: "Regulation setpoint offset",
        property: "regulation_setpoint_offset",
        access: 7,
        category: "config",
        description:
          "Regulation SetPoint Offset in range -2.5°C to 2.5°C in steps of 0.1°C.",
        unit: "°C",
        value_min: -2.5,
        value_max: 2.5,
        value_step: 0.1,
      },
      value: 0.5,
    },
    {
      expose: {
        type: "enum",
        name: "keypad_lockout",
        label: "Keypad lockout",
        property: "keypad_lockout",
        access: 7,
        category: "config",
        description: "Enables/disables physical input on the device",
        values: ["unlock", "lock"],
      },
      value: "unlock",
    },
    {
      expose: {
        type: "binary",
        name: "thermostat_orientation",
        label: "Thermostat orientation",
        property: "thermostat_orientation",
        access: 7,
        category: "config",
        description:
          "Thermostat Orientation. This is important for the PID in how it assesses temperature.",
        value_on: "vertical",
        value_off: "horizontal",
      },
      value: "horizontal",
    },
    {
      expose: {
        type: "binary",
        name: "window_open_feature",
        label: "Window open feature",
        property: "window_open_feature",
        access: 7,
        category: "config",
        description: "Whether or not the window open feature is enabled",
        value_on: true,
        value_off: false,
      },
      value: true,
    },
    {
      expose: {
        type: "enum",
        name: "day_of_week",
        label: "Day of week",
        property: "day_of_week",
        access: 7,
        category: "config",
        description: "Exercise day of week: 0=Sun...6=Sat, 7=undefined",
        values: [
          "sunday",
          "monday",
          "tuesday",
          "wednesday",
          "thursday",
          "friday",
          "saturday",
          "away_or_vacation",
        ],
      },
      value: "wednesday",
    },
    {
      expose: {
        type: "text",
        name: "trigger_time",
        label: "Trigger time",
        property: "trigger_time",
        access: 7,
        category: "config",
        description:
          "Exercise trigger time. Format: 'HH:MM' (e.g., '14:30'). Send 'undefined' to disable.",
      },
      value: "14:30",
    },
  ],
  values: [
    {
      expose: {
        type: "numeric",
        name: "external_measured_room_sensor",
        label: "External measured room sensor",
        property: "external_measured_room_sensor",
        access: 7,
        description:
          "The temperature sensor of the TRV is \u2014 due to its design \u2014 relatively close to the heat source (i.e. the hot water in the radiator). Thus there are situations where the `local_temperature` measured by the TRV is not accurate enough. The unit of this value is 0.01 `°C` (so e.g. 21°C would be represented as 2100).",
        value_min: -8000,
        value_max: 3500,
      },
      value: -8000,
    },
    {
      expose: {
        type: "enum",
        name: "programming_operation_mode",
        label: "Programming operation mode",
        property: "programming_operation_mode",
        access: 7,
        description:
          "Programming operation mode. Possible values: setpoint (default), schedule, schedule_with_preheat or eco.",
        values: ["setpoint", "schedule", "schedule_with_preheat", "eco"],
      },
      value: "setpoint",
    },
    {
      expose: {
        type: "binary",
        name: "load_balancing_enable",
        label: "Load balancing enable",
        property: "load_balancing_enable",
        access: 7,
        description:
          "Whether or not the thermostat acts as standalone thermostat or shares load with other thermostats in the room.",
        value_on: true,
        value_off: false,
      },
      value: false,
    },
    {
      expose: {
        type: "numeric",
        name: "load_estimate",
        label: "Load estimate",
        property: "load_estimate",
        access: 5,
        description: "Load estimate on this radiator",
        value_min: -8000,
        value_max: 3600,
      },
      value: 412,
    },
    {
      expose: {
        type: "enum",
        name: "adaptation_run_status",
        label: "Adaptation run status",
        property: "adaptation_run_status",
        access: 5,
        values: ["none", "in_progress", "found", "lost", "lost_in_progress"],
      },
      value: "found",
    },
    {
      expose: {
        type: "binary",
        name: "preheat_status",
        label: "Preheat status",
        property: "preheat_status",
        access: 5,
        value_on: true,
        value_off: false,
      },
      value: false,
    },
    {
      expose: {
        type: "text",
        name: "system_status_code",
        label: "System status code",
        property: "system_status_code",
        access: 5,
        category: "diagnostic",
      },
      value: "OK",
    },
    {
      expose: {
        type: "numeric",
        name: "abs_max_heat_setpoint_limit",
        label: "Abs max heat setpoint limit",
        property: "abs_max_heat_setpoint_limit",
        access: 5,
        category: "diagnostic",
        unit: "°C",
      },
      value: 35,
    },
  ],
});

// A keypad lock's device: its codes and users in one composite value, and the lock's
// settings beside them.
const KEYPAD_IEEE = "0x00158d000a1b2c3d";
const KEYPAD_DEVICE: Fixture = device(KEYPAD_IEEE, "Back door lock", {
  battery: 72,
  link_quality: 104,
  last_seen: NOW - 300,
  writable: ["auto_relock_time", "pin_code", "sound_volume"],
  info: {
    ieee_address: KEYPAD_IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "YRD226HA2619",
    vendor: "Yale",
    description: "Assure lock",
    firmware: "3.1",
    power_source: "Battery",
    supports_ota: false,
  },
  values: [
    PIN_CODE,
    {
      expose: {
        type: "numeric",
        name: "auto_relock_time",
        label: "Auto relock time",
        property: "auto_relock_time",
        access: 7,
        description:
          "The number of seconds to wait after unlocking a lock before it relocks.",
        unit: "s",
        value_min: 0,
        value_max: 3600,
      },
      value: 30,
    },
    {
      expose: {
        type: "enum",
        name: "sound_volume",
        label: "Sound volume",
        property: "sound_volume",
        access: 7,
        values: ["silent_mode", "low_volume", "high_volume"],
      },
      value: "low_volume",
    },
  ],
});

// A gradient light strip's device: its gradient is a list of colours, one to nine.
const GRADIENT_IEEE = "0x001788010d5e6f70";
const GRADIENT_DEVICE: Fixture = device(GRADIENT_IEEE, "Lounge gradient", {
  link_quality: 176,
  // A Hue light's Zigbee2MQTT options, as zigbee-herdsman-converters gives them, while
  // Zigbee2MQTT waits for a restart to apply a change.
  options: [
    {
      expose: {
        name: "hue_native_control",
        label: "Hue native control",
        access: 2,
        type: "binary",
        property: "hue_native_control",
        description:
          "Control this light using a Philips-specific protocol instead of standard Zigbee commands. When enabled, on/off, brightness, color, and color temperature are combined into single atomic commands. This is required to use the Effect color update mode. When disabled (default), standard Zigbee commands are used, which preserves the usual behavior, including simulating on/off transitions.",
        value_on: true,
        value_off: false,
      },
      value: null,
    },
    {
      expose: {
        name: "effect_color_mode",
        label: "Effect color mode",
        access: 2,
        type: "enum",
        property: "effect_color_mode",
        description:
          "Controls what happens when color is changed while an effect is active (requires Hue native control). 'stop' (default): color change stops the effect (Hue app behavior). 'update': color change re-sends the effect with the new color.",
        values: ["stop", "update"],
      },
      value: null,
    },
    {
      expose: {
        name: "transition",
        label: "Transition",
        access: 2,
        type: "numeric",
        property: "transition",
        description:
          "Controls the transition time (in seconds) of on/off, brightness, color temperature (if applicable) and color (if applicable) changes. Defaults to `0` (no transition).",
        value_min: 0,
        value_step: 0.1,
      },
      value: 0.5,
    },
    {
      expose: {
        name: "identify_timeout",
        label: "Identify timeout",
        access: 2,
        type: "numeric",
        property: "identify_timeout",
        description:
          "Sets the duration of the identification procedure in seconds (i.e., how long the device would flash).The value ranges from 1 to 30 seconds (default: 3).",
        value_max: 30,
        value_min: 1,
      },
      value: null,
    },
    {
      expose: {
        name: "state_action",
        label: "State action",
        access: 2,
        type: "binary",
        property: "state_action",
        description:
          "State actions will also be published as 'action' when true (default false).",
        value_on: true,
        value_off: false,
      },
      value: true,
    },
    {
      expose: {
        name: "color_sync",
        label: "Color sync",
        access: 2,
        type: "binary",
        property: "color_sync",
        description:
          "When enabled colors will be synced, e.g. if the light supports both color x/y and color temperature a conversion from color x/y to color temperature will be done when setting the x/y color (default true).",
        value_on: true,
        value_off: false,
      },
      value: true,
    },
  ],
  restart_required: true,
  last_seen: NOW - 20,
  writable: ["gradient"],
  info: {
    ieee_address: GRADIENT_IEEE,
    device_type: "Router",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "929002994901",
    vendor: "Philips",
    description: "Hue gradient lightstrip",
    firmware: "1.104.2",
    power_source: "Mains (single phase)",
    supports_ota: true,
  },
  values: [
    {
      expose: {
        type: "list",
        name: "gradient",
        label: "Gradient",
        property: "gradient",
        access: 7,
        description: "List of RGB HEX colors",
        item_type: {
          type: "text",
          name: "hex",
          label: "Hex",
          access: 7,
          description: "Color in RGB HEX format (eg #663399)",
        },
        length_min: 1,
        length_max: 9,
      },
      value: ["#ff6a00", "#ffb300", "#3d7bff"],
    },
  ],
});

const LIGHT: Sizes = { min: [2, 2], default: [4, 2], max: [4, 4] };
const SWITCH: Sizes = { min: [2, 2], default: [4, 2], max: [4, 2] };
const COVER: Sizes = { min: [2, 2], default: [4, 2], max: [4, 3] };
const SENSOR: Sizes = { min: [2, 2], default: [4, 2], max: [4, 4] };
const REMOTE: Sizes = { min: [2, 2], default: [3, 2], max: [4, 2] };
const LOCK: Sizes = { min: [2, 2], default: [3, 2], max: [4, 3] };
const SIREN: Sizes = { min: [2, 2], default: [3, 2], max: [4, 2] };
const CLIMATE: Sizes = { min: [2, 2], default: [4, 2], max: [4, 4] };
const FAN: Sizes = { min: [2, 2], default: [4, 2], max: [4, 3] };
const VALVE: Sizes = { min: [2, 2], default: [3, 2], max: [4, 3] };
const DEVICE: Sizes = { min: [2, 2], default: [3, 2], max: [4, 3] };

/** The pantry device's sensor at each of the device card's sizes: not a card, but the device
 * card leads with its glyph. */
export const PANTRY_SENSORS: Fixture[] = (
  ["min", "default", "max"] as const
).map((size) =>
  fixture(`zigbee.${PANTRY_IEEE}_${size}-sensor`, "Pantry", ["zigbee.sensor"], {
    temperature: 14.2,
    humidity: 61,
    fields: ["temperature", "humidity"],
    measured: ["temperature", "humidity"],
  }),
);

export const ZIGBEE_SIZED: SizedFixture[] = [
  ...sized(CEILING, LIGHT),
  ...sized(PORCH, LIGHT),
  ...sized(WASHER, SWITCH),
  ...sized(STAIRS, SWITCH),
  ...sized(DOWNSTAIRS, LIGHT),
  ...sized(SOCKETS, LIGHT),
  ...sized(EMPTY_GROUP, LIGHT),
  ...sized(BLIND, COVER),
  ...sized(CURTAIN, COVER),
  ...sized(HALL, SENSOR),
  ...sized(SINK, SENSOR),
  ...sized(FRONT, SENSOR),
  ...sized(LANDING, SENSOR),
  ...sized(BEDSIDE, REMOTE),
  ...sized(BUTTON, REMOTE),
  ...sized(ENTRANCE, LOCK),
  ...sized(GARAGE, LOCK),
  ...sized(PATIO, LOCK),
  ...sized(SHED, LOCK),
  ...sized(YARD, SIREN),
  ...sized(ATTIC, SIREN),
  ...sized(LOUNGE, CLIMATE),
  ...sized(STUDY, CLIMATE),
  ...sized(LOFT, CLIMATE),
  ...sized(BEDROOM_FAN, FAN),
  ...sized(OFFICE_FAN, FAN),
  ...sized(LANDING_FAN, FAN),
  ...sized(GARDEN_VALVE, VALVE),
  ...sized(MAINS_VALVE, VALVE),
  ...sized(SHED_VALVE, VALVE),
  ...sized(PANTRY_DEVICE, DEVICE),
  ...sized(REPEATER_DEVICE, DEVICE),
  ...sized(UNKNOWN_DEVICE, DEVICE),
  ...sized(RADIATOR_DEVICE, DEVICE),
  ...sized(KEYPAD_DEVICE, DEVICE),
  ...sized(GRADIENT_DEVICE, DEVICE),
];

const COORDINATOR_IEEE = "0x00124b0000000000";
// A device the network knows and Shelter does not, yet.
const STRANGER_IEEE = "0x00158d00010000ff";

function mapNode(
  ieee: string,
  name: string,
  type: "Coordinator" | "Router" | "EndDevice",
  extra: Record<string, JsonValue> = {},
): JsonValue {
  return {
    ieee_address: ieee,
    entity: type === "Coordinator" ? null : `zigbee.${ieee}`,
    name,
    type,
    network_address: parseInt(ieee.slice(-4), 16),
    model: null,
    vendor: null,
    last_seen: type === "Coordinator" ? null : NOW - 120,
    failed: [],
    ...extra,
  };
}

function mapLink(
  source: string,
  target: string,
  quality: number,
  relationship: "parent" | "child" | "sibling" | "other",
): JsonValue {
  return { source, target, link_quality: quality, depth: 1, relationship };
}

// The mesh the network map draws: four routers, one of which answered no scan, end devices
// on each, a link of each quality, and a device Shelter does not know.
const NETWORK_MAP: JsonValue = {
  scanned_at: NOW - 180,
  nodes: [
    mapNode(COORDINATOR_IEEE, "Coordinator", "Coordinator"),
    mapNode(CEILING_IEEE, "Ceiling", "Router", {
      model: "9290022166",
      vendor: "Philips",
    }),
    mapNode(STAIRS_IEEE, "Stairs", "Router"),
    mapNode(WASHER_IEEE, "Washer", "Router", { failed: ["lqi"] }),
    mapNode(BEDROOM_FAN_IEEE, "Bedroom fan", "Router"),
    mapNode(HALL_IEEE, "Hall", "EndDevice"),
    mapNode(BEDSIDE_IEEE, "Bedside", "EndDevice"),
    mapNode(FRONT_IEEE, "Front door", "EndDevice"),
    mapNode(ENTRANCE_IEEE, "Entrance", "EndDevice"),
    mapNode(SINK_IEEE, "Under the sink", "EndDevice"),
    mapNode(GARAGE_IEEE, "Garage", "EndDevice"),
    mapNode(GARDEN_VALVE_IEEE, "Garden valve", "EndDevice"),
    mapNode(STRANGER_IEEE, "0x00158d00010000ff", "EndDevice", {
      entity: null,
    }),
  ],
  links: [
    mapLink(CEILING_IEEE, COORDINATOR_IEEE, 168, "sibling"),
    mapLink(COORDINATOR_IEEE, CEILING_IEEE, 172, "parent"),
    mapLink(STAIRS_IEEE, COORDINATOR_IEEE, 142, "sibling"),
    mapLink(WASHER_IEEE, COORDINATOR_IEEE, 34, "sibling"),
    mapLink(BEDROOM_FAN_IEEE, CEILING_IEEE, 196, "sibling"),
    mapLink(STAIRS_IEEE, CEILING_IEEE, 88, "sibling"),
    mapLink(HALL_IEEE, CEILING_IEEE, 132, "child"),
    mapLink(BEDSIDE_IEEE, CEILING_IEEE, 156, "child"),
    mapLink(FRONT_IEEE, STAIRS_IEEE, 88, "child"),
    mapLink(ENTRANCE_IEEE, STAIRS_IEEE, 80, "child"),
    mapLink(SINK_IEEE, WASHER_IEEE, 24, "child"),
    mapLink(GARAGE_IEEE, BEDROOM_FAN_IEEE, 30, "child"),
    mapLink(GARDEN_VALVE_IEEE, BEDROOM_FAN_IEEE, 58, "child"),
    mapLink(STRANGER_IEEE, COORDINATOR_IEEE, 110, "child"),
  ],
};

const STEP_S = 300;
const POINTS = 288;

/** The switch's, the sensor's and the climate's history, answered for any field, a
 * device's changed options and the network map (the hub's `cards` option). */
export const ZIGBEE_RESULTS: Record<string, JsonValue> = {
  "zigbee.last_network_map": NETWORK_MAP,
  "zigbee.network_map": NETWORK_MAP,
  // As Zigbee2MQTT answers while a change waits for its restart.
  "zigbee.device.set_options": { restart_required: true },
  "zigbee.switch.history": {
    kind: "series",
    unit: "W",
    times: Array.from(
      { length: POINTS },
      (_, i) => NOW - (POINTS - i) * STEP_S,
    ),
    series: [
      {
        name: "Washer",
        values: Array.from({ length: POINTS }, (_, i) =>
          i % 96 < 30 ? Math.round(380 + 60 * Math.sin(i / 3)) : 2,
        ),
      },
    ],
  },
  "zigbee.sensor.history": {
    kind: "series",
    unit: "°C",
    times: Array.from(
      { length: POINTS },
      (_, i) => NOW - (POINTS - i) * STEP_S,
    ),
    series: [
      {
        name: "Hall",
        values: Array.from(
          { length: POINTS },
          (_, i) =>
            Math.round(
              (19.5 + 1.6 * Math.sin((i / POINTS) * 2 * Math.PI)) * 10,
            ) / 10,
        ),
      },
    ],
  },
  "zigbee.climate.history": {
    kind: "series",
    unit: "°C",
    times: Array.from(
      { length: POINTS },
      (_, i) => NOW - (POINTS - i) * STEP_S,
    ),
    series: [
      {
        name: "Lounge",
        // The room warms through the evening and cools through the night.
        values: Array.from(
          { length: POINTS },
          (_, i) =>
            Math.round(
              (19 + 1.8 * Math.sin((i / POINTS) * 2 * Math.PI - 1)) * 10,
            ) / 10,
        ),
      },
    ],
  },
};

// The simulator's door sensor (`tests/simulator.py`), kept out of the network until it opens.
const BACK_DOOR_IEEE = "0x00158d000100000a";

export const BACK_DOOR_SENSOR: Fixture = fixture(
  `zigbee.${BACK_DOOR_IEEE}-sensor`,
  "Back door",
  ["zigbee.sensor"],
  { contact: true, fields: ["contact"], measured: [] },
);

export const BACK_DOOR_DEVICE: Fixture = device(BACK_DOOR_IEEE, "Back door", {
  battery: 100,
  link_quality: 112,
  last_seen: NOW,
  info: {
    ieee_address: BACK_DOOR_IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "MCCGQ11LM",
    vendor: "Aqara",
    description: "Door and window sensor",
    power_source: "Battery",
    supports_ota: false,
  },
});

// Zigbee's longest window, which the page opens.
const WINDOW_S = 254;

const RESTART_READS = 3;

export const HELD = Symbol("held");

/** The plugin's pages as the simulator plays them. The Pairing page's window is closed at
 * first; once the network opens, the door sensor shows on the page's second read with its
 * interview running, which succeeds on its fourth, and then its entities come. An install code
 * is taken. With `restartWaits`, a change waits for Zigbee2MQTT to restart, as the simulator
 * starts; a restart is held until the page has read the status three times while it runs,
 * then nothing waits. */
export class SimulatedPairing {
  private window: { router: string | null } | null = null;
  private readsSinceOpen = 0;
  private deviceCame = false;
  private restart: { answer: () => void; reads: number } | null = null;

  constructor(private restartWaits: boolean) {}

  /** The answer to an operation of the plugin's pages; undefined for any other, and HELD for
   * one whose answer `later` sends. */
  answer(
    op: string,
    args: Record<string, JsonValue>,
    later: (result: JsonValue) => void,
  ): JsonValue | typeof HELD | undefined {
    switch (op) {
      case "zigbee.status":
        if (this.restart && ++this.restart.reads >= RESTART_READS) {
          this.restart.answer();
          this.restart = null;
          this.restartWaits = false;
        }
        return {
          online: true,
          problem: null,
          restart_required: this.restartWaits,
          restarting: this.restart !== null,
          coordinator: "0x00124b0000000000",
        };
      case "zigbee.restart":
        this.restart = { answer: () => later(null), reads: 0 };
        return HELD;
      case "zigbee.add_install_code":
        return null;
      case "zigbee.open_network":
        this.window = {
          router: typeof args.router === "string" ? args.router : null,
        };
        return null;
      case "zigbee.close_network":
        this.window = null;
        return null;
      case "zigbee.pairing":
        if (this.window) this.readsSinceOpen += 1;
        return {
          open: this.window !== null,
          ends_at: this.window ? NOW + WINDOW_S : null,
          router: this.window?.router ?? null,
          joins: this.joins(),
        };
      default:
        return undefined;
    }
  }

  takeDevice(): boolean {
    if (this.deviceCame || this.readsSinceOpen < 4) return false;
    this.deviceCame = true;
    return true;
  }

  private joins(): JsonValue[] {
    const reads = this.readsSinceOpen;
    if (reads < 2) return [];
    const join = {
      ieee_address: BACK_DOOR_IEEE,
      name: BACK_DOOR_IEEE,
      entity: null,
      joined_at: NOW - 6,
      interview: "started",
      interview_started_at: NOW - 5,
    };
    if (reads < 4) return [join];
    return [
      {
        ...join,
        name: "Back door",
        entity: BACK_DOOR_DEVICE.entity.id,
        interview: "successful",
        interview_ended_at: NOW - 1,
        supported: true,
      },
    ];
  }
}
