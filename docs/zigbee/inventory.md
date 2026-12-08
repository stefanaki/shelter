# Zigbee inventory

What a Zigbee device can expose, and what a Zigbee network can do, as Zigbee2MQTT (Z2M) models
it. The input for the design of a Zigbee plugin and of the shared entity interfaces it would
implement. Read on 2026-11-30.

Sources were read at these commits (the "Sources" list at the end has the URLs):

| Repository | Commit | Date |
|---|---|---|
| Koenkk/zigbee-herdsman-converters (ZHC) | `0d29896` | 2026-11-29 |
| Koenkk/zigbee2mqtt (Z2M) | `3c841fd` | 2026-11-01 |
| Koenkk/zigbee2mqtt.io (docs) | `92ae15e` | 2026-11-29 |
| Koenkk/zigbee-herdsman (ZH) | `d80cda5` | 2026-11-29 |

Line numbers below refer to these commits. `exposes.ts` means
`zigbee-herdsman-converters/src/lib/exposes.ts`.

## 1. Expose model

Z2M describes each device as a list of *exposes* in `bridge/devices` →
`definition.exposes`. An expose is either *generic* (one value) or *specific* (a group of
generic features with a known meaning). Every expose has a `type`.

Source: docs `guide/usage/exposes.md`; `exposes.ts` L16–L789.

### 1.1 Fields

| Field | On | Meaning |
|---|---|---|
| `type` | all | `binary`, `numeric`, `enum`, `text`, `composite`, `list`, `light`, `switch`, `fan`, `cover`, `lock`, `climate` |
| `name` | all | Logical name, e.g. `temperature`. |
| `label` | all | Human name, e.g. `Device temperature`. |
| `property` | generic | Key in the device's state JSON. Equals `name`, or `name_endpoint` when `endpoint` is set. A composite's `property` is the key of its nested object (e.g. `color`). |
| `access` | generic | Bitmask, see 1.2. |
| `description` | all, optional | Free text. |
| `endpoint` | all, optional | Endpoint name (e.g. `l1`, `left`). `withEndpoint()` appends `_<endpoint>` to the property of the expose and of each feature (`exposes.ts` L40–L57). |
| `category` | all, optional | `config` or `diagnostic`. Absent means regular use. |
| `features` | specific, composite | Array of generic exposes. |
| `value_on`, `value_off` | binary | The two values, string or boolean. |
| `value_toggle` | binary, optional | Value that toggles, e.g. `TOGGLE`. |
| `value_min`, `value_max`, `value_step` | numeric, optional | Range and step. |
| `unit` | numeric, optional | Unit string, e.g. `°C`, `W`, `mired`, `lqi`. |
| `presets` | numeric, optional | Named special values: `{name, value, description}`. Example: `color_temp_startup` preset `previous` = 65535. |
| `values` | enum | All allowed values (strings or numbers). |
| `item_type` | list | An expose without `property`. |
| `length_min`, `length_max` | list, optional | Bounds on the list length. |
| `homeassistant` | all, optional | Hints for Home Assistant discovery. Not part of the docs contract. |

### 1.2 The access bitmask

`exposes.ts` L793–L831:

| Bit | Constant | Value | Meaning |
|---|---|---|---|
| 0 | `STATE` | `0b001` = 1 | The property appears in the published state (`zigbee2mqtt/<name>`). |
| 1 | `SET` | `0b010` = 2 | The property can be written with `zigbee2mqtt/<name>/set`. |
| 2 | `GET` | `0b100` = 4 | The property can be read with `zigbee2mqtt/<name>/get`. The docs say STATE is then also set. |
| | `STATE_SET` | 3 | Published and settable. |
| | `STATE_GET` | 5 | Published and readable on demand. |
| | `ALL` | 7 | Published, settable, readable. |

Docs examples: a sleepy sensor's temperature is 1 (it cannot be polled); a bulb's brightness
is 7; a bulb's `effect` is 2 (write-only trigger); a plug's power is 5.

Category rules, enforced by `validateCategory()` (`exposes.ts` L95–L106): a `config` expose
must have SET; a `diagnostic` expose must not have SET.

### 1.3 Generic types

| Type | Class (`exposes.ts`) | Extra fields |
|---|---|---|
| `binary` | `Binary` L188 | `value_on`, `value_off`, `value_toggle?` |
| `numeric` | `Numeric` L260 | `unit?`, `value_min?`, `value_max?`, `value_step?`, `presets?` |
| `enum` | `Enum` L320 | `values` |
| `text` | `Text` L341 | none |
| `composite` | `Composite` L360 | `features`; `property` names the nested object |
| `list` | `List` L221 | `item_type`, `length_min?`, `length_max?` |

### 1.4 Specific types

| Type | Class (`exposes.ts`) | Built-in features |
|---|---|---|
| `light` | `Light` L385 | Always `state`; adds brightness, color, level config. See 2.1. |
| `switch` | `Switch` L144 | One `state` binary. See 2.2. |
| `fan` | `Fan` L598 | `state`, then `mode` or `speed`. See 2.3. |
| `cover` | `Cover` L570 | Always `state`; adds `position`, `tilt`. See 2.4. |
| `lock` | `Lock` L165 | `state`, `lock_state`. See 2.5. |
| `climate` | `Climate` L633 | Setpoints, modes, running state. See 2.6. |

A device can carry several specific exposes, each on its own endpoint (e.g. a two-gang switch
has `switch` on `l1` and on `l2`, with properties `state_l1` and `state_l2`).

## 2. Specific types in detail

### 2.1 Light

Source: `exposes.ts` L385–L568; `modernExtend.ts` `light()` L1306–L1460;
`toZigbee.ts` converter key lists.

Features of the `light` expose:

| Feature | Type | Property | Access | Range / values | Notes |
|---|---|---|---|---|---|
| `state` | binary | `state` | 7 | `ON` / `OFF`, toggle `TOGGLE` | Always present. |
| `brightness` | numeric | `brightness` | 7 | 0..254 | |
| `min_brightness` | numeric | `min_brightness` | 7 | 1..255 | |
| `max_brightness` | numeric | `max_brightness` | 7 | 1..255 | |
| `color_temp` | numeric | `color_temp` | 7 | mired, default 150..500 | Presets: `coolest` (min), `cool` 250, `neutral` 370, `warm` 454, `warmest` (max), filtered to the range. |
| `color_temp_startup` | numeric | `color_temp_startup` | 7 | mired, as `color_temp` | Same presets plus `previous` = 65535. |
| `color_xy` | composite | `color` | 7 | `x`, `y` (numeric) | CIE 1931. |
| `color_hs` | composite | `color` | 7 | `hue`, `saturation` (numeric) | Listed before `color_xy` when the bulb prefers HS. |
| `level_config` | composite | `level_config` | 7 | see below | ZCL Level Control settings. |

`level_config` features (all access 7): `on_off_transition_time` (s), `on_transition_time` (s,
preset `disabled`), `off_transition_time` (s, preset `disabled`), `execute_if_off` (bool),
`on_level` (1..254, preset `previous`), `current_level_startup` (1..254, presets `minimum`,
`previous`).

Exposes that `light()` adds next to the light expose (not inside it):

| Expose | Type | Access | Values |
|---|---|---|---|
| `effect` | enum | 2 | `blink`, `breathe`, `okay`, `channel_change`, `finish_effect`, `stop_effect`; color lights add `colorloop`, `stop_colorloop` |
| `power_on_behavior` | enum, config | 7 | `off`, `on`, `toggle`, `previous` |
| `color_options` | composite, config | 7 | `execute_if_off` (bool, SET) |

Set-only keys accepted on `/set` without an expose (from `toZigbee.ts` key lists): `transition`,
`brightness_percent`, `on_time`, `off_wait_time`, `brightness_move`, `brightness_move_onoff`,
`brightness_step`, `brightness_step_onoff`, `color_temp_move` (alias `colortemp_move`),
`color_temp_step`, `color_temp_percent`, `hue_move`, `saturation_move`, `hue_step`,
`saturation_step`, `color_mode`, `alert`, `flash`, `rate`. The published state also carries
`color_mode`.

### 2.2 Switch

Source: `exposes.ts` L144–L163, preset `switch` L1300.

| Feature | Type | Property | Access | Values |
|---|---|---|---|---|
| `state` | binary | `state` or `state_<endpoint>` | 7 by default | `ON` / `OFF`, toggle `TOGGLE` (optional) |

