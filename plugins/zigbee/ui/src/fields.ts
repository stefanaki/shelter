import {
  AngleIcon,
  ArrowsOutCardinalIcon,
  BellRingingIcon,
  ChartBarIcon,
  ClipboardTextIcon,
  CloudIcon,
  CloudRainIcon,
  CloudWarningIcon,
  DoorIcon,
  DoorOpenIcon,
  DropHalfIcon,
  DropIcon,
  EarIcon,
  FireIcon,
  FlameIcon,
  FlaskIcon,
  GaugeIcon,
  LightningAIcon,
  LightningIcon,
  PercentIcon,
  PersonIcon,
  PersonSimpleWalkIcon,
  PlantIcon,
  PulseIcon,
  ShieldWarningIcon,
  SirenIcon,
  SpeakerHighIcon,
  SunDimIcon,
  SunHorizonIcon,
  SunIcon,
  ThermometerSimpleIcon,
  UserFocusIcon,
  VibrateIcon,
  WavesIcon,
  WaveSineIcon,
  WindIcon,
} from "@phosphor-icons/react";
import type { IconType } from "@shelter/sdk";
import type { MessageKey } from "./i18n";
import type { SensorState } from "./types.gen";

export type Severity = "alarm" | "warning" | "activity";

export interface Measure {
  kind: "measure";
  name: MessageKey;
  icon: IconType;
  unit: string | null;
  digits: number | null;
  main: boolean;
}

export interface Detection {
  kind: "detection";
  name: MessageKey;
  icon: IconType;
  iconDetected?: IconType;
  detected: MessageKey;
  clear: MessageKey;
  severity: Severity;
  when: boolean;
  main: boolean;
}

export interface Words {
  kind: "words";
  name: MessageKey;
  icon: IconType;
  words: Partial<Record<string, MessageKey>>;
  main: boolean;
}

export type Field = Measure | Detection | Words;
export type FieldId = keyof Omit<SensorState, "fields" | "measured">;

function measure(
  name: MessageKey,
  icon: IconType,
  unit: string | null,
  digits: number | null,
  main = true,
): Measure {
  return { kind: "measure", name, icon, unit, digits, main };
}

function detection(
  name: MessageKey,
  icon: IconType,
  severity: Severity,
  words: { detected: MessageKey; clear: MessageKey },
  more: { when?: boolean; iconDetected?: IconType; main?: boolean } = {},
): Detection {
  return {
    kind: "detection",
    name,
    icon,
    severity,
    ...words,
    when: more.when ?? true,
    iconDetected: more.iconDetected,
    main: more.main ?? true,
  };
}

const CLEAR = "detect.clear";

