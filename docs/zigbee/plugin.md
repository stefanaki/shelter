# Zigbee plugin: spec

`inventory.md` lists everything Zigbee devices expose and every request Zigbee2MQTT takes;
this spec says what Shelter builds from it. "Inventory 3.5" points to a section there.
`plan.md` is the build order. Section numbers such as §5.6 are those of
`docs/architecture.md`.

## Goal

One plugin, `zigbee`, that supports any Zigbee device a home adds, not one device. Every
device works the day it joins: what maps to a known type gets a typed entity, and the rest
is still readable and settable. Shelter also does the network's work: pairing, device
admin, groups, bindings, firmware and the network map, for the owner, the agent and
automations.

No devices are in the home yet. The plugin is built and tested against recorded device
descriptions, and seen in the browser through a simulator, before it meets hardware.

## Decisions

| # | Decision |
|---|---|
| Z1 | **Zigbee2MQTT is the radio stack.** Shelter talks to it over MQTT. Z2M owns the coordinator, the device database and the per-device workarounds. Shelter does not use zigpy. |
| Z2 | **Z2M and Mosquitto are external programs that Shelter runs.** The owner installs them once. The connection writes their config and runs each as a transient systemd user unit (§5.6 of `architecture.md`), as the media plugin runs go2rtc. |
| Z3 | **Every type is the plugin's own** (`zigbee.light`, `zigbee.sensor`, …). Tapo is unchanged. |
| Z4 | **Shelter's units, not Zigbee's.** Colour temperature is in kelvin (Z2M sends mireds) and brightness is a `Percent` (Z2M sends 0–254), as Tapo's light. |
| Z5 | **Device descriptions drive the entities.** The plugin reads Z2M's `exposes` for each device and builds its entities from them. It holds no list of device models. |
| Z6 | **Every device has a `zigbee.device` entity.** It holds the device's facts, its settings and every value that no typed entity takes, with a generic `set_value`. |
| Z7 | **Numeric readings are stored.** Sensor and energy values go into a store collection. A `history` query returns `SeriesData`. |
| Z8 | **Full network admin.** Pairing, rename, remove, interview, groups, bindings, OTA, the network map and backup. |
| Z9 | **Full UI.** A card and a detail view for each type, and plugin pages for pairing, devices, groups and bindings, and the network map. |
| Z10 | **A dev-only simulator.** A fake Z2M plays the test fixtures over MQTT, so the cards and pages can be seen with no coordinator. It never runs on the home. |
| Z11 | **A connection's processes get a directory that persists.** The SDK adds `processes.data_directory` beside `processes.directory`. See "The SDK change". |
| Z12 | **Zigbee's defaults, no Shelter extras.** Where Z2M exposes a feature as a value (lock PIN codes and users, vendor settings), Shelter reaches it through `set_value` and adds no operation of its own. |

## Processes and settings

- **Install (once, by the owner).** Mosquitto from the distribution
  (`sudo dnf install mosquitto`; Raspberry Pi OS: `sudo apt install mosquitto`). Z2M from its
  release, as its docs say, which needs Node.js. The system's own Mosquitto service stays
  off: Shelter runs its own instance.
- **Units.** `shelter-<connection>-mqtt` runs `mosquitto -c <run>/mosquitto.conf`.
  `shelter-<connection>-z2m` runs Z2M with `ZIGBEE2MQTT_DATA=<data>/z2m`: its program, or
  `node <folder>/index.js` when the setting names the folder Z2M is installed in. `<run>`
  is `processes.directory` and `<data>` is `processes.data_directory`.
- **Mosquitto** listens on localhost only, at `mqtt_port`, and keeps its retained messages
  in `<data>/mosquitto/`. The connection writes its config and a password file at each
  start. The file holds only a hash, in Mosquitto's own `$7$` format (PBKDF2-SHA512, as
  `mosquitto_passwd` writes it). The password is generated at the first start and kept in
  the settings as a `Secret` (`Managed`). A digest of the config and the password is in
  the unit's environment, so a change restarts Mosquitto.
- **Z2M's config.** Shelter never writes Z2M's `configuration.yaml`. Z2M writes it on its
  first start and, on each start, reads every `ZIGBEE2MQTT_CONFIG_<PATH>` variable over it
  and writes those values into it. So the settings Shelter owns are in the unit's
  environment: the broker, its user and password, the base topic, the serial port and
  adapter, `last_seen` as ISO 8601, availability on, retained device states, logs to the
  journal only, and the frontend and Home Assistant off. A device's last seen is Z2M's
  `last_seen` when its state carries one; else the connection's clock when a state that
  is not retained arrives (it was heard then), and a network scan's `lastSeen` for each
  node fills in one that is older or unknown: so the Devices page has it whatever Z2M's
  config says, and a retained state from before says nothing of it. `Z2M_ONBOARD_NO_SERVER` keeps a
  first start from waiting in Z2M's own setup page. The channel is given only while
  `configuration.yaml` does not exist: on a later start a changed channel would make Z2M
  form a new network. The password reaches Z2M by environment, never argv; Z2M then keeps
  it in its own `configuration.yaml`, in the data directory.
- **Z2M's data** (its database, the network key, the coordinator backup) is in
  `<data>/z2m`, so it survives a reboot and is in Shelter's backup. Z2M writes
  `database.db` and `coordinator_backup.json` whole (a temporary file, then a rename), so
  a backup taken while it runs reads a consistent copy of each. `state.json` (a cache) and
  `configuration.yaml` are written in place; the network key is also in
  `coordinator_backup.json`. So the connection keeps no scheduled copy of Z2M's `backup`
  zip. Read in Z2M 2.14.3 and zigbee-herdsman.
- **Missing programs.** Start fails with `error` and an install hint when `mosquitto`, Z2M,
  or `node` for a Z2M folder is not found, as the media plugin does for go2rtc and ffmpeg.
- **Settings.**

  | Field | What |
  |---|---|
  | `adapter_port` | The coordinator: a serial path (`/dev/serial/by-id/…`, suggested from the machine) or `tcp://host:port` for a network coordinator |
  | `adapter` | The driver: `ember`, `zstack`, `deconz`, `zigate`, `zboss`, `zoh`, or `auto` |
  | `channel` | Zigbee channel, 11–26. Fixed after the first start; a change means re-pairing every device |
  | `zigbee2mqtt` | Z2M's program or folder, default the one on `PATH`. In dev it names the simulator |
  | `mosquitto` | Mosquitto's path, default the one on `PATH` |
  | `history_days` | How long readings are kept |
  | `mqtt_port` | The port of the connection's own broker, default 1884 (advanced) |
  | `mqtt_password` | The broker's password, generated at the first start |

  Z2M generates the network key, PAN id and extended PAN id on its first start. Shelter
  keeps them in Z2M's data, not in its own settings.