`withState()` lets a definition choose the property, the access and the on/off values. Presets
`auto_lock`, `away_mode`, `valve_detection` and `window_detection` reuse `Switch` for other
on/off settings (see section 3).

### 2.3 Fan

Source: `exposes.ts` L598–L631; `modernExtend.ts` `fanControl()` L668; `constants.ts` `fanMode`.

| Feature | Type | Property | Access | Range / values |
|---|---|---|---|---|
| `state` | binary | `state` (legacy devices: `fan_state`) | 7 | `ON` / `OFF` |
| `mode` | enum | `fan_mode` | 7 | ZCL set: `off`, `low`, `medium`, `high`, `on`, `auto`, `smart` |
| `speed` | numeric | `speed` | 7 | default 1..254 |

A fan has `mode` or `speed`, never both (asserted in the code).

### 2.4 Cover

Source: `exposes.ts` L570–L596, presets L1032–L1044, `options` L835.

| Feature | Type | Property | Access | Range / values |
|---|---|---|---|---|
| `state` | enum | `state` | 3 | `OPEN`, `CLOSE`, `STOP` |
| `position` | numeric | `position` | 7 | 0..100 % |
| `tilt` | numeric | `tilt` | 7 | 0..100 % |

The docs page still shows `state` as a binary `OPEN`/`CLOSE`; the source defines an enum with
`STOP`. The `/set` converter also accepts `on`/`off` (`toZigbee.ts` `cover_state` L667).
Related exposes: `cover_mode` composite (`reversed`, `calibration`, `maintenance`, `led`),
`moving` binary, standalone `position` numeric. Related device options: `invert_cover`,
`no_position_support`, `cover_position_tilt_disable_report`, `cover_position_percent_fix`.

### 2.5 Lock

Source: `exposes.ts` L165–L186, presets L1143–L1167, L1302, L1387; `modernExtend.ts` `lock()`
L1642.

| Feature | Type | Property | Access | Values |
|---|---|---|---|---|
| `state` | binary | `state` | 7 | `LOCK` / `UNLOCK` |
| `lock_state` | enum | `lock_state` | 1 | `not_fully_locked`, `locked`, `unlocked` |

Exposes that `lock()` adds next to it: `pin_code` (composite), `action` (lock events),
`action_source_name`, `action_user`, `auto_relock_time` (0..3600 s), `sound_volume`. See
section 3.12 for their fields. Option `expose_pin` adds the PIN to the published payload.

### 2.6 Climate

Source: `exposes.ts` L633–L789; `constants.ts` L19–L134; `modernExtend.ts` `thermostat()`
L3661.

| Feature | Type | Access default | Unit | Range / values |
|---|---|---|---|---|
| `occupied_heating_setpoint` | numeric | 7 | °C | min/max/step per device |
| `current_heating_setpoint` | numeric | 7 | °C | per device; never with `occupied_heating_setpoint` |
| `occupied_cooling_setpoint` | numeric | 7 | °C | per device |
| `unoccupied_heating_setpoint` | numeric | 7 | °C | per device |
| `unoccupied_cooling_setpoint` | numeric | 7 | °C | per device |
| `local_temperature` | numeric | 5 | °C | measured |
| `local_temperature_calibration` | numeric | 7 | °C | default −2.5..2.5 step 0.1 (ZCL int8 allows −12.8..12.7) |
| `system_mode` | enum | 7 | | subset of `off`, `auto`, `cool`, `heat`, `emergency_heating`, `precooling`, `fan_only`, `dry`, `sleep` |
| `running_state` | enum | 5 | | subset of `idle`, `heat`, `cool`, `fan_only` |
| `running_mode` | enum | 5 | | subset of `off`, `cool`, `heat` |
| `fan_mode` | enum | 7 | | subset of `off`, `low`, `medium`, `high`, `on`, `auto`, `smart` |
| `swing_mode` | enum | 7 | | free list per device |
| `preset` | enum | 3 | | free list per device (e.g. `hold`, `program`, `boost`, `eco`) |
| `pi_heating_demand` | numeric | 1 | % | 0..100 (valve opening demanded) |
| `pi_cooling_demand` | numeric | 1 | % | 0..100 |
| `control_sequence_of_operation` | enum | 1 | | `cooling_only`, `cooling_with_reheat`, `heating_only`, `heating_with_reheat`, `cooling_and_heating_4-pipes`, `cooling_and_heating_4-pipes_with_reheat` |
| `setpoint_change_source` | enum | 1 | | `manual`, `schedule`, `externally` |
| `ac_louver_position` | enum | 7 | | `fully_closed`, `fully_open`, `quarter_open`, `half_open`, `three_quarters_open` |
| `weekly_schedule` | composite | 7 | | `dayofweek` (list of day enums incl. `away_or_vacation`), `transitions` (list, 1..10, of `{time{hour,minute}, heatSetpoint?, coolSetpoint?}`); marked deprecated |

`thermostat()` adds next to the climate expose: `programming_operation_mode` (`setpoint`,
`schedule`, `schedule_with_preheat`, `eco`, `schedule_with_eco`), `temperature_setpoint_hold`,
`temperature_setpoint_hold_duration`, and the four `*_setpoint_limit` numerics.
`thermostatUi()` adds `keypad_lockout` and `temperature_display_mode` (`celsius`,
`fahrenheit`). The docs list only a subset of system modes (`off`, `heat`, `cool`, `auto`,
`dry`, `fan_only`); the source allows the nine above.

## 3. Preset inventory

`exposes.ts` `presets` (L953–L1412) has 173 entries: 10 generic constructors (`binary`,
`climate`, `composite`, `cover`, `enum`, `light`, `numeric`, `text`, `list`, `switch_`) and
163 named presets. All 163 are listed below, each once, in 15 groups. Access is the number of
section 1.2. "cat" is the category: `c` config, `d` diagnostic, empty for regular. "L" is the
line in `exposes.ts`. "param" means the definition passes the range or values.

The presets are the shared vocabulary, not the whole catalog. Device definitions also build
their own exposes with the generic constructors. A count over `src/devices` and `src/lib`
found 1939 distinct non-preset names in 4867 uses; the most common are `switch_actions`,
`child_lock`, `reading_interval`, `operation_mode`, `sensitivity`, `temperature_offset`,
`humidity_offset`, `indicator`, `backlight_mode`, `fault`. Most are Tuya datapoints.

### 3.1 Environment sensors (10)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `temperature` | `temperature` | numeric | °C | 1 | | | 1312 |
| `humidity` | `humidity` | numeric | % | 1 | | | 1103 |
| `pressure` | `pressure` | numeric | hPa | 1 | | | 1276 |
| `illuminance` | `illuminance` | numeric | lx | 1 | | | 1104 |
| `illuminance_raw` | `illuminance_raw` | numeric | | 1 | | | 1105 |
| `brightness_state` | `brightness_state` | enum | | 1 | `low`, `middle`, `high`, `strong` | | 1106 |
| `soil_moisture` | `soil_moisture` | numeric | % | 1 | | | 1296 |
| `rain` | `rain` | binary | | 1 | true/false | | 1354 |
| `noise` | `noise` | numeric | dBA | 1 | | | 1220 |
| `noise_detected` | `noise_detected` | binary | | 1 | true/false | | 1221 |

Modern extends add `flow` (`msFlowMeasurement`) and the meter adds `gas` (m³) and
`volume_flow_rate` (m³/h); these are not presets.

### 3.2 Air quality (10)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `co2` | `co2` | numeric | ppm | 1 | | | 1018 |
| `eco2` | `eco2` | numeric | ppm | 1 | | | 1080 |
| `co` | `co` | numeric | ppm | 1 | | | 1019 |
| `voc` | `voc` | numeric | µg/m³ | 1 | | | 1334 |
| `aqi` | `aqi` | numeric | | 1 | | | 976 |
| `pm1` | `pm1` | numeric | µg/m³ | 1 | | | 1240 |
| `pm25` | `pm25` | numeric | µg/m³ | 1 | | | 1243 |
| `pm10` | `pm10` | numeric | µg/m³ | 1 | | | 1241 |
| `hcho` | `hcho` | numeric | mg/m³ | 1 | | | 1100 |
| `formaldehyd` | `formaldehyd` | numeric | mg/m³ | 1 | | | 1097 |

`hcho` and `formaldehyd` measure the same gas under two names.