export const FIELDS: Record<FieldId, Field> = {
  // what calls for help
  water_leak: detection("field.water_leak", DropIcon, "alarm", {
    detected: "detect.leak",
    clear: "detect.dry",
  }),
  water: detection("field.water", DropIcon, "alarm", {
    detected: "detect.water",
    clear: "detect.dry",
  }),
  smoke: detection("field.smoke", FireIcon, "alarm", {
    detected: "detect.smoke",
    clear: CLEAR,
  }),
  gas: detection("field.gas", FlameIcon, "alarm", {
    detected: "detect.gas",
    clear: CLEAR,
  }),
  carbon_monoxide: detection(
    "field.carbon_monoxide",
    CloudWarningIcon,
    "alarm",
    {
      detected: "detect.carbon_monoxide",
      clear: CLEAR,
    },
  ),
  sos: detection("field.sos", SirenIcon, "alarm", {
    detected: "detect.sos",
    clear: CLEAR,
  }),
  alarm: detection("field.alarm", BellRingingIcon, "alarm", {
    detected: "detect.alarm",
    clear: CLEAR,
  }),
  alarm_1: detection("field.alarm_1", BellRingingIcon, "alarm", {
    detected: "detect.alarm",
    clear: CLEAR,
  }),
  alarm_2: detection("field.alarm_2", BellRingingIcon, "alarm", {
    detected: "detect.alarm",
    clear: CLEAR,
  }),
  // what the sensor watches for
  contact: detection(
    "field.contact",
    DoorIcon,
    "activity",
    { detected: "detect.open", clear: "detect.closed" },
    { when: false, iconDetected: DoorOpenIcon },
  ),
  occupancy: detection("field.occupancy", PersonSimpleWalkIcon, "activity", {
    detected: "detect.motion",
    clear: "detect.noMotion",
  }),
  presence: detection("field.presence", UserFocusIcon, "activity", {
    detected: "detect.present",
    clear: "detect.nobody",
  }),
  moving: detection("field.moving", ArrowsOutCardinalIcon, "activity", {
    detected: "detect.moving",
    clear: "detect.still",
  }),
  vibration: detection("field.vibration", VibrateIcon, "activity", {
    detected: "detect.vibration",
    clear: "detect.still",
  }),
  tilt: detection("field.tilt", AngleIcon, "activity", {
    detected: "detect.tilted",
    clear: "detect.level",
  }),
  rain: detection("field.rain", CloudRainIcon, "activity", {
    detected: "detect.raining",
    clear: "detect.dry",
  }),
  noise_detected: detection("field.noise_detected", EarIcon, "activity", {
    detected: "detect.noise",
    clear: "detect.quiet",
  }),
  // what wants a look; no headline while it is fine
  tamper: detection(
    "field.tamper",
    ShieldWarningIcon,
    "warning",
    { detected: "detect.tampered", clear: "detect.intact" },
    { main: false },
  ),
  test: detection(
    "field.test",
    ClipboardTextIcon,
    "warning",
    { detected: "detect.testing", clear: "detect.idle" },
    { main: false },
  ),
  // the room
  temperature: measure("field.temperature", ThermometerSimpleIcon, "°C", 1),
  humidity: measure("field.humidity", DropHalfIcon, "%", 0),
  pressure: measure("field.pressure", GaugeIcon, "hPa", 0),
  illuminance: measure("field.illuminance", SunIcon, "lx", 0),
  illuminance_raw: measure("field.illuminance_raw", SunDimIcon, null, 0, false),
  brightness_state: {
    kind: "words",
    name: "field.brightness_state",
    icon: SunHorizonIcon,
    words: {
      low: "brightness.low",
      middle: "brightness.middle",
      high: "brightness.high",
      strong: "brightness.strong",
    },
    main: true,
  },
  soil_moisture: measure("field.soil_moisture", PlantIcon, "%", 0),
  noise: measure("field.noise", SpeakerHighIcon, "dBA", 0),
  flow: measure("field.flow", WavesIcon, null, 1),
  volume_flow_rate: measure("field.volume_flow_rate", WavesIcon, "m³/h", 2),
  occupancy_level: measure("field.occupancy_level", PersonIcon, null, 0),
  // the air
  co2: measure("field.co2", CloudIcon, "ppm", 0),
  eco2: measure("field.eco2", CloudIcon, "ppm", 0),
  co: measure("field.co", CloudWarningIcon, "ppm", 0),
  voc: measure("field.voc", WindIcon, "µg/m³", 0),
  aqi: measure("field.aqi", WindIcon, null, 0),
  pm1: measure("field.pm1", WindIcon, "µg/m³", 0),
  pm25: measure("field.pm25", WindIcon, "µg/m³", 0),
  pm10: measure("field.pm10", WindIcon, "µg/m³", 0),
  hcho: measure("field.hcho", FlaskIcon, "mg/m³", 3),
  formaldehyd: measure("field.formaldehyd", FlaskIcon, "mg/m³", 3),
  // the meter
  power: measure("field.power", LightningIcon, "W", null),
  power_phase_b: measure("field.power_phase_b", LightningIcon, "W", null),
  power_phase_c: measure("field.power_phase_c", LightningIcon, "W", null),
  power_factor: measure("field.power_factor", PercentIcon, null, 2, false),
  power_factor_phase_b: measure(
    "field.power_factor_phase_b",
    PercentIcon,
    null,
    2,
    false,
  ),
  power_factor_phase_c: measure(
    "field.power_factor_phase_c",
    PercentIcon,
    null,
    2,
    false,
  ),
  power_apparent: measure(
    "field.power_apparent",
    LightningIcon,
    "VA",
    null,
    false,
  ),
  power_apparent_phase_b: measure(
    "field.power_apparent_phase_b",
    LightningIcon,
    "VA",
    null,
    false,
  ),
  power_apparent_phase_c: measure(
    "field.power_apparent_phase_c",
    LightningIcon,
    "VA",
    null,
    false,
  ),
  power_reactive: measure(
    "field.power_reactive",
    LightningIcon,
    "var",
    null,
    false,
  ),
  power_reactive_phase_b: measure(
    "field.power_reactive_phase_b",
    LightningIcon,
    "var",
    null,
    false,
  ),
  power_reactive_phase_c: measure(
    "field.power_reactive_phase_c",
    LightningIcon,
    "var",
    null,
    false,
  ),
  voltage: measure("field.voltage", LightningAIcon, "V", 0, false),
  voltage_phase_b: measure(
    "field.voltage_phase_b",
    LightningAIcon,
    "V",
    0,
    false,
  ),
  voltage_phase_c: measure(
    "field.voltage_phase_c",
    LightningAIcon,
    "V",
    0,
    false,
  ),
  current: measure("field.current", PulseIcon, "A", 2, false),
  current_phase_b: measure("field.current_phase_b", PulseIcon, "A", 2, false),
  current_phase_c: measure("field.current_phase_c", PulseIcon, "A", 2, false),
  current_neutral: measure("field.current_neutral", PulseIcon, "A", 2, false),
  ac_frequency: measure("field.ac_frequency", WaveSineIcon, "Hz", 1, false),
  energy: measure("field.energy", ChartBarIcon, "kWh", null),
  produced_energy: measure("field.produced_energy", ChartBarIcon, "kWh", null),
  energy_produced: measure("field.energy_produced", ChartBarIcon, "kWh", null),
  energy_tier_1: measure(
    "field.energy_tier_1",
    ChartBarIcon,
    "kWh",
    null,
    false,
  ),
  energy_tier_2: measure(
    "field.energy_tier_2",
    ChartBarIcon,
    "kWh",
    null,
    false,
  ),
  produced_energy_tier_1: measure(
    "field.produced_energy_tier_1",
    ChartBarIcon,
    "kWh",
    null,
    false,
  ),
  produced_energy_tier_2: measure(
    "field.produced_energy_tier_2",
    ChartBarIcon,
    "kWh",
    null,
    false,
  ),
  // which way it faces
  x_axis: measure("field.x_axis", ArrowsOutCardinalIcon, null, 0, false),
  y_axis: measure("field.y_axis", ArrowsOutCardinalIcon, null, 0, false),
  z_axis: measure("field.z_axis", ArrowsOutCardinalIcon, null, 0, false),
};

export function isFieldId(id: string): id is FieldId {
  return Object.hasOwn(FIELDS, id);
}