- **Health.** `ok` while Z2M's `bridge/state` is `online`. `degraded`, with the reason,
  while the connection has no session with its broker, while Z2M is not online (with the
  last error Z2M logged on `bridge/logging`, such as a missing coordinator), while a unit
  restarts, and while `restart` restarts Z2M. `error` when the start fails. Z2M exits with
  code 1 for any failure, a missing coordinator among them, so no exit code is fatal:
  systemd keeps restarting it, and the coordinator works again once it is plugged in.

## Mapping a device to entities

Z2M publishes the retained `bridge/devices`: each device with its IEEE address, its
friendly name, its `exposes`, its facts and its interview state (inventory 5.1). The mapping
is a pure function from one device's description to a list of entity specs, so it tests on
its own.

- A **specific** expose (`light`, `switch`, `cover`, `lock`, `climate`, `fan`) becomes one
  entity of that type, one per endpoint: a two-gang switch gives two `zigbee.switch`.
- The **water-valve** presets (inventory 3.15) become a `zigbee.valve`, and `warning`
  (inventory 3.3) a `zigbee.siren`. Neither is a Z2M specific type.
- **Read-only** generic exposes that are measurements or detections (inventory 3.1–3.5)
  become one `zigbee.sensor` for the device. Energy values on a switch stay on the switch:
  those of its endpoint, or those without one when the switch is the device's only
  specific expose. A meter shared by two switches is the sensor's.
- A light takes its `state`, `brightness`, `color_temp` and colour, and the `effect` and
  `power_on_behavior` beside it. Its other features (`color_temp_startup`,
  `level_config`, …) are settings of the device.
- The `action` expose becomes a `zigbee.remote` that emits `Pressed` (inventory 4).
- Everything else goes into the `zigbee.device` entity: exposes marked `config` (settings)
  and `diagnostic`, and any vendor value outside the presets (inventory 3 counts 1,939 of
  them).
- Local ids: `<ieee>` for the device, `<ieee>-<kind>` or `<ieee>-<kind>-<endpoint>` for the
  rest (a local id takes no dots). The IEEE address never changes, so a rename keeps the
  entity and its history. A group is `group-<id>`.
- Names: the device's friendly name, with the endpoint's name or number when it has more
  than one of a kind: "Kitchen switch left", "Kitchen switch right". The owner renames them
  in Shelter.
- A device without a definition (Z2M has not interviewed it) or that Z2M does not
  support has only its `zigbee.device` entity.
- State fields come from the expose's properties. A field is `None` when the device lacks
  it (V5). Ranges and choices are state fields, so `Within` and `OneOf` bound the
  arguments (§4.2).

## Entity types

All are `guests=True` to read. An owner allows guests to change one, as for Tapo. `unlock`
is the exception: only an owner calls it, and confirms it.

| Type | State (summary; detail in nested models) | Operations | Events |
|---|---|---|---|
| `zigbee.light` | on, brightness, colour temperature, colour (xy or hue/saturation), effect; ranges, effects, power-on behaviour (inventory 2.1, 3.8); the endpoint it is made from, by Z2M's name | `set` (with `transition`), `toggle` | – |
| `zigbee.switch` | on; power, energy, voltage, current if metered (inventory 2.2, 3.5, 3.9); the endpoint it is made from, by Z2M's name | `set`, `toggle`, `history` (query) | – |
| `zigbee.cover` | state (open, closed, stopped), position, tilt (inventory 2.4, 3.11) | `open`, `close`, `stop`, `set` (position, tilt) | – |
| `zigbee.lock` | locked, lock state, door state (inventory 2.5, 3.12); its last 10 actions since the connection started (`recent`); PIN codes and users through `set_value` (Z12) | `lock`, `unlock` (`confirm`) | `LockChanged` (action, source, user) |
| `zigbee.climate` | room temperature, setpoints, system mode, running state, preset, fan mode, valve position, window open; setpoint ranges and the modes it takes (inventory 2.6, 3.13, 3.14) | `set`, `history` (query) | – |
| `zigbee.fan` | on, mode or speed (inventory 2.3) | `set` | – |
| `zigbee.valve` | open, position, dry; whether it has a position and says when it is dry (`features`) (inventory 3.15) | `set` | – |
| `zigbee.sensor` | every measurement and detection the device has, each `None` when absent; `fields`, those it has | `history` (query) | `Detected`, `Cleared` (kind: motion, contact, leak, smoke, gas, CO, vibration, tamper, …) |
| `zigbee.remote` | battery; the actions it sends; its last press and when it came | – | `Pressed` (action, endpoint) |
| `zigbee.siren` | until when it sounds; its modes, levels, strobe, strobe levels, the strobe's duty cycle range and the seconds an alarm may last | `alarm` (mode, level, strobe, strobe level, strobe duty cycle, seconds), `stop` | – |
| `zigbee.group` | its Zigbee group ID; `light` when every member is a light, else `switch`, and none while it has no members; any member on, the mean brightness of the lights on, their common colour and colour temperature, the colour temperature range they all take; its members' entity ids | `set` (on, and for lights brightness, colour, colour temperature, `transition`), `toggle` | – |
| `zigbee.device` | battery, link quality, last seen; `info` (model, vendor, firmware, power source, type, interview state, update state); `config` (its settings); `values` (the rest); `endpoints` (each one's number, name, clusters and bindings) | `set_value`, `set_options`, `rename`, `remove` (`confirm`), `interview`, `configure`, `identify`, `check_firmware`, `update_firmware` (`confirm`), `abort_firmware` | – |

- `set_value(property, value)` takes the property from `OneOf("writable")`, the device's
  settable properties. The value is checked against the expose's range or choices before
  it is sent. One property may have two exposes, as a colour bulb's `color` has (xy, and
  hue and saturation); a value passes when one of them takes it. `set_value` and
  `set_options` take any JSON value, which the automation editor has no form for, so they
  are no automation steps (`ui=False`). The agent calls `set_value`; the device's detail
  calls both. An automation sets a device through its typed entities.