### 3.3 Safety and alarm (12)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `smoke` | `smoke` | binary | | 1 | true/false | | 1295 |
| `gas` | `gas` | binary | | 1 | true/false | | 1098 |
| `carbon_monoxide` | `carbon_monoxide` | binary | | 1 | true/false | | 1016 |
| `water_leak` | `water_leak` | binary | | 1 | true/false (leak = true) | | 1346 |
| `water` | `water` | binary | | 1 | true/false (meaning depends on placement) | | 1348 |
| `sos` | `sos` | binary | | 1 | true/false | | 1297 |
| `tamper` | `tamper` | binary | | 1 | true/false | | 1311 |
| `test` | `test` | binary | | 1 | true/false | | 1315 |
| `vibration` | `vibration` | binary | | 1 | true/false | | 1332 |
| `tilt` | `tilt` | binary | | 1 | true/false | | 1333 |
| `warning` | `warning` | composite | | 2 | `mode` (`stop`, `burglar`, `fire`, `emergency`, `police_panic`, `fire_panic`, `emergency_panic`), `level` (`low`, `medium`, `high`, `very_high`), `strobe_level` (same), `strobe` (bool), `strobe_duty_cycle` (0..10), `duration` (s) | | 1355 |
| `squawk` | `squawk` | composite | | 2 | `state` (`system_is_armed`, `system_is_disarmed`), `level` (`low`..`very_high`), `strobe` (bool) | | 1397 |

The IAS Zone extend (`modernExtend.ts` `IAS_EXPOSE_LOOKUP` L70, `iasZoneAlarm()` L1819) adds
binaries outside the presets, all access 1: `alarm`, `alarm_1`, `alarm_2`, `pressure` (a
binary, unlike the numeric preset), `supervision_reports` (d), `restore_reports` (d),
`ac_status` (d), `trouble` (d), `battery_defect` (d), and `<zone>_alarm_1`/`<zone>_alarm_2`
when a zone uses both bits. Zone types: `occupancy`, `contact`, `smoke`, `water_leak`, `rain`,
`pressure`, `carbon_monoxide`, `sos`, `vibration`, `alarm`, `gas`, `generic`.

### 3.4 Presence, motion, contact, orientation (13)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `occupancy` | `occupancy` | binary | | 1 | true/false | | 1222 |
| `occupancy_level` | `occupancy_level` | numeric | | 1 | | | 1223 |
| `presence` | `presence` | binary | | 1 | true/false | | 1275 |
| `contact` | `contact` | binary | | 1 | `value_on` false, `value_off` true (true = closed) | | 1028 |
| `moving` | `moving` | binary | | 1 | true/false | | 1383 |
| `x_axis` | `x_axis` | numeric | | 1 | accelerometer | | 1384 |
| `y_axis` | `y_axis` | numeric | | 1 | accelerometer | | 1385 |
| `z_axis` | `z_axis` | numeric | | 1 | accelerometer | | 1386 |
| `angle` | param name | numeric | ° | 1 | −360..360 | | 974 |
| `angle_axis` | param name | numeric | ° | 1 | −90..90 | | 975 |
| `cube_side` | param name | numeric | | 1 | 0..6 step 1 | | 1047 |
| `detection_interval` | `detection_interval` | numeric | s | 7 | 2..65535 | c | 1071 |
| `motion_sensitivity_select` | `motion_sensitivity` | enum | | 7 | param | c | 1218 |

Related device options: `occupancy_timeout`, `no_occupancy_since`, `presence_timeout`,
`vibration_timeout` (section 5.5).

### 3.5 Energy and metering (23)

| Preset | Property | Type | Unit | Access | cat | L |
|---|---|---|---|---|---|---|
| `power` | `power` | numeric | W | 1 | | 1246 |
| `power_phase_b` | `power_phase_b` | numeric | W | 1 | | 1247 |
| `power_phase_c` | `power_phase_c` | numeric | W | 1 | | 1248 |
| `power_factor` | `power_factor` | numeric | | 1 | | 1249 |
| `power_factor_phase_b` | `power_factor_phase_b` | numeric | | 1 | | 1250 |
| `power_factor_phase_c` | `power_factor_phase_c` | numeric | | 1 | | 1251 |
| `power_apparent` | `power_apparent` | numeric | VA | 1 | | 1252 |
| `power_apparent_phase_b` | `power_apparent_phase_b` | numeric | VA | 1 | | 1253 |
| `power_apparent_phase_c` | `power_apparent_phase_c` | numeric | VA | 1 | | 1255 |
| `power_reactive` | `power_reactive` | numeric | VAR | 1 | | 1270 |
| `power_reactive_phase_b` | `power_reactive_phase_b` | numeric | VAR | 1 | | 1271 |
| `power_reactive_phase_c` | `power_reactive_phase_c` | numeric | VAR | 1 | | 1273 |
| `voltage` | `voltage` | numeric | V | 1 | | 1335 |
| `voltage_phase_b` | `voltage_phase_b` | numeric | V | 1 | | 1336 |
| `voltage_phase_c` | `voltage_phase_c` | numeric | V | 1 | | 1341 |
| `current` | `current` | numeric | A | 1 | | 1048 |
| `current_phase_b` | `current_phase_b` | numeric | A | 1 | | 1049 |
| `current_phase_c` | `current_phase_c` | numeric | A | 1 | | 1054 |
| `current_neutral` | `current_neutral` | numeric | A | 1 | | 1059 |
| `ac_frequency` | `ac_frequency` | numeric | Hz | 1 | | 967 |
| `energy` | `energy` | numeric | kWh | 1 | | 1088 |
| `produced_energy` | `produced_energy` | numeric | kWh | 1 | | 1089 |
| `energy_produced` | `energy_produced` | numeric | kWh | 1 | | 1090 |

The `electricityMeter()` extend (`modernExtend.ts` L2598, `genericMeter()` L2117) usually
raises these to access 5 and adds `energy_tier_1`, `energy_tier_2`, `produced_energy_tier_1`,
`produced_energy_tier_2` (kWh). `produced_energy` and `energy_produced` are duplicates.

### 3.6 Power source and device health (9)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `battery` | `battery` | numeric | % | 1 | 0..100 | d | 998 |
| `battery_low` | `battery_low` | binary | | 1 | true/false | d | 1005 |
| `battery_voltage` | `voltage` | numeric | mV | 1 | | d | 1009 |
| `device_temperature` | `device_temperature` | numeric | °C | 1 | | d | 1078 |
| `cpu_temperature` | `cpu_temperature` | numeric | °C | 1 | | | 1045 |
| `power_outage_count` | `power_outage_count` | numeric | | 1 | | d | 1262 |
| `trigger_count` | `trigger_count` | numeric | | 1 | | d | 1316 |
| `calibrated` | `calibrated` | binary | | 1 | true/false | d | 1014 |
| `setup` | `setup` | binary | | 1 | true/false | d | 1281 |

`battery_voltage` publishes on the same property, `voltage`, as the mains preset but in mV.
The `battery()` extend (`modernExtend.ts` L393) raises `battery` to access 5.

### 3.7 Controls and events (3)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `action` | `action` | enum | | 1 | param | d | 969 |
| `action_duration` | `action_duration` | numeric | s | 1 | | d | 971 |
| `action_group` | `action_group` | numeric | | 1 | group id | | 973 |

Section 4 covers the action values and companions.

### 3.8 Light (13)

| Preset | Builds | Access | cat | L |
|---|---|---|---|---|
| `light_brightness` | light: state, brightness | | | 1114 |
| `light_brightness_color` | + color_xy and color_hs (order by param) | | | 1115 |
| `light_brightness_colorhs` | + color_hs | | | 1117 |
| `light_brightness_colortemp` | + color_temp, color_temp_startup (range param) | | | 1118 |
| `light_brightness_colortemp_color` | + color_temp, color_temp_startup, color_xy, color_hs | | | 1120 |
| `light_brightness_colortemp_colorhs` | + color_temp, color_temp_startup, color_hs | | | 1126 |
| `light_brightness_colortemp_colorxy` | + color_temp, color_temp_startup, color_xy | | | 1128 |
| `light_brightness_colorxy` | + color_xy | | | 1130 |
| `light_colorhs` | light: state, color_hs (no brightness) | | | 1131 |
| `light_color_options` | composite `color_options`: `execute_if_off` | 7 | c | 1132 |
| `effect` | enum: `blink`, `breathe`, `okay`, `channel_change`, `finish_effect`, `stop_effect` | 2 | | 1084 |
| `min_brightness` | numeric 1..255 | 7 | | 1410 |
| `max_brightness` | numeric 1..255 | 7 | | 1411 |

### 3.9 Switch and plug (7)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `switch` | `state` | switch | | 7 | `ON`/`OFF`/`TOGGLE` | | 1300 |
| `switch_type` | `switch_type` | enum | | 7 | `toggle`, `momentary` | | 1301 |
| `power_on_behavior` | `power_on_behavior` | enum | | 7 | default `off`, `previous`, `on` (param) | c | 1257 |
| `power_outage_memory` | `power_outage_memory` | binary | | 7 | true/false | c | 1266 |
| `auto_off` | `auto_off` | binary | | 7 | true/false (off below 2 W for N min) | c | 979 |
| `overload_protection` | `overload_protection` | numeric | W | 7 | param | c | 1233 |
| `consumer_connected` | `consumer_connected` | binary | | 1 | true/false | d | 1022 |

### 3.10 Device configuration and indicators (10)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `child_lock` | `child_lock` | binary | | 3 | `LOCK`/`UNLOCK` | | 1017 |
| `button_lock` | `button_lock` | binary | | 7 | `ON`/`OFF` | c | 1012 |
| `keypad_lockout` | `keypad_lockout` | enum | | 7 | `unlock`, `lock1`, `lock2` | | 1107 |
| `flip_indicator_light` | `flip_indicator_light` | binary | | 7 | `ON`/`OFF` | c | 1092 |
| `led_disabled_night` | `led_disabled_night` | binary | | 7 | true/false | c | 1109 |
| `trigger_indicator` | `trigger_indicator` | binary | | 7 | true/false | c | 1320 |
| `mode_switch_select` | `mode_switch` | enum | | 7 | param | c | 1216 |
| `operation_mode_select` | `operation_mode` | enum | | 7 | param | c | 1231 |
| `identify` | `identify` | enum | | 2 | `identify` | c | 1409 |
| `identify_duration` | `identify` | numeric | seconds | 2 | 0..30 | c | 1402 |

### 3.11 Cover (5)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `cover_position` | cover | cover | | | state + position | | 1032 |
| `cover_position_tilt` | cover | cover | | | state + position + tilt | | 1033 |
| `cover_tilt` | cover | cover | | | state + tilt | | 1034 |
| `cover_mode` | `cover_mode` | composite | | 7 | `reversed`, `calibration`, `maintenance`, `led` (all bool) | | 1035 |
| `position` | `position` | numeric | % | 1 | | | 1245 |

### 3.12 Lock and door (9)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `lock` | lock | lock | | | `state` + `lock_state` | | 1143 |
| `lock_action` | `action` | enum | | 1 | `unknown`, `lock`, `unlock`, `lock_failure_invalid_pin_or_id`, `lock_failure_invalid_schedule`, `unlock_failure_invalid_pin_or_id`, `unlock_failure_invalid_schedule`, `one_touch_lock`, `key_lock`, `key_unlock`, `auto_lock`, `schedule_lock`, `schedule_unlock`, `manual_lock`, `manual_unlock`, `non_access_user_operational_event` | | 1144 |
| `lock_action_source_name` | `action_source_name` | enum | | 1 | `keypad`, `rfid`, `manual`, `rf` | | 1163 |
| `lock_action_user` | `action_user` | numeric | | 1 | user id | | 1167 |
| `pincode` | `pin_code` | composite | | 7 | `user` (num), `user_type` (`unrestricted`, `year_day_schedule`, `week_day_schedule`, `master`, `non_access`), `user_enabled` (bool), `pin_code` (num; null clears) | | 1387 |
| `auto_lock` | `auto_lock` | switch | | 3 | `AUTO`/`MANUAL` | | 977 |
| `auto_relock_time` | `auto_relock_time` | numeric | s | 7 | 0.. (0 = off) | | 984 |
| `sound_volume` | `sound_volume` | enum | | 7 | `silent_mode`, `low_volume`, `high_volume` | | 1298 |
| `door_state` | `door_state` | enum | | 1 | `open`, `closed`, `error_jammed`, `error_forced_open`, `error_unspecified`, `undefined` | | 1302 |

### 3.13 Climate and heating (23)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `local_temperature` | `local_temperature` | numeric | °C | 5 | | | 1141 |
| `max_cool_setpoint_limit` | same | numeric | °C | 7 | param | | 1168 |
| `min_cool_setpoint_limit` | same | numeric | °C | 7 | param | | 1175 |
| `max_heat_setpoint_limit` | same | numeric | °C | 7 | param | | 1182 |
| `min_heat_setpoint_limit` | same | numeric | °C | 7 | param | | 1189 |
| `max_temperature` | same | numeric | °C | 3 | 15..35 | | 1196 |
| `min_temperature` | same | numeric | °C | 3 | 1..15 | | 1214 |
| `max_temperature_limit` | same | numeric | °C | 3 | 0..35 (floor sensor cut-out) | | 1198 |
| `min_temperature_limit` | same | numeric | °C | 3 | 1..5 (frost protection) | | 1206 |
| `comfort_temperature` | same | numeric | °C | 3 | 0..30 | | 1020 |
| `eco_temperature` | same | numeric | °C | 3 | 0..35 | | 1082 |
| `holiday_temperature` | same | numeric | °C | 3 | 0..30 | | 1101 |
| `away_preset_temperature` | same | numeric | °C | 3 | −10..35 | c | 991 |
| `away_preset_days` | same | numeric | | 3 | 0..100 | | 990 |
| `away_mode` | `away_mode` | switch | | 3 | `ON`/`OFF` | | 989 |
| `boost_time` | same | numeric | s | 3 | 0..900 | | 1011 |
| `deadzone_temperature` | same | numeric | °C | 3 | 0..5 step 1 | | 1064 |
| `eco_mode` | same | binary | | 3 | `ON`/`OFF` | | 1081 |
| `programming_operation_mode` | same | enum | | 7 | default `setpoint`, `schedule`, `schedule_with_preheat`, `eco` | | 1277 |
| `pilot_wire_mode` | same | enum | | 7 | default `comfort`, `eco`, `frost_protection`, `off`, `comfort_-1`, `comfort_-2` | | 1350 |
| `external_temperature_input` | same | numeric | °C | 7 | 0..55 | c | 1288 |
| `temperature_sensor_select` | `sensor` | enum | | 3 | param | c | 1313 |
| `fan` | fan | fan | | | see 2.3 | | 1091 |

### 3.14 Window, schedule and valve features of thermostats (12)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `open_window` | `open_window` | binary | | 3 | `ON`/`OFF` | | 1224 |
| `open_window_temperature` | same | numeric | °C | 3 | 0..35 | | 1225 |
| `window_detection` | `window_detection` | switch | | 3 | `ON`/`OFF` (deprecated) | | 1375 |
| `window_detection_bool` | `window_detection` | binary | | 7 (param) | true/false | c | 1379 |
| `window_open` | `window_open` | binary | | 1 (param) | true/false | d | 1381 |
| `schedule` | `schedule` | binary | | 7 | true/false | c | 1283 |
| `schedule_settings` | `schedule_settings` | text | | 7 | free text | c | 1287 |
| `week` | `week` | enum | | 3 | `5+2`, `6+1`, `7` | | 1373 |
| `force` | `force` | enum | | 3 | `normal`, `open`, `close` | | 1096 |
| `valve_alarm` | `valve_alarm` | binary | | 1 | true/false | d | 1322 |
| `valve_detection` | `valve_detection` | switch | | 3 | `ON`/`OFF` (kept for compatibility) | | 1326 |
| `valve_detection_bool` | `valve_detection` | binary | | 7 | true/false | c | 1328 |

### 3.15 Water valves (4)

| Preset | Property | Type | Unit | Access | Range / values | cat | L |
|---|---|---|---|---|---|---|---|
| `valve_switch` | `state` | binary | | 7 | `OPEN`/`CLOSE` | | 1324 |
| `valve_state` | `valve_state` | binary | | 1 | `OPEN`/`CLOSED` | | 1325 |
| `valve_position` | `position` | numeric | | 7 | 0..100 | | 1323 |
| `dry` | `dry` | binary | | 1 | true/false (water shortage) | | 1099 |

Group totals: 10 + 10 + 12 + 13 + 23 + 9 + 3 + 13 + 7 + 10 + 5 + 9 + 23 + 12 + 4 = 163.

## 4. Events

Zigbee has no event channel in Z2M's model. A device event is a state property that the device
publishes once per occurrence. The main one is `action`.

### 4.1 The `action` enum