- The device's state lists its `options` (Z2M's `definition.options`, as exposes), which
  `set_options` checks each value against, each with the value Z2M keeps for it
  (`bridge/info`'s `config.devices`, by IEEE address), none while Z2M uses its default.
  `null` in `set_options` puts an option's default back: Z2M removes it. Z2M answers a
  change with `restart_required` while any change waits for its restart, and `bridge/info`
  says so until it restarts: the state's `restart_required`. `action` and `action_*` stay
  out of `values`: they are events, and Z2M does not keep them either.
- A device that Z2M reports unavailable is `offline`, with its last state: the entity's
  status carries availability, not a state field. A device described while it is
  unavailable (a rename re-adds its entity) has no state until it is back.
- `set_options` changes Z2M's per-device options (inventory 5.5): calibration, precision,
  occupancy timeout.
- `rename` refuses a name as `create_group` does (`validateFriendlyName`, or a name Z2M finds
  a device or a group by, the device's own among them) before it sends it; the device's
  detail checks the same cases (`tests/group_names.json`).
- `update_firmware` on a sleepy (battery) device schedules the update for its next check-in
  instead of starting it (inventory 6.2, `ota_update/schedule`). An update takes 10–100
  minutes, and Z2M answers its request only when it ends. So the operation waits a few
  seconds for a refusal (no image, an update already running), and returns when none
  comes. The device's `info.update` follows its progress: state, versions, percent and
  seconds left. `abort_firmware` aborts a running update, or unschedules a scheduled one.
- A group's members are endpoints of devices (`bridge/groups`). Each one is the device's
  only light or switch, or the one whose endpoint has that name in `bridge/devices`. A light
  or a switch made from a named endpoint says its name (`endpoint`, such as `left`), so a page
  finds the endpoint's number among its device's `endpoints`; a device's only one says none. An
  offline member stays a member, but its last state does not count. A change to a group is
  one request to the group's topic, which the devices take together.
- The device's `endpoints` come from `bridge/devices`: each endpoint's number, its name
  (where the device's definition names it, such as `left`), the clusters it serves (input)
  and sends commands of (output), and its bindings. A binding is a cluster and a target: a
  device's endpoint, marked when it is the coordinator's (a binding for the device's
  reports), or a group by its ID. A target of another shape is left out, not the device.
- `Pressed.action` is Z2M's string (`single`, `double`, `hold`, `brightness_move_up`,
  `on_l1`, …). The values are open-ended (inventory 4.1), so the event does not narrow
  them. An automation's event trigger matches on it (§7.3). `Pressed.endpoint` is the
  action expose's endpoint, or the endpoint name the action ends with (`single_left`), as
  Z2M names it.
- A climate's setpoint is checked against the device's range before it is sent. The
  setpoints are in steps such as 0.5 °C and `Range` is integer, so the climate checks a
  setpoint itself instead of through `Within`. A device has `occupied_heating_setpoint`
  or `current_heating_setpoint`; the climate's `heating_setpoint` is the one it has.
- A siren does not report whether it sounds: Z2M's `warning` is write-only, and the IAS WD
  cluster has no attribute that says it sounds. Its state says until when it was told to:
  `alarm` sets that time, `stop` clears it, and a timer clears it when the time comes. The
  connection's TaskGroup owns the timer, so a stop of the connection ends it, and a start
  finds the siren quiet. A new alarm replaces the timer that waits; a stop and the siren's
  removal cancel it. The state lists what the device's `warning`
  takes, so a form offers only that: its modes, levels and strobe levels, the strobe duty
  cycle's range (in tenths of a flash's cycle) and `seconds_range`, from the `duration`
  feature's bounds, else 1 to 65535. The device's `max_duration` setting (IAS WD's
  MaxDuration) ends any alarm by then, so it caps `seconds_range` and the state carries it;
  a `max_duration` under the range's start (0) caps nothing, as no seconds would be left.
  `alarm` has no `confirm`: an automation sounds it.
- A lock takes `door_state` beside it, and a climate the read-only `window_open`.
  `LockChanged` comes from the lock's action messages, as `Pressed` from a remote's. The
  lock's `recent` keeps each one with its time, newest first, as a remote's `last` does: a
  retained action is none, and the list does not outlive a restart.
- A valve's `open` is its reported `valve_state` when it has one, else its `state`.
- A remote's `last` is its last press since the connection started, as `Pressed` gives it,
  with the time it came. A retained action is no press, so it leaves `last` alone. The hub
  forgets a connection's entities that its start does not add, and Z2M describes the
  devices only after the start, so the press does not outlive a restart.
- A sensor's state keeps Z2M's values: `contact` is true while closed. Its events follow
  each expose's own on value instead: `Detected` with kind `contact` when a door opens.
  A detection emits only when it changes; the first state after a start is no change.
- Z2M retains each device's last message, its `action` among it, and the broker sends it
  again to each new session. The connection marks such a message: it shows the state, but
  emits no `Pressed` and stores no reading, since its time is unknown.

## Connection operations

| Operation | What | Z2M request |
|---|---|---|
| `permit_join` | Setup action: open the network for new devices for 254 s | `permit_join` |
| `open_network` | Open it for a given time, optionally through one router (a `zigbee.device` entity id) | `permit_join` with `device` |
| `close_network` | Close it | `permit_join` with `time: 0` |
| `add_install_code` | Add a Zigbee 3.0 install code, for a device that needs one to join. A code that is not in a format zigbee-herdsman reads (a QR code's `Z:<address>$I:<key>`, `<address>\|<key>`, Aqara's, Hue's, or the 91 or 95 characters printed on a device), or whose key is not 6, 8, 12 or 16 bytes in hex with its CRC or without it, is `InvalidArguments` before it is sent | `install_code/add` |
| `pairing` | Query: whether the network is open, until when, and through which router (the one `open_network` named; none when it was opened elsewhere, unless that was while a window of `open_network` through a router was open, as `bridge/info` does not name the router), from `bridge/info`; and the devices that joined since the connection started, newest first (the last 50), each with its steps (joined, interview started, succeeded or failed, left), whether Z2M supports it, its `zigbee.device` entity while it has one, and why its interview failed: the first error Z2M logged about it on `bridge/logging` while its interview ran. An interview of a device that did not join in this run counts as a join only while the network is open | – |
| `status` | Query: whether Z2M is online, why not, whether a change waits for its restart (`bridge/info`'s `restart_required`), whether `restart` runs, and the coordinator's IEEE address once `bridge/devices` names it (a name may not take it) | – |
| `restart` | Restart Z2M alone, to apply a change that waits for it; Mosquitto and the connection stay. A person confirms it (`confirm`), and it is no automation step: every device is out of reach meanwhile. Z2M answers, goes offline, comes back online and then publishes `bridge/info`: the action ends with that `bridge/info`, so `status` says what still waits, and fails when Z2M does not come back within 90 s, or at once while Z2M is not online or a restart runs | `restart` |
| `create_group`, `rename_group`, `delete_group` | Zigbee groups. `create_group` takes an optional group ID (1 to 0xFFF7; by default Z2M gives the lowest free one) and gives the group's entity id and ID; an ID another group has is `InvalidArguments` before it is sent. A name (1 to 100 characters) that Z2M's `validateFriendlyName` refuses (one that starts or ends with `/`, holds a control character, ends with `/` and a number, or holds `+` or `#`), or that Z2M finds a device or a group by (a device's name or IEEE address, a group's name or ID, the coordinator's name in any case or its IEEE address, which Z2M finds first), is `InvalidArguments` before it is sent; the UI checks the same cases (`tests/group_names.json`), and a device's `rename` checks them too | `group/add`, `group/rename`, `group/remove` |
| `add_to_group`, `remove_from_group` | Group members: a `zigbee.light` or `zigbee.switch`, which names its device and endpoint | `group/members/add`, `group/members/remove` |
| `bind`, `unbind` | Link a source endpoint (a remote) to a target (a bulb or a group), so it works without the hub. `source` and `to` are entity ids; an entity made from one endpoint names it, and else `source_endpoint` and `to_endpoint` name one by number (a device's entity and the endpoint the page chose; one the device does not have, one other than its entity's, or one of a group is `InvalidArguments`). Optional `clusters`, of those Z2M tries when it is given none. `unbind` also takes a cluster `bind` does not try, by Z2M's name or number (a device's battery reports, `genPowerCfg`), and names a target the hub no longer lists as an entity by `to_address` (its IEEE address, with `to_endpoint`) or `to_group_id`, as the source's bindings show it, in place of `to`: one of the three, else `InvalidArguments`. Z2M judges such a target, and refuses one it does not know (its `bridge/devices` lists no binding to such a target, so a row like it is one the hub has no entity for). Gives the clusters bound and those that failed; Z2M then publishes `bridge/devices` with the source's bindings | `device/bind`, `device/unbind` |
| `network_map` | Query: the mesh as a graph of nodes (each with its `zigbee.device` entity) and links, with the link quality, depth and relationship of each, and when it was scanned. Takes up to 2 minutes | `networkmap` (`raw`) |
| `last_network_map` | Query: the last map `network_map` read since the connection started, or none; a failed scan keeps it | – |
| `backup` | A route, `/c/<connection>/backup`, serves Z2M's data folder as a zip to an owner | `backup` |

`bridge/event` (joined, announced, left, interview started, successful or failed) drives the
pairing page and adds or removes entities.

## History

- The collection `readings`, grouped by entity and field, holds the numeric summary fields
  of `zigbee.sensor`, `zigbee.switch` (power, energy) and `zigbee.climate`
  (`local_temperature`).
  The state's `measured` lists them.
- At most one point per field every 5 minutes, so a chatty sensor does not fill the store.
  The limit holds over a restart: the first point of a field after a start reads the newest
  stored one. A daily job, also run at each start, deletes records older than
  `history_days`.
- `history(field, since, until)`, on each entity type that stores readings, returns
  `SeriesData` of the points with `since <= time < until`. It is an agent tool, so the
  agent can answer "how warm was the bedroom last night?".

## UI

- A card for each entity type and a detail view for each. The light, switch and cover
  cards follow Tapo's sizes. The sensor card draws the fields the device has. The
  device's detail draws its `config` and `values` as a form built from the exposes.
- A control shows only what the entity's state says the device has (`features`, ranges,
  choices, `measured`). It changes the card at once through an optimistic patch, shows a
  spinner while its call is on its way, and goes back when the call fails. An offline
  entity keeps its last state, and its controls wait.
- **Light** (and a group of lights): the switch, brightness, then white within its kelvin
  range (its track warm to cool) and colour (the SDK's named light colours and a custom
  one) from three rows, effects from four. An effect is something a Zigbee light does once, so it is a
  button, not a mode. What it does when power comes back is a setting: the detail has it.
- **Switch:** its power as the headline when it has a meter, the other readings on a wide
  card. The detail charts each `measured` field over 1 hour to 30 days, and lists the
  other switches of a multi-gang device with their own switches. A switch that is on
  tones its card warm (`powerTone`), fuller as its meter reads more; without a meter, full.
- **Group:** drawn as a light or a switch by its `kind`; colour when one of its lights
  takes colour. Its members are in the detail, and on a tall card of switches. It tones its
  card as a light does, or as an unmetered switch while a group of switches is on.
- **Cover:** how far it is open as the headline, with open, stop and close; the position
  slider on a wide card and the tilt from three rows. Its largest card is three rows: a
  taller one would only add space.
- **Sensor:** its headline is what it detects now, an alarm (leak, water, smoke, gas, CO,
  SOS, alarm) before a warning (tamper, self-test) before an activity (motion, a door open,
  vibration); else what it is for, its first main field. An alarm turns the card red and a
  warning amber (its `tone`); an activity takes the scheme's `on` colour (`on-untoned`), also
  beside an alarm that tones the card red. The other fields follow, as
  many as the card holds, each with its icon, its unit and its precision; a field the device
  has not reported keeps its place with "—". The detail lists every field, as tiles (a
  detection whose word repeats its name says "Detected": Leak, Detected), charts the
  `measured` ones as the switch does, and lists the device's facts.
- **Remote:** its last press as the headline, in words (`on_press_release` is "On release"),
  and how long ago it came; its battery from three cells wide. The detail lists the actions
  it sends, by name only (Z2M's word is an identifier, not a word a person reads), the
  last marked.
- **Lock:** locked (green), unlocked (its glyph in the `on` colour, the word in the
  foreground, as the light scheme's `on` is too pale for text) or jammed
  (`not_fully_locked`, amber) as the headline, and under it the door when the lock sees it
  and the last action (on a card two cells wide, only when the lock does not see the door).
  One button, named from four cells wide: lock, or while it is locked unlock, which an
  owner confirms in a `ConfirmDialog` that shows the lock unlocked at once and puts it back
  when the call fails; a guest has no unlock. A jam or a door in error tones the card amber, a door
  forced open red. From three rows the door and the last actions have rows of their own,
  each with how and who (keypad, card, by hand; the user's number) and when. The detail
  has both buttons, the recent actions, a note that PIN codes and users are set on the
  device when it takes them (Z12), and the device's facts. For an owner the note has a
  `DetailLink` that opens the device's detail at `pin_code` over the lock's, with a way
  back; a guest's note says that an owner sets them.
- **Siren:** sounding (in the `destructive` colour, its glyph ringed by a pulse that holds
  still where motion is reduced) or quiet as the headline, and under it how long it sounds
  yet, counting down, or the alarm its button sounds. While it sounds the button is Stop,
  named at every width, which quiets it at once. Else it is Sound, which sounds the default
  alarm (the first mode, a medium level and strobe brightness, the strobe at half its cycle,
  for a minute, each where the siren takes it) once a `ConfirmDialog` agrees, and shows it
  sounding at once. The detail has the alarm's form: type, volume, strobe, strobe
  brightness, flash length and duration (presets and seconds, within `seconds_range`; its
  line names the device's Max duration setting where that caps it), each only where the
  siren takes it; Sound asks as the card's does. The detail offers Stop while quiet too:
  the time is not kept over a restart, nor known for an alarm sounded elsewhere. A sounding
  siren tones the card as an alarm; the tone goes when the state's time is cleared. Its
  largest card is two rows.
- **Climate:** the room's temperature as the headline, and under it what the climate does:
  heating in the theme's `heat` colour, cooling in `cool`, idle or off quiet. A stepper sets
  the temperature it keeps, within its range and on its step: the value shows at once, and
  taps 0.8 s apart or closer send one call (the last), also when the view closes first; the
  arrow keys step it, Home and End go to its bounds. Its name shows above its value where no
  slider names it, so a narrow card says what it sets; a setpoint's slider fills in the
  `heat` or the `cool` colour. The card leads with the cooling setpoint while the mode
  cools, else the heating one. From three cells wide the stepper sits beside the state; from
  three rows the mode (when the device has more than one), the valve position, an open
  window and a child lock (the device's `child_lock` or `keypad_lockout` value, Z12) have
  rows, with the device's facts at the foot; from four rows a slider and the preset. The
  detail has the leading setpoint's stepper and a slider for each setpoint, the mode, preset
  and fan mode, the status (the valve, the window, the child lock), the room's temperature
  over 1 hour to 30 days, and the device's facts. While it heats its card is toned in the
  `heat` colour, while it cools in `cool`; idle, off or not known, untoned.
- **Fan:** how hard it blows as the headline while it runs (its mode, or its speed: a step
  of a few, "Speed 2 of 4", else a percent of its top speed), off or "not reported yet"
  otherwise, with its switch beside it. Its glyph turns while it runs and holds still where
  motion is reduced. Its modes are a row of choices, without `off` and `on`, which the
  switch does (one left is a choice too); a speed is a slider in its steps. A mode or a
  speed above none runs it at once: the call sends `on` with it. From four cells wide, or
  three rows, the modes or the speed have a row; from three rows the device's facts sit at
  the foot. Its largest card is three rows: a taller one would only add space. The detail
  has the switch, the modes or the speed, and the device's facts.
- **Valve:** open (its glyph in the `on` colour, the word in the foreground, as the lock's
  unlocked) or closed as the headline, with one button that closes it while it is open, else
  opens it, named from four cells wide. Under it a leak (red) before no water reaching it
  (`dry`, amber) before how far it is open. A leak and the flow come from the device's
  `zigbee.sensor`, where it has them (`water_leak`, `water`, `flow`, `volume_flow_rate`).
  The position slider shows when the valve has a position, from four cells wide or three
  rows; from three rows the leak, no water and the flow are marks, and the slider alone says
  the position, with the device's facts at the foot; its largest card is three rows. Closing
  never asks: it is what a leak calls for, and an automation closes a valve as one. Opening,
  also to a position, asks in a `ConfirmDialog` only while the device reports a leak; else
  an automation's irrigation and a person open it at once. The detail has both buttons, the
  position, the water (the supply, the leak and the flow, as tiles) and the device's facts.
  A dry supply tones the card as a faint warning; a leak tones the sensor's card, not the
  valve's, as the tone reads only the valve's own state.
- **Device:** its model as the headline, and under it who makes it, or what wants a look
  first (unavailable, a failed interview, unknown to Zigbee2MQTT, a firmware update and its
  percent); its battery, link and last seen at the foot, a low battery and a weak link in
  the warning colour. The glyph of its first typed entity leads from three cells wide. From
  three rows the description, an update's progress bar with the time it has left, and marks
  for an update that waits and for the device's own state. The detail has the device's
  health, what it is known by (its name, renamed in place and shown at once, its IEEE
  address, which copies where the page has a clipboard, its role in the network, its power
  source, how it reports itself), its firmware (the build it runs; check, update after a
  `ConfirmDialog`, its progress, stop or cancel), for a device that binds what it binds to
  and the way to its bindings, the maintenance actions (identify where it
  takes `identify`, interview, configure), each saying that it runs and how it ended, and
  its removal at the foot, apart, which asks in a `ConfirmDialog` that holds `force` (on by
  default while the device is unavailable) and `block`. Every operation of the device is an
  owner's: a guest sees the facts only. The actions wait while the device is unavailable;
  the removal does not. A device with no state yet (described while unavailable) says so on
  its card, and its detail keeps its name, its rename and its removal.
- **The device's settings form**, in its detail after what it is known by: its `config` and
  `values` drawn from their exposes, in sections that fold under their headings: its
  settings (`config`), the other values it takes, what it only reports, and its diagnostics,
  folded at first with their count, as the shell's forms fold a group. A numeric value is a
  slider beside its input where its range is bounded and at most 100 steps long, else its
  input between a stepper's buttons (taps 0.8 s apart or closer save once; the arrow keys
  step it; while it saves, the input is read-only and the arrows, the buttons and the
  slider wait), typed with a point or a comma and shown without grouping, as it is typed,
  with its unit in the input, its range and step under it, and its presets as choices; a
  slider has no thumb while its number has no value (one not reported, an option at Z2M's
  default, an empty part), until a value is typed or stepped, or set on the bare track,
  which is the slider then ("Not set"): a click sets the value at its point, and an arrow,
  Page or Home key the range's start (End its end), as Z2M says no default; the thumb then
  takes the focus.
  A binary one is a switch that sends the device's own on and off values, with the word it
  is set to beside it where the values are the device's own words (`vertical`); an enum a
  row of chips that wraps, however many it has (a value the device reports that is not among
  them shows as a chip that cannot be picked); text an input. `identify` is not a field: it is the
  maintenance action. Each field is checked as `check_value` checks it, its error in place
  of the line under it (its control names that line only while it shows one), and saves
  on its own through `set_value`: a switch or a choice at once, a slider when it is let go,
  an input on Enter or on leaving it; Escape puts an edit back. A control keeps the focus
  while it saves. The value shows at once; the label's row says that it saves, then that
  it saved, or that it did not, with the hub's reason under it and the value put back. A
  guest sees each value as a row; an unavailable device keeps its fields, which wait, under
  a line that says why. A read-only value is a row with its unit, "—" until the device
  reports it. Opened at a value by its property (`at`, the lock's note
  opens it at `pin_code`), the form shows that field as a `Place`: scrolled to the top of
  the view, focused and named by its label, lit for a moment, once. Only a field the
  person can change is a place, and fields never sit in the folded diagnostics; opened at
  a read-only value, or for a guest, the detail opens at its top. Each field is a group
  named by its label.
- **Zigbee2MQTT's options** of the device are a section of their own after its other
  values, under a line that says what they are. Each is a field as a value is, saved
  through `set_options`, and may take Z2M's default: a number's or a text's empty input,
  a composite with every part empty, a list with no item, and Default, which leads an
  option's choices; a binary option is a choice of Default, on and off. Z2M does not say
  an option's default, so a number at it has a bare slider. Z2M's `restart_required` is
  one flag for all of it, set by any change that waits for a restart (a device's
  `disabled`, `throttle` or `debounce`, none of them an option of the form), so no option
  says it waits: while Z2M waits, the section opens with a note to an owner that
  leads to the restart card on the Pairing page (`useOpenPage`, at `restart`), which takes
  the focus. A guest sees each option as a
  row, one not set as Default, under the section's line without how to set it. An option
  is never a place.
- **A composite or a list in the form** (a lock's `pin_code`, a light strip's `gradient`):
  a group under its own heading, its line (what it is for; a list's length bounds; for a
  composite, that an empty field clears that part) and its fields inside a rule at its
  left, edited as a whole. A composite's parts are the field parts of a plain value; an
  empty part sends `null`, which clears it, so its switch is a choice of Not set, on and off,
  and its choices lead with Not set. A list's items are rows in order, each with its
  place, its field (a number its input alone; a composite its parts under its place) and
  buttons that move it up or down and remove it; Add under them adds a row and focuses it.
  Add stops at the most items and Remove at the fewest; a list with none says so, and one
  the device reports with too many or too few says so too. Each part and item is checked as
  `check_value` checks it, its error in place of its line, and a new item starts valid
  where a value goes without saying (empty text, the first choice, off), else empty. Save
  and Cancel show once the value is changed, Save only while it is valid; Enter in a field
  saves, Escape cancels, and the heading keeps the focus once Save or Cancel goes, or the
  field Enter saved from turns off. The fields take no change while the save runs. The value
  shows at once, the heading's row says how the save went, and a failed one puts the old
  value back with the hub's reason at the group's foot. A guest sees a composite as its
  parts ("User: 2 · User type: Master") and a list as its items, or their count when they
  are composites.
- A lock's PIN (`pin_code` inside `pin_code`) is masked as it is typed, with a button that
  shows it, and as a value. Zigbee2MQTT sends it to the lock as a number, so a leading 0
  would be lost: the form takes digits that do not start with 0, which is stricter than
  `check_value`, which takes any number. A hex colour in text (a gradient's) shows its
  swatch beside it.
- A save shows its value at once over the hub's state, for its value alone: its call's
  optimistic patch is of its item of `config` or `values`, so of two saves of one list, a
  failed one goes back and the other stays. The value shows until the hub's state has it,
  the save fails, or 3 s after it succeeds where the state never says so (the host's
  overlay, `docs/ui.md` §7). The patch finds its item by its place in the list: a device's
  exposes keep their order while it is not interviewed again.
- **The device's facts** on the cards of its typed entities, from its `zigbee.device`: a
  battery below 20% and a link quality below 40 (of 255) mark the card; a card of three rows
  or more has the battery, the link and the last seen at its foot; each detail lists them.
  An unavailable entity says when its device was last seen. A group has no device of its
  own, and shows none.
- **A device's identity** is its description ("Temperature, humidity and pressure sensor"),
  its model and its maker; the model id it reports (`lumi.weather`) and its manufacturer's
  code name never show, being identifiers rather than words a person reads, and a device without a model is "Unknown
  model". Its detail shows its IEEE address, the one identifier it shows (with Copy).
- Plugin pages:
  - **Pairing** (owners): the join window as a ring. Closed, Open the network (the page's
    primary action) opens it for 254 s through every router or one, chosen from the
    network's routers as chips (an unavailable one is shown, not chosen). Open, the ring's arc is
    the share left of 254 s, with the time left inside and the closing time and router
    beside it, Extend (254 s again, through the same router) and Close; its last 30 s are
    amber. A halo breathes behind it, and holds still where motion is reduced. A screen
    reader hears the time left at whole minutes, then under a minute, 30 and 10 seconds.
    The window and the joins are the connection's (`pairing`), so a reload shows them; the
    page reads `pairing` again after its own action, as the connection's devices change,
    and every 3 s while the network is open or an interview runs. While `status` says
    Z2M is not online, a note says why and the network does not open. Each join, newest
    first, is a card: the device's glyph, name, model and IEEE address, a badge (joined,
    interviewing, paired, not supported, failed, left), and its steps as a timeline with
    their times: joined, interview started, succeeded or failed (with Z2M's reason), whether
    Z2M supports it, left. A paired device is renamed in place and opens its detail
    (`DetailLink`); a failed one has Retry interview (`zigbee.device.interview`). A screen
    reader hears where the newest join stands. With no join yet, the page says it waits
    for one; beside the list, how to pair: the steps, and pairing mode as a bulb, a sensor
    and a plug do it. A window through a router that is unavailable or gone extends through
    every router, and the window says so. Above the guide, an install code: when a device
    needs one (its label or box, often as a QR code), a monospace field (its placeholder
    an example, "e.g. Z:…", in the muted sans, so it never reads as a typed code) checked as
    `add_install_code` checks it (the UI and the backend read the same cases,
    `tests/install_codes.json`) once the person leaves it, then as they type, with the
    address the code names when it reads; a key typed in groups is sent without its spaces
    and dashes when only that reads. Enter or Add sends it; it waits while Z2M is not
    online; added, it says to open the network and takes the person to Open the network;
    refused, it keeps the code and says the hub's reason once (the call is `quiet`).
  - **The restart card**, on each page an owner opens, while `status` says a change waits
    for Z2M to restart: what waits (Z2M does not say which change, so the card names the
    kinds that wait: a device's throttle, debounce or disabled), what a restart does (every
    device out of reach for about half a minute; the network stays), and Restart, which a
    `ConfirmDialog` confirms and passes `confirmed`; the dialog closes at once, the card
    follows the call (`onCall`) and its heading takes the focus. While it runs: Restarting,
    with the time it has run of 90 s, and no action; a restart started elsewhere shows
    without a time. A status read before the restart ended says nothing of it: a restart
    that went through shows as running until a status read after it, which says Z2M is
    back (the person dismisses it, and the focus moves on to what follows), a change still
    waits, or Z2M is not online (it did not restart). A failed one says the hub's reason
    once (the call is `quiet`, so the host shows no toast too) with Retry, which waits
    while Z2M is not online and says how to start it (the connection off and on); a status
    read after it that finds Z2M online with nothing waiting says it is back. The page
    reads `status` every 10 s, every 3 s while a restart runs.
  - **Devices** (owners): every device of the network, the plugin's first page. A summary
    counts the devices, the unavailable ones, and those with a low battery, a weak link, a
    firmware update (available, scheduled or running) or a failed interview; each count is
    a quick filter (pressed, it shows those devices alone; pressed again, all). A search
    finds a device by every word typed in its name, model, maker or IEEE address; filters,
    chips in a Filters sheet on every width beside the sort, keep a type (router, end device, Green Power), a power source (battery, or mains and DC),
    the available or the unavailable, and one thing that wants a look. From 1366 px (a
    common laptop's width), where its seven columns fit beside the open sidebar and the
    device's name keeps 200 px in Greek too, the list is a table: the device (its glyph,
    name, model and maker), its type and power source, its battery and link quality,
    the battery with the device card's glyph and the link as signal bars (its quality, "76
    of 255, fair", in their tooltip), a low battery and a weak link in the warning colour,
    its last seen (how long ago, and the moment on a second line while its row is hovered
    or focused), its firmware (its build, else its OTA image as the detail shows it, "Image
    0x00000003", and a badge only while an update is there to have: available, scheduled,
    or its percent and time left) and its availability (a dot and a word). Its header stays at
    the top while the page scrolls; each column sorts from its header (ascending, then
    descending; `aria-sort` and a polite line say which), a device with no value for the
    column last either way, alike ones by name. Below it, a card for each device with the
    device card's marks (a failed interview, not supported, an update and its bar) and its
    foot line. A row or a card opens the device's
    detail; the keyboard reaches it at the device's name. The sort and the filters are the
    page route's (`by-battery`, `desc`, `power-battery`), so a reload and Back keep them,
    and the search is the visit's. With no device, the page leads to Pairing; with none
    that matches, it says so and clears the search and the filters. Until Zigbee2MQTT's
    status comes, an empty page shows its skeleton; a status that does not come says so
    with Retry, and Zigbee2MQTT offline is a note over the list, which shows what each
    device last reported.
  - **Groups and bindings** (owners): two tabs, Groups and Bindings, the page route's first
    segment (`bindings`); each leads a line with what the tab counts and its action. The
    restart card, a note while Z2M is not online and a status that does not come lead both.
  - **Groups**: the network's Zigbee groups by name, each a card: its glyph in the
    `on` colour while the group is on, its name (renamed in place), its live state in the
    group card's words ("On · 71% · 2700 K", Off, or no members yet) with its switch, and its
    member count and kind (lights or switches); its ID shows nowhere but New group's field,
    where it is asked for. The cards sit in a grid: two from `md`, three from `2xl`. Under it the members, each by its
    device's glyph and name and the endpoint's name and number where Z2M names one ("left ·
    endpoint 1"), else the device's model and maker, with whether it is on or unavailable,
    and a button that removes it. At the card's foot: Add lights or switches, a button that
    opens the group's detail, and Delete, which a `ConfirmDialog` confirms after saying what
    goes (the group, its members' membership; its lights and switches stay; what uses the
    group stops working). New group asks for a name and, optionally, a group ID, with
    the next free one as the field's placeholder; each is checked as `create_group` checks
    it, once the person leaves the field and then as they type. A refusal keeps the dialog
    open with the hub's reason (the call is `quiet`); a created group takes the focus once
    the hub lists it. The picker lists the network's lights and switches by device (its
    glyph, name, model and maker), a device of several endpoints with a row for each, and
    searches every word typed in a device's name, model, maker or IEEE address, or an
    endpoint's name. Those in the group say so; Add adds one at once and the picker stays
    open; an unavailable device shows but does not join; a switch offered to a group of lights
    says the group then only switches. A member added or removed shows at once, marked while
    its call runs, until the group's state has it (or 3 s after the call when the state
    never says so); a failed call puts it back and the card says which change did not go
    through (the host says why). The rename and the switch roll back as the device's do.
    While Z2M is not online, a note says why and every change waits; until its status
    comes, an empty page shows its skeleton, and a status that does not come says so with
    Retry. With no group, the page says what a group is for and leads to New group; the
    picker with no light or switch leads to Pairing.
  - **Bindings**: the devices that bind (a binding, or an endpoint that sends a cluster
    `bind` takes), each a card with its glyph, name, model and maker, and what it binds to
    ("2 bindings · To Hall bulb, Downstairs", or that it only reports to the hub), searched
    by every word typed in its name, model, maker or IEEE address. A card opens the device's
    bindings, at the route's `bindings/<IEEE address>`, which the device's detail opens too
    (an owner's Bindings section, where the device binds). There, the sub-view's header
    (crumbs, Back, the device's name, model, maker and address, and Open device, its
    detail), a note while it sleeps on a battery (wake it with a press just before a change)
    or is unavailable (an unbind waits), and each endpoint that binds: its name and number,
    what it sends, and a row for each target, the clusters by name ("On/Off", "Level
    control") and then the target: a device's endpoint (the device's glyph, name and the
    endpoint), a group (by name, as a group) or the coordinator, which takes the device's reports
    and is not unbound here. A target the network no longer lists shows by its address or
    ID, and unbinds by them. Unbind asks in a
    `ConfirmDialog` what stops (the clusters, the target, that it then goes through the hub,
    and for a sleepy device to wake it), then unbinds the row's clusters; the row shows at
    once on its way out, until the device's state no longer has them (or 3 s after the
    call), and the focus moves to the next row's Unbind, else the one before it, else the
    endpoint's heading. A refusal puts the row back and says the hub's reason under the
    endpoint (the call is `quiet`); a partial one says which clusters stay. A device that
    sends nothing a binding carries, and an address the network does not list, say so. With
    no device that binds, the tab leads to Pairing; until Z2M's status comes, an empty tab
    shows its skeleton.
  - **The bind form**: Bind, in the device's bindings' header (a device that sends a cluster
    `bind` takes), opens a guided form in steps, each saying where it is ("Step 1 of 2 ·
    Choose the device or group it controls"), with Back and Escape a step back. First the
    endpoint that sends, where the device sends from more than one: each with its name and
    number, what it sends and its bindings. Then the target: the groups and the devices'
    endpoints that share a cluster with it, but its own device, searched by every word typed
    in a device's name, model, maker, address or endpoint's name, or a group's name or ID;
    each row has its glyph, name, model and maker (or that it is unavailable, which a target
    may be: the binding is the source's) or that a group is one, with its member count (never
    its ID, an identifier rather than a word a person reads), a device of several
    endpoints a row for each, what the two share, and what of that the source binds to it
    already ("Bound already: On/Off", or that everything it shares is). Two share a cluster as
    Z2M binds it: one serves it and the other sends it; a group shares every cluster the
    source has, as Z2M tries any with a group. Then the clusters they share, checked by name,
    those bound already marked, and for a group those no member takes (once the hub lists all
    its members): at first, of those neither bound nor marked, the ones that command a light
    or a cover (On/Off, Level control, Colour control, Window covering) where the source sends
    them, else every one of those. Under them, what happens in words ("Bedside remote will
    control Living room lamp directly: On/Off and Level control. It keeps working while the
    hub is down."), and for a sleepy source to wake it. Bind waits for Z2M (the call is
    `quiet`): the new row shows at once marked Binding… (on a row the endpoint has, only the
    clusters it adds, which its Unbind leaves out), until the device's state has its clusters
    (or 3 s after the call); the form closes once Z2M took it. Meanwhile Back, Escape and
    Cancel wait, and the form says so; Bind, Back and Cancel keep a focus they have
    (`aria-disabled`). A refusal ("Nothing to bind") keeps the form as it is with the hub's
    reason, and the row goes; a bind taken in part says under the endpoint which clusters the
    device refused. Bind waits while Z2M or the device does not answer, and the open form says
    why (Z2M's problem, where its status gives one); Bind in the form and in the header then
    wait with `aria-disabled`, described by the reason, so they keep a focus they have, also
    the one the form gives back as it closes. The form starts afresh as it opens, so a closing
    form keeps its step.
  - **Network map** (owners): the mesh drawn with the SDK's `GraphView`, the system map's
    graph view, from the coordinator outward: a link from fewer hops to more is a lane,
    and one between nodes as far away crosses the lanes. The coordinator is a ringed card,
    a router a card, an end device a pill, each with the glyph of what it is and a dot
    (answered, did not answer the scan, unavailable), and under its name its role
    and its best link towards the coordinator. A node the hub knows no device of is "Unknown
    device", its address in its facts. One line joins two neighbours, at the weaker side's
    quality: 100 and up good (`success`, thick), 40 to 99 fair (`warning`), under 40 weak
    (`destructive`, thin and dashed), with a legend in the view's frame, under the graph,
    so it never covers a node. The view fits the graph close to its edges, up to 125%, with no
    attribution. Beside the map (below it in the List view), the devices the scan did not
    reach, by name with when each was last seen, each opening its detail: a sleeping end
    device often misses a scan. Hovered or focused, a node's links
    stand out and, from `md`, its facts show: model, IEEE address, each neighbour with its
    quality as a number and a bar, when it was heard. A click, Enter or Space opens its device's
    detail. The page opens on `last_network_map` and scans only on request, since a scan
    slows the network: while it runs, the time it has run of the 2 minutes and Stop
    waiting, which drops its answer (Zigbee2MQTT finishes it, and the connection keeps
    it). A failed scan says why and keeps the map. A List view (the route's `list`) reads
    the map to a screen reader: each role's nodes with their hops, neighbours and link,
    each row opening its device. A phone starts at the coordinator, at a size it can read.

## Testing and the simulator

- A double at the MQTT edge plays Z2M in tests: it publishes `bridge/devices`,
  `bridge/event` and device states, and answers `bridge/request/*`. It binds as Z2M does:
  the clusters asked, or those Z2M tries, that the source's endpoint has and, towards a
  device, that one side serves and the other sends; with none, nothing to bind. A new
  group's name or ID in use is refused, as Z2M refuses it.
- The fixtures are real device descriptions from Z2M's device library: a colour bulb, a
  dimmer, a metered plug, a two-gang switch, a blind, a lock, a radiator valve, a water
  valve, a motion/lux sensor, a door sensor, a leak sensor, a remote and a siren.
  `tests/fixtures/generate.cjs` makes each one as Z2M does, from zigbee-herdsman-converters:
  its endpoints with the names Z2M gives them, their clusters, and the bindings its
  configuration leaves (to the coordinator; the motion sensor's to the dimmer). The
  plugin's README says how to run it. `tests/fixtures/generate_info.cjs` records Z2M's
  `bridge/info` for them (`tests/bridge_info.json`), with some of their options set, and
  its answer to `device/options` (`tests/device_options.json`), from Z2M's own bridge.
- The mapping has its own tests over every fixture.
- Process supervision uses the hub's fake user manager.
- **The simulator** is the same double as a program: it reads the broker and its login
  from the environment the connection gives Z2M, connects to the broker and plays the
  fixtures. A dev connection sets `zigbee2mqtt` to it, so the plugin runs unchanged. It
  keeps the door sensor out of the network until the network opens, and then plays its
  join and interview, opens and closes the window in `bridge/info` as Z2M does, and goes
  offline and online again on a restart. A change of a device's `disabled`, `throttle` or
  `debounce` through `device/options` makes it wait for a restart (`restart_required`), as
  Z2M does; it starts waiting, as after such a change in Z2M's own frontend, so a dev
  connection shows the restart card until it restarts. It lives with the plugin's tests and
  is not installed.

## Not built

- **On-device scenes.** A Shelter scene is an automation without a trigger (D14). Zigbee
  scenes stored in the devices are left out.
- **Touchlink.** A short-range reset of bulbs, on some adapters only. Rarely needed.
- **Z2M's web frontend.** Shelter's pages replace it. Z2M runs with it off.
- **Raw ZCL access, reporting setup, external converters and extensions.** Developer tools;
  Z2M's own requests stay open to anyone who needs them.
- **Firmware downgrade.** Upgrade, schedule and abort only.
- **Lock management in Shelter.** PIN codes and users go through `set_value` (Z12).
- **Matter and Thread.** A later plugin.

## The SDK change

`processes.directory` is `processes/<connection>/` under the hub's runtime directory,
`XDG_RUNTIME_DIR`: a tmpfs that a reboot empties. That is right for what it holds now (a
config the plugin writes at each start). Z2M's data is state: losing the network key means
re-pairing every device.

The XDG split is the usual practice: the runtime directory for files a start makes again,
the data directory for state. So `processes.directory` stays as it is, and the SDK adds a
second member:

- `processes.data_directory` is `processes/<connection>/` under the hub's data directory.
  The plugin creates it, as it does `directory`.
- `shelter backup` adds it to the archive, under `processes/<connection>/`. The process
  may write a file while the backup reads it. Z2M writes its database and its coordinator
  backup whole, so no scheduled copy is needed ("Processes and settings").
- Removing a connection deletes it, as it deletes the connection's store. Disabling a
  connection keeps it.
- A test hub has its own data directory, so it never touches the real one's.

This changes §4.1 and §5.6 of `architecture.md`, and `backup.py`'s restore steps.