- `action` is an `enum` with access 1 (STATE only). Its `values` list every action the device
  can send (`presets.action`, `exposes.ts` L969).
- Each press publishes `{"action": "<value>", ...}` on `zigbee2mqtt/<name>`. The value is not
  a lasting state. Z2M keeps `action` and `action_.*` out of its state cache
  (`lib/state.ts` L10–L12, `CACHE_IGNORE_PROPERTIES`), so the field appears only in the
  message of the event.
- Multi-endpoint devices suffix the value with the endpoint: `on_l1`, `single_left`
  (`postfixWithEndpointName()`).
- Z2M's Home Assistant settings include `experimental_event_entities` and
  `legacy_action_sensor` (`api.ts` settings type): two ways to present `action` downstream.

Values from the standard ZCL command extends (`modernExtend.ts`):

| Source cluster | Extend | Values |
|---|---|---|
| genOnOff | `commandsOnOff()` L749 | `on`, `off`, `toggle` |
| genLevelCtrl | `commandsLevelCtrl()` L1474 | `brightness_move_to_level`, `brightness_move_up`, `brightness_move_down`, `brightness_step_up`, `brightness_step_down`, `brightness_stop` |
| lightingColorCtrl | `commandsColorCtrl()` L1529 | `color_temperature_move_stop`, `color_temperature_move_up`, `color_temperature_move_down`, `color_temperature_step_up`, `color_temperature_step_down`, `enhanced_move_to_hue_and_saturation`, `move_to_hue_and_saturation`, `color_hue_step_up`, `color_hue_step_down`, `color_saturation_step_up`, `color_saturation_step_down`, `color_loop_set`, `color_temperature_move`, `color_move`, `hue_move`, `hue_stop`, `move_to_saturation`, `move_to_hue`, `stop_move_step` |
| closuresWindowCovering | `commandsWindowCovering()` L1735 | `open`, `close`, `stop` |
| genScenes | `commandsScenes()` L2745 | `recall_<id>`, `store_<id>`, `add`, `remove`, `remove_all` |
| ssIasAce (keypads) | `fz.command_arm` and friends | `disarm`, `arm_day_zones`, `arm_night_zones`, `arm_all_zones`, `exit_delay`, `entry_delay`, `not_ready`, `in_alarm`, …, `panic`, `emergency` |
| closuresDoorLock | `lock_action` preset | the 16 lock values of 3.12 |

Vendor values come from manufacturer clusters (Xiaomi multistate input, Tuya datapoints, Hue
and IKEA remotes). A count of the literal `e.action([...])` lists in `src/devices` (409 lists,
807 distinct values; modern extends not counted) gives the most common: `off` 96, `on` 93,
`single` 65, `brightness_move_up` 64, `brightness_stop` 64, `brightness_move_down` 63,
`double` 59, `brightness_step_up`/`_down` 51, `hold` 46, `scene_1`..`scene_6`, `recall_*`,
`release` 26, `toggle` 23, `triple` 13, `long`, and button-numbered forms such as `1_single`,
`button_1_hold`, `single_left`. Patterns: press kind (`single`, `double`, `triple`,
`quadruple`, `hold`, `long`, `release`), button index or side, rotation (`rotate_left`, …),
cube gestures (`shake`, `flip90`, `flip180`, `slide`, `tap`; each in one to three device
files).

### 4.2 `action_*` companions

The same message can carry parameters of the action. Found in `fromZigbee.ts` and `lib/*.ts`
(occurrence count in brackets):

| Companion | Meaning | Set by |
|---|---|---|
| `action_group` | Group id the command was sent to | `addActionGroup()` (`utils.ts` L225), most command converters |
| `action_level` | Target level of move-to-level | `command_move_to_level` |
| `action_transition_time` | Transition, s | move-to-level, step, color commands |
| `action_rate` | Move rate | `command_move` |
| `action_step_size` | Step size | `command_step` |
| `action_brightness_delta` | Simulated brightness delta | option `simulated_brightness` |
| `action_code`, `action_zone` | Keypad code and zone | `command_arm` |
| `action_source_name`, `action_user` | Lock event source and user | lock converters |
| `action_duration` | Press duration, s (preset) | vendor converters |
| `action_hue`, `action_saturation`, `action_color`, `action_color_temperature`, `action_enhanced_hue`, `action_start_hue`, `action_direction`, `action_update_flags`, `action_time` | Color command parameters | color converters |
| `action_scene` | Scene id | scene converters |
| `action_angle`, `action_side`, `action_from_side`, `action_to_side`, `action_rotation_*`, `action_slide_*` | Cube and knob gestures | vendor converters |
| `action_buttons`, `action_repeat`, `action_speed`, `action_type`, `action_mode`, `action_minimum`, `action_maximum`, `action_transaction` | Vendor-specific details | vendor converters |

### 4.3 Other event-like exposes

- Momentary binaries that a device sets and clears: `occupancy`, `vibration`, `tilt`,
  `contact` changes, IAS alarms. Options `occupancy_timeout`, `vibration_timeout` and
  `presence_timeout` make Z2M clear them after a time; `no_occupancy_since` publishes
  `{"no_occupancy_since": N}` at chosen seconds after the last occupancy.
- Option `state_action` republishes a state change as an `action` too.
- `bridge/event` (section 6.1): `device_joined`, `device_announce`, `device_leave`,
  `device_interview` (`started`, `successful`, `failed`).
- Retained topics that change rarely: `<name>/availability`, the `update` object (section 5).

## 5. Device-level facts

### 5.1 `bridge/devices` (retained)

Source: `api.ts` `Zigbee2MQTTDevice` L269; `bridge.ts` L868–L888; docs
`mqtt_topics_and_messages.md`.

| Field | Type | Values |
|---|---|---|
| `ieee_address` | string | 64-bit IEEE address, `0x…`; the stable id |
| `network_address` | number | 16-bit short address; changes on rejoin |
| `type` | string | `Coordinator`, `Router`, `EndDevice`, `Unknown`, `GreenPower` (ZH `DeviceType`) |
| `friendly_name` | string | user name; `/` allowed for folders; the MQTT topic |
| `description` | string? | user text |
| `disabled` | bool | device option |
| `supported` | bool | false → `definition` null |
| `definition` | object? | `source` (`native`, `generated`, `external`), `model`, `vendor`, `description`, `exposes`, `options`, `supports_ota`, `icon`, `version` |
| `power_source` | string? | `Unknown`, `Mains (single phase)`, `Mains (3 phase)`, `Battery`, `DC Source`, `Emergency mains constantly powered`, `Emergency mains and transfer switch` (ZH `POWER_SOURCES`) |
| `model_id` | string? | ZCL `modelId` from genBasic |
| `manufacturer` | string? | ZCL `manufacturerName` |
| `software_build_id` | string? | firmware build |
| `date_code` | string? | firmware date |
| `interview_state` | string | `PENDING`, `IN_PROGRESS`, `SUCCESSFUL`, `FAILED` |
| `interviewing`, `interview_completed` | bool | deprecated mirrors of `interview_state` |
| `endpoints` | map | per endpoint id: `name?`, `clusters {input[], output[]}`, `bindings[] {cluster, target {type: endpoint, ieee_address, endpoint} or {type: group, id}}`, `configured_reportings[] {cluster, attribute, minimum_report_interval, maximum_report_interval, reportable_change}`, `scenes[] {id, name}` |

`definition.options` lists the device options as exposes (section 5.5).

### 5.2 Added to every device state

| Field | Source | Notes |
|---|---|---|
| `linkquality` | Z2M `lib/model/device.ts` L10–L15, L63; `controller.ts` L436–L439 | numeric, unit `lqi`, 0..255, access 1, diagnostic. Appended to every device's exposes. |
| `last_seen` | `controller.ts` L431–L434 | When `advanced.last_seen` is `ISO_8601`, `ISO_8601_local` or `epoch`. Default `disable`. |
| `elapsed` | `receive.ts` L164 | ms since the previous message, when `advanced.elapsed`. |
| `device` | `controller.ts` L408–L428 | When `mqtt.include_device_information`: `friendlyName`, `model`, `ieeeAddr`, `networkAddress`, `type`, `manufacturerID`, `powerSource`, `applicationVersion`, `stackVersion`, `zclVersion`, `hardwareVersion`, `dateCode`, `softwareBuildID`, `manufacturerName`. |
| `update` | `otaUpdate.ts` L16–L29 | `state` (`idle`, `available`, `scheduled`, `updating`), `installed_version`, `latest_version`, `latest_source`, `latest_release_notes`, and while updating `progress` (%) and `remaining` (s). |

### 5.3 Availability

Docs `configuration/device-availability.md`. Topic `zigbee2mqtt/<name>/availability`,
retained, `{"state": "online" | "offline"}`. Off by default. Active (mains) devices: offline
after 10 min without a message, after a failed ping; backoff and jitter settings. Passive
(battery) devices: offline after 1500 min (25 h), no ping. Per-device override. On
reconnect, Z2M reads `state`, `brightness`, `color_temp`, `color`.

### 5.4 Per-device MQTT topics

| Topic | Direction | Payload |
|---|---|---|
| `<name>` | out | state JSON |
| `<name>/availability` | out | `{"state": "online"}` |
| `<name>/set`, `<name>/<endpoint>/set` | in | JSON of properties; groups too |
| `<name>/set/<attribute>`, `<name>/<endpoint>/set/<attribute>` | in | raw value |
| `<name>/get`, `<name>/<endpoint>/get`, `…/get/<attribute>` | in | `{"<property>": ""}` |

Keys every device accepts on `/set` (`index.ts` `prepareDefinition()` L419–L437):
`scene_store`, `scene_recall`, `scene_add`, `scene_remove`, `scene_remove_all`,
`scene_rename` (docs `scenes.md`), `read` and `write` (raw ZCL attribute access), `command`
and `zclcommand` (raw ZCL command), `reset` (genBasic factory reset).

### 5.5 Device and group options

Generic device options (docs `devices-groups.md`; `api.ts` `Zigbee2MQTTDeviceOptions`):
`friendly_name`, `description`, `retain`, `retention`, `qos`, `disabled`, `availability`,
`optimistic`, `debounce`, `debounce_ignore`, `throttle`, `filtered_attributes`,
`filtered_cache`, `filtered_optimistic`, `icon`, `homeassistant`,
`disable_automatic_update_check`. Defaults for all devices go under `device_options`.

Group options: `friendly_name`, `description`, `retain`, `qos`, `transition`, `optimistic`,
`off_state` (`all_members_off`, `last_member_state`), `filtered_*`, `homeassistant`.

Device-specific options are exposes with access 2 in `definition.options`. The shared ones
(`exposes.ts` `options` L835–L952, 25 entries): `<x>_calibration`, `<x>_precision`,
`invert_cover`, `illuminance_raw`, `color_sync`, `thermostat_unit`,
`homeassistant_climate_modes`, `expose_pin`, `occupancy_timeout` (two variants),
`vibration_timeout`, `simulated_brightness`, `no_occupancy_since` (two variants),
`presence_timeout`, `no_position_support`, `transition`, `measurement_poll_interval`,
`illuminance_below_threshold_check`, `state_action`, `identify_timeout`,
`cover_position_tilt_disable_report`, `cover_position_percent_fix`,
`local_temperature_based_on_sensor`, `unfreeze_support`. ZHC adds `<x>_calibration` and
`<x>_precision` automatically for these numeric exposes (`utils.ts` L160–L182): `ac_frequency`,
`temperature`, `humidity`, `pressure`, `pm25`, `power`, `current`, `current_phase_b`,
`current_phase_c`, `current_neutral`, `voltage`, `voltage_phase_b`, `voltage_phase_c`,
`power_phase_b`, `power_phase_c`, `energy`, `device_temperature`, `soil_moisture`, `co2`,
`illuminance`, `voc`, `formaldehyd`, `co`.

## 6. Network operations

### 6.1 Bridge topics Z2M publishes

Source: `api.ts` `Zigbee2MQTTAPI` L338–L452; retain flags from `bridge.ts` L826, L911,
L925, `externalJS.ts` L225, `mqtt.ts` L158; docs `mqtt_topics_and_messages.md`.

| Topic | Retained | Content |
|---|---|---|
| `bridge/state` | yes | `{"state": "online" | "offline"}` |
| `bridge/info` | yes | version, commit, coordinator (`ieee_address`, `type`, `meta`), network (`pan_id`, `extended_pan_id`, `channel`), `log_level`, `permit_join`, `permit_join_end`, `restart_required`, `config`, `config_schema`, `os`, `mqtt` |
| `bridge/devices` | yes | section 5.1 |
| `bridge/groups` | yes | `[{id, friendly_name, description?, scenes[], members[{ieee_address, endpoint}]}]` |
| `bridge/definitions` | yes | ZCL `clusters`, `custom_clusters` per device, `actions` names for `bridge/request/action` |
| `bridge/event` | no | `device_joined`, `device_announce`, `device_leave`, `device_interview` |
| `bridge/logging` | no | `{level, message, namespace}` |
| `bridge/health` | yes (`health.ts` L76) | `response_time`, `os`, `process`, `mqtt` counters, per-device `messages`, `messages_per_sec`, `leave_count`, `network_address_changes` |
| `bridge/extensions`, `bridge/converters` | yes | `[{name, code}]` of user JS |
| `bridge/response/<request>` | no | `{status: ok|error, data, error?, transaction?}` |

### 6.2 Bridge request topics

A request goes to `zigbee2mqtt/bridge/request/<topic>`; the reply comes on
`zigbee2mqtt/bridge/response/<topic>`. An optional `transaction` field is echoed. A device
argument may carry `/<endpoint>`, e.g. `my_remote/left`.

Z2M handles 42 request topics, plus one deprecated alias. The list is the union of the
`requestLookup` map in `lib/extension/bridge.ts` L33–L58 and the topic regexes of
`bind.ts` L191, `configure.ts` L16, `groups.ts` L39, `networkMap.ts` L17, `otaUpdate.ts`
L53 and `externalJS.ts` L39. Payload types are from `lib/types/api.ts` L454–L944.

**General (13)**

| Topic | Does | Payload |
|---|---|---|
| `permit_join` | Opens or closes joining, network-wide or through one router. | `{"time": 0..254, "device"?: name}`; 0 closes |
| `health_check` | Reports whether Z2M is healthy. | empty → `{healthy}` |
| `coordinator_check` | Lists routers missing from the coordinator's memory (TI adapters only). | empty → `{missing_routers[]}` |
| `restart` | Restarts Z2M. | empty |
| `networkmap` | Scans the mesh; network slow for 10 s–2 min. | `{"type": "raw"|"graphviz"|"plantuml", "routes": bool}` |
| `backup` | Zips the `data` folder (config, database, coordinator backup). | empty → `{zip: base64}` |
| `install_code/add` | Adds a Zigbee 3.0 install code to the coordinator. | `{"value": code}` |
| `options` | Changes any Z2M setting. | `{"options": {...}}` → `{restart_required}` |
| `action` | Runs a named ZHC action, e.g. `raw` ZCL/ZDO. | `{"action": name, "params"?: {...}}` |
| `extension/save` | Saves a user JS extension. | `{"name", "code"}` |
| `extension/remove` | Removes one. | `{"name"}` |
| `converter/save` | Saves a user external converter. | `{"name", "code"}` |
| `converter/remove` | Removes one. | `{"name"}` |

**Device (19)**

| Topic | Does | Payload |
|---|---|---|
| `device/remove` | Asks the device to leave; `force` deletes from the DB only; `block` refuses rejoin. | `{"id", "force"?, "block"?, "keep_config"?, "clear_cache"?}` |
| `device/rename` | Changes `friendly_name`. | `{"from", "to", "homeassistant_rename"?}` or `{"last": true, "to"}` |
| `device/options` | Changes device options. | `{"id", "options": {...}}` → `{from, to, restart_required}` |
| `device/interview` | Re-reads endpoints, clusters, basic attributes. | `{"id"}` |
| `device/configure` | Re-runs the definition's configure (binds, reporting). | `{"id"}` or id string |
| `device/generate_external_definition` | Returns a generated converter for an unsupported device. | `{"id"}` → `{source}` |
| `device/bind` | Binds a source endpoint to a device or group for given clusters. | `{"from", "from_endpoint"?, "to", "to_endpoint"?, "clusters"?, "skip_disable_reporting"?}` → `{clusters, failed}` |
| `device/unbind` | Removes such a binding. | same as bind |
| `device/binds/clear` | Clears all bindings, or those to given IEEE addresses. | `{"target", "ieee_list"?}` |
| `device/reporting/configure` | Sends ZCL Configure Reporting. | `{"id", "endpoint", "cluster", "attribute", "minimum_report_interval", "maximum_report_interval", "reportable_change"?, "option"?}`; max 65535 disables |
| `device/configure_reporting` | Deprecated alias of the above. | same |
| `device/reporting/read` | Reads the reporting configuration. | `{"id", "endpoint", "cluster", "configs": [{"attribute", "direction"?}], "manufacturer_code"?}` |
| `device/ota_update/check` | Checks for a newer image. | `{"id", "url"?}` → `{update_available, source?, release_notes?}` |
| `device/ota_update/check/downgrade` | Checks for an older image. | same |
| `device/ota_update/update` | Starts the upgrade; 10–100 min. | `{"id", "url"?, "hex"?, "image_block_request_timeout"?, "image_block_response_delay"?, "default_maximum_data_size"?}` → `{from, to}` |
| `device/ota_update/update/downgrade` | Starts a downgrade. | same |
| `device/ota_update/update/abort` | Aborts a running update. | `{"id"}` |
| `device/ota_update/schedule` | Updates on the device's next own check (sleepy devices). | `{"id", "url"?, "hex"?}` |
| `device/ota_update/schedule/downgrade` | Same, downgrade. | same |
| `device/ota_update/unschedule` | Cancels a schedule. | `{"id"}` |

(The table has 20 rows: 19 topics plus the deprecated alias.)

**Group (7)**

| Topic | Does | Payload |
|---|---|---|
| `group/add` | Creates a group. | `{"friendly_name", "id"?}` or name |
| `group/remove` | Deletes a group; `force` skips member confirmation. | `{"id", "force"?}` |
| `group/rename` | Renames a group. | `{"from", "to", "homeassistant_rename"?}` |
| `group/options` | Changes group options. | `{"id", "options": {...}}` |
| `group/members/add` | Adds a device endpoint to a group (stored on the device). | `{"group", "device", "endpoint"?, "skip_disable_reporting"?}` |
| `group/members/remove` | Removes it. | same |
| `group/members/remove_all` | Removes the device from all groups. | `{"device", "endpoint"?, "skip_disable_reporting"?}` |

**Touchlink (3)** — TI adapters fully, Silicon Labs partly; scan is disruptive.

| Topic | Does | Payload |
|---|---|---|
| `touchlink/scan` | Finds Touchlink devices near the coordinator (up to 1 min). | empty → `{found: [{ieee_address, channel}]}` |
| `touchlink/identify` | Makes a nearby device blink. | `{"ieee_address", "channel"}` |
| `touchlink/factory_reset` | Resets a nearby device (first found, or the one given). | empty or `{"ieee_address", "channel"}` |

### 6.3 Concepts behind the operations

| Concept | What it is | Source |
|---|---|---|
| Groups | A ZCL group id stored on each member. A `/set` to a group is one broadcast. Group state is derived from members (`off_state`, `optimistic`). | docs `groups.md` |
| Scenes | Stored on the device per group or device: `scene_store`, `scene_add` (with transition), `scene_recall`, `scene_remove`, `scene_remove_all`, `scene_rename` via `/set`. | docs `scenes.md` |
| Binding | Device-to-device control without the hub; clusters `genScenes`, `genOnOff`, `genLevelCtrl`, `lightingColorCtrl`, `closuresWindowCovering`. Works when Z2M is down. | docs `binding.md` |
| Reporting | Device pushes attribute changes by min/max interval and minimum change. | docs `mqtt_topics_and_messages.md` |
| OTA | Images from Koenkk/zigbee-OTA or a custom index; upgrade, downgrade, schedule, abort; re-interview and re-configure after. | docs `ota_updates.md` |
| Network map | Raw: `nodes[] {ieeeAddr, friendlyName, type, networkAddress, manufacturerName, modelID, failed, lastSeen, definition}`, `links[] {source, target, lqi, depth, relationship, routes[]}`; or Graphviz/PlantUML text. | `api.ts` `Zigbee2MQTTNetworkMap` |
| Backup | Base64 zip of the data folder, incl. `coordinator_backup.json` where the adapter supports it. | docs |
| Interview | Reads node descriptor, endpoints, clusters, genBasic; sets `interview_state`. | docs |
| Install code | Zigbee 3.0 secure join with a per-device key. | docs |
| Raw access | `/set` `read`, `write`, `command`, `zclcommand`; `bridge/request/action` `raw`. | `index.ts`, docs |

## 7. ZCL cross-reference

ZH defines 129 clusters in `src/zspec/zcl/definition/cluster.ts`. The table lists those that
back the exposes above (line = start of the cluster in `cluster.ts`).

| ID | Name | Line | Backs |
|---|---|---|---|
| 0x0000 | genBasic | 7 | `model_id`, `manufacturer`, `power_source`, `date_code`, `software_build_id`; `/set reset` |
| 0x0001 | genPowerCfg | 38 | `battery`, `voltage` (mV), `battery_low` |
| 0x0002 | genDeviceTempCfg | 247 | `device_temperature` |
| 0x0003 | genIdentify | 264 | `identify` |
| 0x0004 | genGroups | 292 | group membership |
| 0x0005 | genScenes | 374 | `scene_*` set keys; `recall_<id>` actions; binding |
| 0x0006 | genOnOff | 624 | `switch`/`light` `state`, `power_on_behavior` (startUpOnOff), `on_time`, `off_wait_time`; `on`/`off`/`toggle` actions |
| 0x0007 | genOnOffSwitchCfg | 659 | `switchType`, `switchActions` attributes (wall-switch configuration) |
| 0x0008 | genLevelCtrl | 669 | `brightness`, `level_config`, `brightness_move`/`_step`; `brightness_*` actions |
| 0x000a | genTime | 899 | time sync to devices (`writeTimeDaily`) |
| 0x000c–0x0014 | genAnalog/Binary/Multistate Input, Output, Value | 1173–1370 | generic values; many vendor sensors and buttons (e.g. Xiaomi multistate) |
| 0x0019 | genOta | 1625 | `update` |
| 0x0020 | genPollCtrl | 2370 | check-in of sleepy end devices |
| 0x0021 | greenPower | 2409 | Green Power switches and their actions |
| 0x0101 | closuresDoorLock | 3018 | `lock`, `lock_state`, `pin_code`, lock `action`, `auto_relock_time`, `sound_volume`, `door_state` |
| 0x0102 | closuresWindowCovering | 3408 | `cover` `state`/`position`/`tilt`; `open`/`close`/`stop` actions |
| 0x0201 | hvacThermostat | 3555 | `climate` features, setpoint limits, `programming_operation_mode`, weekly schedule |
| 0x0202 | hvacFanCtrl | 3720 | `fan` `mode`, climate `fan_mode` |
| 0x0204 | hvacUserInterfaceCfg | 3765 | `keypad_lockout`, `temperature_display_mode` |
| 0x0300 | lightingColorCtrl | 3776 | `color_temp`, `color_temp_startup`, `color_xy`, `color_hs`, `color_mode`, `color_options`; color actions |
| 0x0301 | lightingBallastCfg | 4203 | `ballast_minimum_level`, `ballast_maximum_level` |
| 0x0400 | msIlluminanceMeasurement | 4237 | `illuminance` |
| 0x0402 | msTemperatureMeasurement | 4273 | `temperature` |
| 0x0403 | msPressureMeasurement | 4285 | `pressure` |
| 0x0404 | msFlowMeasurement | 4304 | `flow` |
| 0x0405 | msRelativeHumidity | 4316 | `humidity` |
| 0x0406 | msOccupancySensing | 4328 | `occupancy` |
| 0x0408 | msSoilMoisture | 4368 | `soil_moisture` |
| 0x040c | msCarbonMonoxide | 4416 | `co` (ppm) |
| 0x040d | msCO2 | 4429 | `co2` |
| 0x042a | pm25Measurement | 4788 | `pm25` |
| 0x042b | msFormaldehyde | 4801 | formaldehyde (`formaldehyd`/`hcho`) |
| 0x0500 | ssIasZone | 4813 | `occupancy`, `contact`, `smoke`, `water_leak`, `carbon_monoxide`, `gas`, `vibration`, `sos`, `rain`, `tamper`, `battery_low`, `alarm_1`/`alarm_2`, `trouble`, `ac_status`, `test` |
| 0x0501 | ssIasAce | 4878 | keypad `action` (arm modes, panic, emergency), `action_code`, `action_zone` |
| 0x0502 | ssIasWd | 5023 | `warning`, `squawk` (sirens) |
| 0x0702 | seMetering | 5662 | `energy`, `produced_energy`, tiers, `power` (demand), `gas`, `volume_flow_rate` |
| 0x0b04 | haElectricalMeasurement | 6674 | `power`, `voltage`, `current`, `power_factor`, `ac_frequency`, `power_apparent`, `power_reactive`, phases B/C |
| 0x0b05 | haDiagnostic | 6873 | radio diagnostics (e.g. last message LQI) |
| 0x1000 | touchlink | 6913 | touchlink scan, identify, reset |
| 0xef00 | manuSpecificTuya | 7197 | Tuya datapoints: most non-preset exposes of Tuya devices |

Other clusters in `cluster.ts` (water-quality and gas measurement 0x0407–0x0429, protocol
tunnels 0x0600–0x0617, telecom 0x0900–0x0905, appliance 0x0b00–0x0b03, Amazon WWAH 0xfc57)
back few or no presets. The CSA ZCL spec itself was not read; ZH's definition was used
instead.

## 8. Classification for Shelter (proposal)

**This section is a proposal, not a finding.** It sorts the inventory into (a) vendor-neutral
home concepts that a Wi-Fi plug, Tapo or Matter plugin could also provide, so candidates for
a shared interface package, and (b) Zigbee-specific facts that stay inside the Zigbee plugin.

| Item | Class | Candidate interface or home | Reason |
|---|---|---|---|
| `light` (2.1) | a | Light | On/off, brightness, color temp, color are universal (Hue, Tapo, Matter). Mireds vs Kelvin and 0..254 vs % need one canonical unit. `level_config`, startup values: optional config. |
| `switch` (2.2), 3.9 plug group | a | Switch / Plug | On/off relay, `power_on_behavior`, overload, auto-off exist on Wi-Fi plugs. |
| `fan` (2.3) | a | Fan | Mode or speed. |
| `cover` (2.4), 3.11 | a | Cover | Open/close/stop, position, tilt. `cover_mode` calibration: optional config. |
| `lock` (2.5), 3.12 | a | Lock | Lock state, door state, lock events, users/PINs (Matter has the same model). |
| `climate` (2.6), 3.13 | a | Thermostat / Climate | Setpoints, system mode, running state. Vendor TRV presets (comfort, eco, holiday): optional fields. |
| 3.14 window, schedule, valve features | a, partly | Thermostat options | Window detection and schedules are common TRV features; `force`, `valve_alarm`: optional. |
| 3.1 environment | a | Sensor readings | Temperature, humidity, pressure, illuminance are universal. |
| 3.2 air quality | a | Sensor readings | CO2, PM, VOC appear on Wi-Fi monitors. |
| 3.3 safety and alarm | a | Alarm sensors; Siren | Smoke, gas, CO, leak, tamper are universal binaries. `warning`/`squawk` → a Siren action. IAS `alarm_1`/`alarm_2`, `supervision_reports`, `restore_reports`: b. |
| 3.4 presence, motion, contact | a | Motion / Presence / Contact | Universal. Accelerometer axes and cube side: vendor extras. |
| 3.5 energy and metering | a | Energy meter | Power, energy, voltage, current exist on Tapo plugs. Phases B/C, reactive power: optional fields. |
| 3.6 power and health | a, partly | Battery; device diagnostics | `battery`, `battery_low` are universal. `device_temperature`, `power_outage_count`: diagnostics. |
| 3.7 and section 4 events | a | Button / Remote events | Press kind and button index are universal (Matter switch events). The raw `action` string is not; it needs a mapping to typed events. Level/color move commands: b or a "dimmer" event. |
| 3.8 light presets | a | Light | Shapes of the Light interface. |
| 3.10 device config | a, partly | Common device settings | Child lock, LED indicator, identify exist on Wi-Fi devices. `mode_switch`, `operation_mode`: vendor-specific values. |
| 3.15 water valves | a | Valve | Irrigation valves are a home concept. |
| `linkquality` | b | Zigbee plugin | Radio metric of the mesh. |
| `last_seen`, availability | a, partly | Entity availability | Every plugin has online/offline; the timeout rules are Zigbee's. |
| OTA (`update`, `ota_update/*`) | b | Zigbee plugin | Firmware update exists elsewhere, but this flow (index, schedule, downgrade) is Zigbee's. A neutral "firmware update available" fact could be a. |
| Groups, scenes (ZCL) | b | Zigbee plugin | Mesh broadcast and on-device scenes. Shelter-level groups and scenes are a separate, neutral concept. |
| Binding, reporting | b | Zigbee plugin | Device-to-device ZCL wiring. |
| Permit join, install codes, interview, configure, remove, rename | b | Zigbee plugin | Pairing and device lifecycle of the mesh. |
| Network map, coordinator check, health, backup | b | Zigbee plugin | Mesh and coordinator tools. |
| Touchlink | b | Zigbee plugin | ZLL radio commissioning. |
| Raw `read`/`write`/`command`, `bridge/request/action` | b | Zigbee plugin, developer use | ZCL-level access. |
| Device options (5.5): calibration, precision, timeouts | a, partly | Sensor options | Calibration offset and occupancy timeout are neutral; `debounce`, `throttle`, `filtered_*`, `qos`, `retain` are Z2M/MQTT plumbing (b). |

## Gaps

- The CSA ZCL specification was not read. Cluster ids and names come from ZH's
  `cluster.ts`, which follows it.
- `action` values are open-ended. The counts in 4.1 cover only literal `e.action([...])` lists
  in `src/devices`; values built by modern extends, `actionEnumLookup` and Tuya lookups are not
  counted.
- The 1939 non-preset names (section 3) were counted, not catalogued.
- Docs and source disagree in two places, and the source was taken: cover `state` (docs:
  binary; source: enum with `STOP`) and climate `system_mode` values (docs: six; source:
  nine).
- The Home Assistant discovery mapping (`homeassistant.ts`) was not studied.

## Sources

All read on 2026-11-30. The docs website and GitHub were reachable; docs text was read from the
repository source of the same pages.

1. Z2M docs, Exposes: https://www.zigbee2mqtt.io/guide/usage/exposes.html (source:
   https://github.com/Koenkk/zigbee2mqtt.io/blob/92ae15effd6c0c0c2ccdfd9ae5f888c411d3de43/docs/guide/usage/exposes.md)
2. Z2M docs, MQTT topics and messages:
   https://www.zigbee2mqtt.io/guide/usage/mqtt_topics_and_messages.html
3. Z2M docs, Groups: https://www.zigbee2mqtt.io/guide/usage/groups.html
4. Z2M docs, Binding: https://www.zigbee2mqtt.io/guide/usage/binding.html
5. Z2M docs, Scenes: https://www.zigbee2mqtt.io/guide/usage/scenes.html
6. Z2M docs, Touchlink: https://www.zigbee2mqtt.io/guide/usage/touchlink.html
7. Z2M docs, OTA updates: https://www.zigbee2mqtt.io/guide/usage/ota_updates.html
8. Z2M docs, Device availability:
   https://www.zigbee2mqtt.io/guide/configuration/device-availability.html
9. Z2M docs, Devices and groups options:
   https://www.zigbee2mqtt.io/guide/configuration/devices-groups.html
10. ZHC `src/lib/exposes.ts`:
    https://raw.githubusercontent.com/Koenkk/zigbee-herdsman-converters/0d298966f58bc0701657e3b369582c948f9ea6f3/src/lib/exposes.ts
11. ZHC `src/lib/modernExtend.ts`, `src/lib/constants.ts`, `src/lib/utils.ts`, `src/index.ts`,
    `src/converters/fromZigbee.ts`, `src/converters/toZigbee.ts`, `src/devices/*.ts`:
    https://github.com/Koenkk/zigbee-herdsman-converters/tree/0d298966f58bc0701657e3b369582c948f9ea6f3/src
12. Z2M `lib/extension/bridge.ts`, `bind.ts`, `configure.ts`, `groups.ts`, `networkMap.ts`,
    `otaUpdate.ts`, `externalJS.ts`, `receive.ts`; `lib/types/api.ts`; `lib/controller.ts`;
    `lib/model/device.ts`:
    https://github.com/Koenkk/zigbee2mqtt/tree/3c841fdfd66c92239921ef84fde8f039c64e1662/lib
13. ZH `src/zspec/zcl/definition/cluster.ts`, `consts.ts`; `src/controller/model/device.ts`;
    `src/controller/tstype.ts`:
    https://github.com/Koenkk/zigbee-herdsman/tree/d80cda5017ee63062e9bab9c6798058bdfec24b1/src
