# Zigbee: build plan

The build order for `plugin.md` ("the spec" below). One slice per session (`/slice`), as
`docs/plan.md` says: a slice ends with `make check` green, a review with no must-fix
findings, and its commits. Slices run in order. The Rules of `CLAUDE.md` hold for each one.

Sizes as in `docs/plan.md`: **S** under 300 changed lines, **M** 300 to 800, **L** near the
limit of one session and likely to split.

## Status

| # | Slice | Size | Status |
|---|---|---|---|
| 1 | The SDK: a data directory for a connection's processes | S | done (95284ad) |
| 2a | The connection: processes, settings and MQTT | M | done (ea16186) |
| 2b | The device entity and pairing | M | done (ea16186) |
| 2c | The simulator | S | done (04eb8b2) |
| 3a | The mapping; light and switch | M | done (ac01a54) |
| 3b | Groups | M | done (2699e6a) |
| 4 | Sensor, remote, their events, and history | M | done (ebea6a9) |
| 5a | Cover, lock and valve | M | done (62b4b1c) |
| 5b | Climate, fan and siren | M | done (62b4b1c) |
| 6 | Network admin: bindings, firmware, the map, backup | M | done (00be195) |
| 7a | The UI: light, switch, group and cover | M | done (53853cd) |
| 7b1 | The UI: sensor and remote | M | done (70a9450) |
| 7b2a | The UI: lock | M | done (3c6e239) |
| 7b2b | The UI: siren | M | done (4dadded) |
| 7c1 | The UI: climate; a siren's alarm ends | M | done (fb29b5c) |
| 7c2 | The UI: fan and valve | M | done (0ea3117) |
| 7d1 | The UI: the device's card and detail | M | done (86e8bac) |
| 7d2a | The UI: the device's settings form: plain values | M | done (8730d76) |
| 7d2b1 | The UI: the device's settings form: composites and lists | M | done (f129572) |
| 7d2b2a | The UI: the lock's note opens the device's form at its codes | M | done (d40a0a2) |
| 7d2b2b1 | The UI: the host's patch of a list's item; a place's loose ends | M | done (ceb74dd) |
| 7d2b2b2 | The UI: the form's parts tidied | M | done (ac53027) |
| 7d2c1 | The UI: the device's options | M | done (ee0ef9f) |
| 7d2c2 | The UI: a number's steps while it saves; a siren's longest alarm | S | done (c25693b) |
| 7d3a | The UI: the device's facts on the 7a cards; shared parts | M | done (f9619d1) |
| 7d3b | The SDK: a typed `ConfirmDialog` | M | done (85817fe) |
| 7d3c | The UI: a number's controls while it saves; a slider with no value | S | done (c8dd672) |
| 8a | The UI: the graph view in the SDK; the Network map page | M | done (7b0d6de) |
| 8b1 | The pairing state and a restart of Zigbee2MQTT; 8a's loose ends | M | done (815be8e) |
| 8b2 | The UI: the Pairing page | M | done (b3576c8) |
| 8b3 | The UI: install codes and a restart of Zigbee2MQTT | M | done (a65de4d) |
| 8c | The UI: the Devices page | M | done (c19e849) |
| 8d1 | The device's endpoints and bindings; endpoint names; the Devices table in Greek | M | done (23df458) |
| 8d2 | The UI: the Groups and bindings page: groups | M | done (b0fc6e8) |
| 8d3a | The UI: the Groups and bindings page: a device's bindings, and unbind | M | done (1cb1fa4) |
| 8d3b | The UI: the Groups and bindings page: the bind form | M | done (f6147f8) |
| 9 | On the home | S | blocked: no coordinator |

## Slices

### 1. The SDK: a data directory for a connection's processes
- **Build:** `processes.data_directory`, as the spec's "The SDK change" says:
  `processes/<connection>/` under the hub's data directory, beside the existing
  `processes.directory` under the runtime directory. The plugin creates it. `shelter
  backup` adds every connection's data directory to the archive under
  `processes/<connection>/`, and `backup.py`'s restore steps say to extract it. Removing a
  connection deletes its data directory; disabling one keeps it.
- **Architecture:** §4.1 (the `processes` member), §5.6, §5.7 (storage). The change goes into
  `docs/architecture.md` in the same commit.
- **Done when:** the hub's tests show that a connection's data directory is under the data
  directory, that it outlives a stop and a disable, that removing the connection deletes
  it, and that a backup archive holds its files and restores them.

### 2a. The connection: processes, settings and MQTT
- **Build:** the plugin `zigbee`, with the files of §4.8.
  - **Settings** of the spec: `adapter_port` (suggested from `/dev/serial/by-id`),
    `adapter`, `channel`, `zigbee2mqtt`, `mosquitto` and `history_days`, and the broker's
    generated password as a `Secret`. `tests/form_values.json`.
  - **Processes:** the `mqtt` and `z2m` units, their configs (Mosquitto's in
    `processes.directory`, Z2M's data in `processes.data_directory`), the install hint when
    a program is missing, and health from `bridge/state`.
  - **MQTT:** an asyncio MQTT client (aiomqtt) as the plugin's dependency, behind a
    `Protocol` seam that the double replaces. A leaf module sends `bridge/request/*` and
    matches each response by its `transaction`, bounded by a timeout.
  - **The MQTT double:** it plays Z2M's bridge in tests: `bridge/state`, and an answer to
    each `bridge/request/*`, `ok` or an error.
  - **Check:** whether Z2M writes its database and coordinator backup atomically. If it
    does not, the connection asks Z2M for its `backup` zip on a schedule and keeps the
    newest in its data directory. The result goes into the spec.
- **Spec:** Processes and settings, Testing and the simulator.
- **Architecture:** §4.1, §4.7, §4.8, §5.6.
- **Done when:** `tests/test_zigbee.py` starts the connection in a real hub with a fake user
  manager and the MQTT double; both units run with their configs and the broker's password
  only in their environment; a request gets its response by `transaction`, a failed
  response becomes `OperationFailed` and no response a timeout; health follows
  `bridge/state`, a restarting unit and a missing program.

### 2b. The device entity and pairing
- **Build:**
  - **Devices:** `bridge/devices` adds, updates and removes a `zigbee.device` entity for
    each device: battery, link quality, last seen, availability, `info`, `config` and
    `values`, from the exposes and the device's state topic. Operations: `set_value`,
    `set_options`, `rename`, `remove` (`confirm`), `interview`, `configure` and `identify`.
  - **Pairing:** `permit_join` (setup), `open_network`, `close_network` and
    `add_install_code`. `bridge/event` adds and removes devices as they join and leave.
  - **Fixtures:** those of the spec's "Testing and the simulator", taken from Z2M's device
    library. The MQTT double publishes them as `bridge/devices` and their states.
- **Spec:** Mapping (the device entity), Entity types (`zigbee.device`), Connection
  operations (pairing), Testing and the simulator.
- **Architecture:** §4.2, §4.3, §4.7.
- **Done when:** each fixture device becomes a `zigbee.device` with its facts; `set_value`
  sends the right `/set` and refuses a property the device cannot set or a value out of its
  range; each admin and pairing operation sends its request and maps a failed response to
  `OperationFailed`; joining and leaving add and remove entities.

### 2c. The simulator
- **Build:** the MQTT double as a dev program: it reads the broker and its login from the
  environment the connection gives Z2M, connects to the broker the connection runs, and
  plays the fixtures. A dev connection names it as `zigbee2mqtt`, so the plugin runs
  unchanged. It lives with the plugin's tests and is not installed.
- **Spec:** Testing and the simulator (Z10).
- **Done when:** a test starts the simulator from the environment the connection gives
  Z2M, with the MQTT seam in place of the broker, and the connection shows the fixture
  devices; the plugin's README says how to start a dev connection with it.

### 3a. The mapping; light and switch
- **Build:** the mapping of the spec as a leaf module: one device description to a list of
  entity specs, each with its kind, local id, name, endpoint and the properties it takes.
  It maps every kind the spec names, those of slices 4 and 5 too. `zigbee.light` (`set`
  with `transition`, `toggle`; kelvin and `Percent`, Z4) and `zigbee.switch` (`set`,
  `toggle`, the metering fields). `capture()` for both.
- **Spec:** Mapping a device to entities, Entity types.
- **From slice 2:** `zigbee.device` keeps every value in `values` until now. This slice
  narrows it to the values no typed entity takes. The typed entities go into `entities/`,
  a package with one module per type (§4.8); the connection makes them from the mapping.
  It makes only the kinds built so far; a spec of a later kind leaves its values on the
  device until its slice builds the type. A device's state message, its availability, a
  rename and a removal reach every entity made from it.
- **Done when:** `tests/test_mapping.py` maps every fixture to the entities the spec names,
  with a two-gang switch giving two named switches; light and switch tests convert units
  both ways and refuse values outside the device's ranges; the device keeps only the
  values no light or switch takes.

### 3b. Groups
- **Build:** `zigbee.group`, one per group of the retained `bridge/groups`, with the type
  of its members: light or switch. Its state is the union of its members' state; its `set`
  and `toggle` send one request to the group's topic. The connection operations
  `create_group`, `rename_group`, `delete_group`, `add_to_group` and `remove_from_group`
  (per endpoint). `capture()` for the group. The MQTT double publishes `bridge/groups` and
  answers the group requests.
- **Spec:** Entity types (`zigbee.group`), Connection operations (groups).
- **Done when:** each group of `bridge/groups` becomes a `zigbee.group`; a group's state
  follows its members, and its `set` sends one request to the group; each group operation
  sends its request and maps a failed response to `OperationFailed`.

### 4. Sensor, remote, their events, and history
- **Build:** `zigbee.sensor` with every measurement and detection of inventory 3.1–3.5,
  each `None` when absent, and the events `Detected` and `Cleared`. `zigbee.remote` and
  `Pressed` (action, endpoint), from `action` messages that Z2M does not cache. The
  collection `readings` (at most one point per field every 5 minutes), the daily job that
  deletes records older than `history_days`, and the query `history` (agent, guests) that
  returns `SeriesData`.
- **From slice 3a:** the mapping already gives the sensor and remote specs; the
  connection's `_make_entities` makes them, so their values leave the device's entity.
- **Spec:** Entity types (sensor, remote), History.
- **Architecture:** §4.2 (events), §4.6, §7.3 (event triggers).
- **Done when:** a motion sensor emits `Detected` and `Cleared`, a remote emits `Pressed`
  once per message, and an automation's event trigger can match both: the catalog lists
  each event with the fields a trigger matches (a plugin's tests may not run the
  automation plugin, whose tests cover the matching); `history` returns the
  stored points of a field over a range; the job deletes old records; a chatty sensor
  stores at most one point per field every 5 minutes.

### 5a. Cover, lock and valve
- **From slice 3a:** the mapping already gives the specs of these kinds; the connection's
  `_make_entities` makes them, so their values leave the device's entity.
- **From slice 4:** the lock emits `LockChanged` from its `received`, which skips a
  retained message, as the remote's does.
- **Build:** `zigbee.cover` (`open`, `close`, `stop`, `set` with position and tilt),
  `zigbee.lock` (`lock`, `unlock` with `confirm`) with `LockChanged` from the lock's action
  messages, and `zigbee.valve` (`set`). A lock's PIN codes and users go through
  `set_value` (Z12). `capture()` where a state can be set back.
- **Spec:** Entity types.
- **Done when:** each type's tests run its operations against a fixture device (the blind,
  the lock, the water valve) and check the request sent; the cover's state is open, closed
  or stopped; `unlock` asks for confirmation; a lock's action message emits `LockChanged`
  once, and a retained one does not.

### 5b. Climate, fan and siren
- **From slice 3a:** as 5a, for these kinds.
- **From slice 4:** the climate stores its temperature as the sensor and the switch store
  theirs: it is a `Measured` entity (`entities/measured.py`) and lists the field in
  `measured`.
- **Build:** `zigbee.climate` (`set`), `zigbee.fan` (`set`) and `zigbee.siren` (`alarm`
  with mode, level, strobe and seconds; `stop`). `capture()` where a state can be set back.
- **Spec:** Entity types, History.
- **Done when:** each type's tests run its operations against a fixture device (the
  radiator valve, the siren; a fan description made from inventory 2.3, since no fixture
  has one) and check the request sent; the climate refuses a setpoint outside its range;
  `history` returns the climate's stored temperature.

### 6. Network admin: bindings, firmware, the map, backup
- **Build:** `bind` and `unbind`. `check_firmware`, `update_firmware` (`confirm`; a
  schedule on a sleepy device) and `abort_firmware` on `zigbee.device`, with the update's
  progress in `info`. The `network_map` query, bounded at 2 minutes, as a graph of nodes
  and links with link quality. The `backup` route, which serves Z2M's zip.
- **Spec:** Entity types (`zigbee.device`), Connection operations.
- **Architecture:** §4.3, §4.5 (routes).
- **Done when:** each operation sends its request and maps its response; a firmware update
  on a battery device is scheduled, not started; the network map parses a recorded raw
  response; the backup route answers an owner with a zip and refuses a guest.

### 7a. The UI: light, switch, group and cover
- **Build:** the plugin's `ui/` package (`package.json`, the Vite config, i18n in English
  and Greek, `index.tsx`) and the cards and details of the types that follow Tapo's sizes:
  - `zigbee.light`: the switch, then brightness, white within the light's kelvin range,
    colour (a picker, only with `features.color`) and effects as the card grows; all of
    them and the power-on behaviour in the detail; a tone from its colour or white.
  - `zigbee.switch`: the switch, and power, energy, voltage and current when metered; the
    detail charts the `history` of each `measured` field over a chosen range.
  - `zigbee.group`: a group of lights draws as a light (no effects), a group of switches
    as a switch; the detail lists its members.
  - `zigbee.cover`: open, stop and close, the state (open, closed, stopped), and position
    and tilt sliders when the cover has them.
  - `make typegen` writes `types.gen.ts`; the cards e2e gets the plugin's connection and
    its fixtures.
- **Spec:** UI, Entity types.
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** each card's component tests cover a device with every field and one with
  the fewest, its sizes, its calls and their rollback; the cards e2e shows each type at
  each size and each detail; typegen writes the plugin's types.

### 7b1. The UI: sensor and remote
- **Build:** cards and details of `zigbee.sensor` (the fields the device has, each with
  its unit and icon; a detection that is on, a leak or smoke, stands out; the detail charts
  each `measured` field over a chosen range) and `zigbee.remote` (its last action, from
  `Pressed`, and the actions it sends; battery). Both show the device's battery, link
  quality and last seen from its `zigbee.device` entity, a low battery and a weak link on
  the card too.
- **From slice 7a:** `RangeSlider` needs a state field for its range, so the zigbee UI names
  one no state has (`PERCENT`) for a percent. The SDK's `range` becomes optional, and the
  workaround goes.
- **Spec:** UI, Entity types, History.
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** as 7a, for these types: component tests with every field and with the
  fewest, the cards e2e at each size and each detail.

### 7b2a. The UI: lock
- **Build:** the card and detail of `zigbee.lock`: locked, unlocked or jammed
  (`not_fully_locked`) as the headline, the door state when the lock sees the door, lock
  at once and unlock through `ConfirmDialog` (an owner only), and the last `LockChanged`
  (action, source, user, when). The lock's state keeps its recent actions since the
  connection started, as the remote keeps its last press; the detail lists them, the
  device's facts as 7b1 does, and where PIN codes and users are set (Z12).
- **Also:** an activity (motion, a door open) on a sensor card that a signal tones (a leak
  beside motion) takes the scheme's `on` colour, not the signal's, as U19 says.
- **Spec:** UI, Entity types.
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** as 7a, for this type; and a test shows an activity's colour on a card toned
  by an alarm.

### 7b2b. The UI: siren
- **Build:** the card and detail of `zigbee.siren` (until when it sounds, with an active
  mark that respects reduced motion; an alarm form of mode, level, strobe and duration in
  seconds as the device exposes them; sound and stop). `alarm` takes the strobe's duty
  cycle and level where the warning expose has them (the siren fixture has
  `strobe_duty_cycle`), and the state says which it takes. Shows the device's facts as
  7b1 does.
- **Spec:** UI, Entity types.
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** as 7a, for this type; the alarm's tests cover the strobe's duty cycle.

### 7c1. The UI: climate; a siren's alarm ends
- **Build:** the card and detail of `zigbee.climate`: the room temperature as the
  headline, a setpoint stepper bounded by its range and step (rapid taps send one call), a
  setpoint slider on a large card and in the detail, system mode, preset and fan mode as
  the device takes them, the running state (heating or idle) in a heat colour of the
  theme, the valve position, an open window, and a child lock where the device has one
  (its `zigbee.device` values, Z12). The detail charts `local_temperature`. The device's
  facts as 7b1 does (`usePresence`, `DeviceMarks`, `DeviceLine`, `DeviceFacts`).
- **Also (from slice 7b2b):** a siren's state does not change when its alarm ends, so its
  card takes no tone while it sounds. The siren's `alarm_until` goes back to none when the
  alarm's seconds run out, by a timer that the connection's TaskGroup owns; a sounding
  siren then tones its card as an alarm.
- **Spec:** UI, Entity types, History.
- **UI contract:** `docs/ui.md` §4, §6, §7, §8.3, §12.
- **Done when:** as 7a, for this type; the siren's tests show its state quiet once its
  seconds run out and a sounding siren's alarm tone.

### 7c2. The UI: fan and valve
- **Build:** cards and details of `zigbee.fan` (on, its modes or its speed) and
  `zigbee.valve` (open, position, dry). Each shows the device's facts as 7b1 does
  (`usePresence`, `DeviceMarks`, `DeviceLine`, `DeviceFacts`).
- **Spec:** UI, Entity types.
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** as 7a, for these types.

### 7d1. The UI: the device's card and detail
- **Build:** the card of `zigbee.device`: its model and vendor with a glyph of its kind,
  battery, link quality, last seen, availability, and its firmware (an update available,
  scheduled or running, with its progress). Low battery and a weak link show on the card.
  Its detail: a header (its model and vendor), the facts, what it is known by (the name,
  renamed in place; IEEE address, role, power source), the actions (identify, interview,
  configure), the firmware (the build it runs; check, update with `confirm`, its progress,
  abort), and remove (`confirm`) in a danger zone at the foot. Each action shows that it
  runs, and its outcome. A guest sees the facts only: every operation of the device is an
  owner's.
- **Spec:** UI, Entity types (`zigbee.device`).
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** the card's tests cover a device with every field and one with the fewest,
  its sizes, and a firmware update in each state; the detail's tests each action, its
  pending and failed states, the rename and the remove's confirmation; the cards e2e
  shows the device at each size and its detail.

### 7d2a. The UI: the device's settings form: plain values
- **Build:** in the device's detail, `config` and `values` as a form built from the
  exposes, in sections: the device's settings (`config`), its other controls, and its
  readings and diagnostics, which are long and fold. A numeric expose is a slider with an
  input where its range is small and bounded, else an input with a stepper, with its unit,
  range, step and presets; a binary one a switch that sends the device's own on and off
  values; an enum a row of choices for a few values, a select for more; text an input.
  Read-only exposes show as values. Each field is checked as `check_value` checks it,
  inline, and saved on its own through `set_value` (a switch or a choice at once, an input
  on Enter or leaving it, Escape puts the value back), with its pending, saved and failed
  states and the value put back when a save fails. A guest sees the values only; an
  unavailable device keeps them and says why it takes no change.
- **Spec:** UI, Entity types (`zigbee.device`).
- **UI contract:** `docs/ui.md` §6, §7, §8.5, §12.
- **Done when:** the form's tests cover each plain expose type, a read-only value, a value
  out of range, a save and a failed save, a guest and an unavailable device; the cards e2e
  shows the device's detail with its form.

### 7d2b1. The UI: the device's settings form: composites and lists
- **Build:** a composite expose (a lock's `pin_code`) as a group of its features with its
  own save, where an empty part sends `null` (it clears that part, as `check_value`
  allows); a list expose as items to add, remove and edit within its length bounds, each
  checked against its `item_type`. Both with the pending, saved and failed states of 7d2a.
  The lock's PIN is masked, with a button that shows it.
- **From slice 7d2a:** the form leaves composite and list exposes out (`PLAIN` in
  `settings.ts`): a device's `pin_code` has no field yet. Each gets its control here.
  A save's optimistic patch replaces the whole `config` or `values` list (`patched` in
  `settings.ts`), so while two fields of one list save, a failed one shows its new value
  until the other settles. A composite's save, which waits for its own Save, makes it
  likelier: here a save patches only its own value, keyed by its property, until the hub's
  state has it or the save fails.
- **Spec:** UI, Entity types (`zigbee.device`, `zigbee.lock`).
- **UI contract:** `docs/ui.md` §6, §7, §8.5, §12.
- **Done when:** the form's tests cover a composite and a list (an item out of range, too
  many items, a save and a failed save) and two saves of one list where one fails; the
  cards e2e shows the lock's device with its PIN code, and a device with a list.

### 7d2b2a. The UI: the lock's note opens the device's form at its codes
- **From slice 7b2a:** the lock's detail says that PIN codes and users are set in the
  device's settings (Z12), with no way there: a plugin's detail cannot open another
  entity's detail. The SDK gains a way to open an entity's detail at a place in it (the
  shell's one detail dialog, `docs/ui.md` §7, §8.3), and the note opens the device's form
  at `pin_code`: scrolled to it, and focused.
- **Spec:** UI (lock, device).
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** the SDK's test opens an entity's detail at a place; the shell's test opens
  one detail over another and goes back to it; the lock's test shows its note opening the
  device's detail with `pin_code` focused; the cards e2e follows it.

### 7d2b2b1. The UI: the host's patch of a list's item; a place's loose ends
- **From slice 7d2b1:** the host's optimistic patch replaces a whole key of the state, so
  the settings form holds each saving value of `config` and `values` itself (`patches.ts`,
  with its own copy of the host's 3 s wait). `call`'s `optimistic` takes a patch of one
  item of a list-shaped key, and `patches.ts` goes. The SDK's `fakeHost` rolls back each
  call's patch on its own, as the shell does.
- **From slice 7d2b2a:**
  1. The timer that ends `Place`'s light is never cleared: it is cleared when the place
     unmounts or changes.
  2. Every field of the form has the `Place` wrapper, also a composite's part and a list's
     item, which can never be a place: only the fields that can be one have it.
  3. The SDK's test `Detail` ignores a later change of `id`: it follows it.
- **Spec:** UI, Entity types (`zigbee.device`).
- **UI contract:** `docs/ui.md` §7, §8.5, §12.
- **Done when:** the SDK's test patches one item of a list and rolls back one of two calls
  alone; the form's two-saves test passes through the host's patch; `Place`'s test ends
  its light on unmount; the SDK's test `Detail` follows a new `id`.

### 7d2b2b2. The UI: the form's parts tidied
- **From slice 7d2b1 (its review):**
  1. A field's `aria-describedby` names its help line when it has none (a pattern from
     7d2a): it names only elements that exist.
  2. A composite's or list's fields stay editable while it saves: they are disabled while
     the save runs, and the focus stays in the group.
  3. `focusOn` in `DraftEditor.tsx` finds rows and buttons with structural selectors: it
     uses refs.
  4. The `Nested` render-prop and the curried handlers (`after`, `enterTo`) are dense
     (Rule 3): written plainly.
  5. `labelOf` is only an adapter over `nameOf`: it goes.
  6. `DraftEditor.tsx` and `PartField.tsx` are over 300 lines: each splits by job.
  7. `settings.tooFew` and `settings.tooMany` look like message keys and are not: renamed.
  8. `readDraft`'s branch for a composite's missing part is dead: it goes.
- **Spec:** UI, Entity types (`zigbee.device`).
- **UI contract:** `docs/ui.md` §7, §8.5, §12.
- **Done when:** the form's tests pin the eight points above where behaviour changes (1,
  2); the form looks and works as before on phone and desktop in both themes.

### 7d2c1. The UI: the device's options
- **Build:** the device's state holds the values of its Zigbee2MQTT options (from
  `bridge/info`'s `config.devices`, as Z2M keeps them), so the form shows them: a section
  of options, each field saved through `set_options` as 7d2a saves a value, with a note
  when Z2M applies it only after a restart (`restart_required`).
- **Also (from slice 7d2b2b2):**
  1. Escape in a composite's or a list's field puts the value back, but the focus is lost
     when the element it was on goes (an added item, Save or Cancel): it lands on the
     group's heading, as Cancel's does.
  2. `settings.test.tsx` finds fields with `.closest('[data-slot="field"]')`: each field is
     a group named by its label, and the tests find it by role.
- **Spec:** Entity types (`zigbee.device`), UI.
- **Architecture:** §4.3.
- **UI contract:** `docs/ui.md` §6, §7, §8.5, §12.
- **Done when:** the device's state shows its options' values from a recorded `bridge/info`;
  the form's tests cover an option's save, a failed one and a restart's note, and the
  focus after Escape, and find each field by role; the cards e2e shows the options.

### 7d2c2. The UI: a number's steps while it saves; a siren's longest alarm
- **From slice 7d2b2b2 (its review):** a plain number's input is read-only while it
  saves, but ArrowUp and ArrowDown in it still step and start a new save: the arrows wait
  for the save too.
- **From slice 7b2b:** a siren's `seconds_range` comes from its `duration` feature only.
  A device's `max_duration` setting (a `config` value of the device) may end the sound
  sooner, so the countdown outlasts it. Now that the device's form sets `max_duration`, the
  siren caps `seconds_range` by it, and the alarm form's duration says what caps it.
- **Spec:** Entity types (`zigbee.siren`), UI.
- **UI contract:** `docs/ui.md` §6, §7, §8.5, §12.
- **From slice 7d2c1 (its review):** an option at Zigbee2MQTT's default with a short range
  (a Hue light's `identify_timeout`, 1 to 30) draws its slider's thumb at the range's start,
  as if the value were 1, while its input says Default: the slider shows no value while the
  option has none.
- **Done when:** the form's tests step no number while it saves and show an option at its
  default with no slider value; the siren's tests show `seconds_range` capped by
  `max_duration`, and its countdown and presets within it.

### 7d3a. The UI: the device's facts on the 7a cards; shared parts
- **From slice 7b1:** the cards and details of `zigbee.light`, `zigbee.switch`,
  `zigbee.group` and `zigbee.cover` (slice 7a) do not show the device's facts yet. Each
  gets them as the sensor and the remote have them: the marks for a low battery and a weak
  link on the card, the foot line on a card of three rows or more, the facts in the detail,
  and "unavailable, last seen" on an unavailable entity. A group has no device of its own:
  it shows none.
- **From slice 7c2:** the sensor's tiles name a detection and its detected word alike, so a
  valve's leak tile reads "Leak / Leak": a tile says "Detected" for it. The labelled row of
  choices (`ModeChoices` in `ClimateModes.tsx`, the fan's modes in `fan.tsx`) is written
  twice, and `DeviceMarks`' warning mark builds its own pill beside `Pill` (`parts.tsx`):
  each becomes one shared part.
- **Spec:** UI, Entity types (`zigbee.device`).
- **UI contract:** `docs/ui.md` §6, §7, §8.3, §12.
- **Done when:** the light's, switch's and cover's tests show the device's facts and their
  absence, and the group's show none; the sensor's tests the "Detected" tile; the cards e2e
  shows each changed card.

### 7d3b. The SDK: a typed `ConfirmDialog`
- **From slice 7d1:** `ConfirmDialog` takes `op: string` and gives `onDone` an `unknown`
  result, so the firmware's update checks the shape of `FirmwareStarted` by hand
  (`isScheduled` in `FirmwareSection.tsx`). `ConfirmDialog` takes its op, args and result
  from the package's operations map, as `operations<Ops>().call` does, and the check goes.
  This changes the SDK's public API: every caller (the web shell's settings and chat, Tapo,
  automation and Zigbee) moves to it, no untyped form is left, and `docs/ui.md` §6 says so.
- **From slice 7d3a:** the light's effects row copies `ChoiceRow`'s label: the two share it.
- **UI contract:** `docs/ui.md` §6.
- **Done when:** `ConfirmDialog`'s tests call a typed op and hand `onDone` its typed result;
  every caller passes its operations map; the firmware's update reads its result with no
  shape check; no `unknown` reaches a caller.

### 7d3c. The UI: a number's controls while it saves; a slider with no value
- **From slice 7d2c2 (its review):** while a plain number saves, its input is read-only
  and the arrow keys wait, but the stepper's buttons and the slider still step and start
  another save: they wait for the save too, with a test.
- **From slice 7d2c2:** a number slider with no value has no thumb, and a click on its bare
  track does nothing. A click on the track sets the value at the clicked point, and focus
  with an arrow key sets the default, else the range's start, as the rest of the form saves
  a value.
- **From slice 7d3a (its review):** `StateText` (`parts.tsx`) draws the line under a state
  with a call on its way and the device's marks, but the sensor's, lock's, climate's,
  siren's and valve's headlines each build that row again: they draw it through one part.
- **From slice 7d3b (its review):** typegen writes an operation with no arguments as an
  empty interface (`ZigbeeDeviceUpdateFirmwareArgs {}`), which takes any object, so
  `call` and `ConfirmDialog` accept a wrong argument to it. Typegen writes a type that
  takes no key, with a type-level test.
- **Spec:** UI.
- **UI contract:** `docs/ui.md` §6, §8.5, §12.
- **Done when:** the form's tests step no number by its buttons or slider while it saves,
  and set a value from a bare slider by a click and by the keyboard; each headline's line
  is the shared part; a wrong argument to an operation with none is a type error.

### 8a. The UI: the graph view in the SDK; the Network map page
- **Build:** the system map's graph view moves to the SDK (`GraphView`: React Flow on the
  theme's tokens, laid out by dagre, with zoom, fit and the phone's fit), and the shell's
  map draws through it. The Network map page (owners) draws `network_map` with it: the
  coordinator, routers and end devices by icon and shape, each link weighted and coloured
  by its link quality, with a legend; a node's device, role and link on hover and focus; a
  click opens the device's detail. The scan runs on request, with the time it has run and a
  way to stop waiting; loading, empty and error states, and a List view of the nodes and
  their links for a screen reader and the keyboard.
- **From slice 7b1:** `apps/web/e2e/system.spec.ts` fails now and then in the full suite:
  React Flow leaves the map's nodes hidden (unmeasured), and a 20 s wait does not help, so
  it is not load alone. It fails now and then even alone (`--repeat-each 8`). The network
  map uses the same graph view, so this slice finds the cause and fixes it.
- **The cause:** the map handed React Flow new node objects as the sync's connections,
  entities and plugin names came. React Flow keeps a node's measure only on the object it
  measured: a new one is hidden until its resize observer measures it again, and that
  observer starts again only when a render sees the node lose its measure. When the next
  render came after both the measure and the new nodes, no render saw the loss, and the
  node stayed hidden. Behind it, the view fitted the first graph only, so a fit before the
  sync left the map off its place. `GraphView` gives each node its size, its measure and
  its handles, so nothing waits on a measure, and fits again as nodes come until the person
  moves the view.
- **From slice 7d3c:** a click or a key on a bare slider's track that sets no value must
  not move the focus to the thumb when a value comes later, with a test; a disabled bare
  track ignores a click and a key, with a test.
- **Spec:** UI.
- **UI contract:** `docs/ui.md` §6, §7, §8.7.
- **Done when:** `system.spec.ts` passes under `--repeat-each 20`, with the cause written
  down; `GraphView` has its own tests and the shell's map uses it; the Network map page's
  tests run against `network_map`'s typed result, and the e2e opens it with the simulator's
  devices; the two bare-slider tests pass.

### 8b1. The pairing state and a restart of Zigbee2MQTT; 8a's loose ends
- **Build:** what the Pairing page reads, red first. A `pairing` query gives the join
  window (open, when it closes, the router it goes through) from `bridge/info` and the
  connection's own `permit_join` requests, and this run's joins from `bridge/event`, newest
  first, each with its steps (joined, interview started, succeeded or failed, left),
  whether Z2M supports it, and why its interview failed, from `bridge/logging`.
  `add_install_code` checks the formats Z2M reads, so a wrong code fails before it is sent.
  The simulator keeps one recorded device back and plays its join when the network opens,
  answers `permit_join` with the window in `bridge/info` as Z2M does, and restarts on
  request.
- **From slice 7d2c1:** while Z2M waits for a restart to apply a changed option
  (`bridge/info`'s `restart_required`), the device's form says to turn the Zigbee
  connection off and on, which restarts Mosquitto too. The connection gains a `restart`
  of Z2M alone (`bridge/request/restart`), which ends once Z2M is back online and fails
  when it does not come back; while it runs the health says so. A `status` query gives
  whether Z2M is online, waits for a restart, or restarts, for the pages (8b3).
- **From slice 8a (its review):** a phone's `phoneFit="start"` centres the first node,
  so half the view is empty and the next lane is cut off: it puts the node near the left
  edge (or the top, top to bottom). The mesh's radii sit in `NODE_SHAPE` (`mesh.ts`) and
  again in `MeshNode`'s classes: one comes from the other. `NetworkMap.scanned_at`'s
  description does not reach `types.gen.ts`. Four tests fake `matchMedia` by hand with a
  cast (`GraphView`, `networkMap`, `shelter`, `DetailLink`): `@shelter/sdk/testing` gains
  one helper for it.
- **Spec:** Processes and settings (Health), Connection operations, Testing and the
  simulator.
- **Architecture:** §4.3.
- **Done when:** the backend's tests (red first) pin the `pairing` query over a join, a
  failed interview with its reason, a leave and the window, `restart` back and not back
  with the health meanwhile, and the install code's formats; the simulator's test plays a
  join; the phone's start fit, the radii, the description and the helper each have a test.

### 8b2. The UI: the Pairing page
- **Build:** the Pairing page (owners): open the network (a prominent action), and while
  it is open a countdown ring with the time left, Close and Extend; through all routers
  or one, chosen from the routers; the window comes from the hub, so it survives a
  reload. Devices as they join, live: the page reads `pairing` again as the connection's
  device entities change, and every few seconds while the network is open. Each join
  has its steps (joined, interview started, succeeded, or failed with the reason and a
  Retry interview), whether Z2M supports it; a joined device links to its detail
  (`DetailLink`) and is renamed in place. With no join yet, guidance: put the device in
  pairing mode, the usual reset steps. Loading, error and unavailable states; both
  themes; the ring holds still where motion is reduced; the countdown is announced
  politely, not each second.
- **From slice 8b1 (its review):** `connection.py` is past 300 lines (390): the
  operations' bodies move out to modules of their own (pairing, Z2M, groups, bindings),
  each operation a line that calls one.
- **From slice 8b1 (its late review):** `@shelter/sdk/testing` imports vitest, a dev
  dependency only: the SDK lists vitest and Testing Library as optional peers. A test pins
  that `restart` is no automation step. The mesh's corner test passed on the code before
  8b1's refactor: a node's body now takes its graph node's radius as a prop, with a test
  that fails on the old body.
- **Spec:** UI, Connection operations.
- **UI contract:** `docs/ui.md` §7.
- **Done when:** the page's component tests run against `pairing`'s typed result (open,
  extend, close, a router, a join's steps, a failure's retry, a rename); the e2e opens it
  with the simulator's devices and plays a join, on a phone and a desktop, in both themes.

### 8b3. The UI: install codes and a restart of Zigbee2MQTT
- **Build:** on the Pairing page, a form for an install code, checked as
  `add_install_code` checks it, with its pending, success and error states. On the
  plugin's pages, while `status` says Z2M waits for a restart, a card that says what
  waits for it, a Restart a `ConfirmDialog` confirms, its progress until Z2M is back, and
  an error when it does not come back.
- **From slice 7d2c1:** the device's options note links to the restart in place of
  "turn the Zigbee connection off and on".
- **From slice 8b1 (its review):** nothing in the simulator makes a change wait for a
  restart, so the e2e cannot show the card: the simulator's `device/options` sets
  `restart_required` for an option that Z2M applies only on a restart (`disabled`,
  `throttle`, `debounce`), as Z2M does, and a dev connection can show the card. `restart`
  asks a person (`confirm`), so the card's Restart passes `confirmed` through its
  `ConfirmDialog`.
- **Spec:** UI, Connection operations.
- **UI contract:** `docs/ui.md` §6, §7.
- **Done when:** the component tests run the install code's check, its success and its
  failure, and the restart's confirm, progress, return and failure against the typed
  results; the options note's link opens the page; the e2e shows the card and the form.

### 8c. The UI: the Devices page
- **Build:** the Devices page: every device with its type, battery, link quality, last
  seen, firmware (an update available, its progress) and availability, sorted and
  filtered by each; a table on a wide screen, cards on a phone; the cards' marks; a row
  opens the device's detail.
- **From slice 8b2 (its review):** U10 wants icons at the `regular` weight, `fill` for the
  active nav item only. `DeviceIdentity.tsx` (`KindTile`, duotone), `readout.tsx`,
  `LockHeadline.tsx` and `siren.tsx` draw other weights: they move to `regular`, or U10
  says when another weight is right.
- **From slice 8b3:** the page shows the restart card while a change waits for
  Zigbee2MQTT to restart, as the Pairing and Network map pages do (`RestartCard` over
  `useZigbee2mqtt`), with a test.
- **Spec:** UI.
- **UI contract:** `docs/ui.md` §7.
- **Done when:** the page's component tests sort and filter by each column; the e2e opens
  it with the simulator's devices on a phone and a desktop.
- **Done:** the page filters by type, power source, availability and what wants a look,
  and searches the names, models, makers and IEEE addresses; last seen and firmware sort but
  do not filter, as the spec says. The table shows from `xl` (1280 px), where its columns fit
  beside the open sidebar.

### 8d1. The device's endpoints and bindings; endpoint names; the Devices table in Greek
- **Build:** what the Groups and bindings page reads and calls, red first. The device's
  state gains its endpoints from `bridge/devices`: each one's number, its name, its input
  and output clusters, and its bindings (cluster, then target: a device's endpoint, the
  coordinator marked, or a group). The group's state gains its group ID. `create_group`
  takes an optional group ID and gives the group's entity id and ID. `bind` and `unbind`
  take each side's endpoint by number, where its entity does not name one, and the clusters
  Zigbee2MQTT tries by default. The MQTT double answers a binding as Zigbee2MQTT does: the
  source's endpoint gains or loses it in `bridge/devices`, after the answer.
- **From slice 3b:** the fixtures have no endpoint names (`endpoints: {}`), so the group
  tests name the two-gang switch's endpoints by hand. `generate.cjs` records the names
  Z2M gives, so the simulator's devices can join a group by endpoint.
- **From slice 8c (its review):** the Devices table's fit beside the open sidebar at 1280
  px is checked in English only; Greek's column headers are wider. An e2e checks it in
  Greek too, and the breakpoint moves if it does not fit.
- **Spec:** Entity types, Connection operations, Testing and the simulator.
- **Done when:** the fixtures carry each device's endpoints, clusters, names and bindings
  from `generate.cjs`, and the group tests read the endpoint names from them; the backend's
  tests (red first) pin a device's endpoints and bindings, a binding that shows and goes,
  each side's endpoint by number and its refusals, and a group's ID given and refused; the
  e2e checks the Devices table in Greek at 1280 px.
- **Done:** in Greek at 1280 px beside the open sidebar, the table's other columns left the
  device's name 28 px, and 141 px even at the page's widest. The firmware column now has a
  width that holds an English state on one line and wraps a longer one, and the table shows
  from 1366 px, a common laptop's width, where the name keeps 200 px in Greek. The e2e
  checks both languages there.

### 8d2. The UI: the Groups and bindings page: groups
- **Build:** the page (owners), its groups part. A list of groups, each with its name, ID,
  member count, live state in the group card's language, and a link to its detail. Create
  a group (name, optional ID) checked before it is sent (a name Zigbee2MQTT refuses, a name
  or an ID taken), rename it in place, delete it through `ConfirmDialog`. Members listed by
  device and endpoint, with the endpoint's name where Z2M gives one. Add a member through a
  searchable picker of the lights and switches by device and endpoint, which shows those
  already members; remove one. Pending, error and rollback on each action.
- **From slice 8b3:** the page shows the restart card while a change waits for
  Zigbee2MQTT to restart, as the Pairing and Network map pages do, with a test.
- **Spec:** UI (write the page's paragraph), Connection operations.
- **UI contract:** `docs/ui.md` §6, §7.
- **Done when:** the page's component tests run against the operations' typed results
  (create with and without an ID, a refused name, rename, delete, add and remove a member,
  a failure's rollback); empty, loading, error and unavailable states; the e2e opens it with
  the simulator's devices, on a phone and a desktop, in both themes, and the two-gang
  switch joins a group by its endpoint's name.
- **Done:** the page is "Groups" (`groups`) until 8d3 adds the bindings. The hub now checks
  a group's name as Zigbee2MQTT's `validateFriendlyName` does, and refuses a name a device
  or a group has and an ID another group has, before it sends them; the UI reads the same
  cases (`tests/group_names.json`). A light and a switch say the endpoint they are made
  from (`endpoint`), so the page finds its number among the device's endpoints. A member's
  change shows from the page's own record of the calls on their way, not an optimistic
  patch: two patches of the one `members` list would undo each other's rollback. The
  device's rename and the group's share `NameForm`; the Devices page and the picker share
  `SearchField`, which no longer shows the browser's own clear button beside its own.

### 8d3a. The UI: the Groups and bindings page: a device's bindings, and unbind
- **Build:** the page's bindings part, but the bind form. A device is chosen (a searchable
  picker, or from the device's detail, which leads to its bindings). Each source endpoint's
  bindings are rows: the endpoint, its clusters by readable name ("On/Off", "Level
  control"), then the target (a device's endpoint, a group, or the coordinator, which takes
  reports and is not unbound here). Unbind through `ConfirmDialog`. A sleepy device is
  explained (wake it to apply). Pending, error and rollback on the unbind; empty, loading,
  error and unavailable states; the restart card.
- **From slice 8d2:** the page's title becomes "Groups and bindings" (`vite.config.ts`),
  with Groups and Bindings as tabs (the route's first segment, as the Network map's views),
  and its intro line ("1 group · 2 members", New group) sits beside the tabs.
- **From slice 8d2 (its review):** a device's rename checks only the name's length, but
  Zigbee2MQTT refuses a device's name as it refuses a group's (`validateFriendlyName`, and a
  name in use). `rename` and `NameRow` check it as `check_group_name` and
  `groupNameProblem` do, red first, with the cases of `tests/group_names.json`.
- **From slice 8d2:** the page reads a device's IEEE address from its entity id (the
  picker's search, the names a group may not take). It reads it from the device's state.
- **Spec:** UI, Connection operations.
- **UI contract:** `docs/ui.md` §6, §7.
- **Done when:** the component tests run against the device's endpoints and `unbind`'s
  typed result (an unbind, a partial failure, a refusal and its rollback); the backend's
  tests (red first) refuse a device's name as a group's; the e2e opens a device's bindings
  with the simulator's devices and unbinds one, on a phone and a desktop, in both themes.
- **Done:** `unbind` takes any cluster by Zigbee2MQTT's name (`ClusterName`), so a binding
  through one `bind` does not try (a battery's `genPowerCfg`) unbinds too; `bind` keeps the
  clusters it tries. The name check matches ASCII digits only, as Zigbee2MQTT's does. A
  device's bindings are a sub-view with the shell's `PageHeader`; the Devices page and the
  Bindings tab share `DeviceName` and `DeviceCardItem`. The confirm dialog gives the focus
  back to no one, so the row's Unbind takes it once the dialog closes.

### 8d3b. The UI: the Groups and bindings page: the bind form
- **Build:** Bind through a guided form: the source endpoint, then the target (a device's
  endpoint or a group, searchable), then the clusters the two share, preselected as
  Zigbee2MQTT would bind them, with what will happen in words. A sleepy device is explained
  (wake it to apply). A bind shows at once on its way and until the device's state has it;
  a refusal ("Nothing to bind") keeps the form open with the hub's reason; a partial bind
  says which clusters failed.
- **From slice 8d2:** the picker's rows (`MemberPicker`) and the page's `endpointOf` and
  `endpointWords` name an endpoint for the bind form too.
- **From slice 8d3a:** a binding to a device or a group the network no longer has cannot be
  unbound: `unbind` names its target by its entity, and the page shows such a row without
  Unbind. `unbind` takes such a target by its IEEE address and endpoint, or its group ID,
  red first, and the row unbinds.
- **From slice 8d3a (its review):** Zigbee2MQTT finds the coordinator by its name
  (`Coordinator`) and its IEEE address, but the names a device or a group may not take
  (`Targets.names_taken`, `namesTaken`) leave the coordinator out. Both add it, red first.
- **Spec:** UI, Connection operations.
- **UI contract:** `docs/ui.md` §6, §7.
- **Done when:** the component tests run against the device's endpoints and `bind`'s
  typed result (a bind, a partial failure, a refusal); the e2e binds the remote to a light
  or a group with the simulator's devices, on a phone and a desktop.
- **Done:** the form is three steps in a `ResponsiveDialog` (the endpoint that sends, where
  there are several; the target; the clusters), with Back. Two share a cluster as
  Zigbee2MQTT's `bind` decides (one serves it, the other sends it); a group shares any cluster
  the source has, as Zigbee2MQTT tries any with a group, and the form marks those no member
  it knows of takes and leaves them out of its first choice. The clusters are a checklist of
  the SDK's `Checkbox`, which the SDK now exports; those bound already are marked and not
  chosen at first. The pickers share `PickerParts.tsx` (a device's heading, its endpoints,
  a row that is one button, the lead to Pairing). The binds and
  the unbinds on their way share `useBindingChanges` (`bindingChanges.ts`, which replaces
  `unbinding.ts`). Zigbee2MQTT finds the coordinator by `coordinator` in any case, so the
  name checks refuse it so; the status gives the coordinator's address, which the device's
  rename reads once it opens. Zigbee2MQTT 2.14.3 drops a binding to a target it no longer
  knows from `bridge/devices`, so an unbind by address or group ID reaches a target the hub
  has no entity for, and Zigbee2MQTT refuses one it does not know (`binds/clear`, which
  clears a device's bindings to any address, is left out: it clears every cluster and
  endpoint at once, and only a device that takes ZDO's Clear All Bindings request runs it).
- **After its review:** a bind to a known row marks only the clusters it adds, and the row's
  Unbind takes only those the state has; each target in the picker says what is bound to it
  already; Back, Escape and Cancel wait while a bind is on its way, with the reason (the
  SDK's `ResponsiveDialog` takes `backWaits`); the open form says Zigbee2MQTT's problem when
  it goes offline, Bind in the header waits with `aria-disabled` to keep the focus the form
  gives back, and the form starts afresh as it opens; a join card's rename takes the
  coordinator's address from the Pairing page's status. The rename in the device's detail
  still reads the status once it opens: the shell's detail has no page status to share.

### 9. On the home
- **Blocked:** until the home has a Zigbee coordinator.
- **Build:** install Mosquitto and Z2M on the home, add a Zigbee connection, pair the
  first devices. Fix what the hardware shows that the fixtures did not. A device that maps
  wrongly gets its description added to the fixtures with a test.
- **From slice 6:** `tests/networkmap.json` is built by hand in the format of Z2M 2.14.3's
  `networkmap` (`raw`). Capture the home's own answer and put it in its place. Check how
  soon Z2M refuses `device/ota_update/update` (no image, not supported) against
  `UPDATE_REFUSED_WITHIN`: a refusal that comes later is dropped, and the call says the
  update runs.
- **From slice 8d3b (its review):** a control that waits while it keeps the focus
  (`aria-disabled`) dims itself with `aria-disabled:opacity-50` in each place (the bind
  form's Bind and Cancel, the Bindings header's Bind, the dialog's Back), and still shows its
  hover highlight. The SDK's `Button` could style `aria-disabled` once, but the number
  controls wait with `aria-disabled` and no dimming on purpose: a change to the base needs a
  sweep of every `aria-disabled` use.
- **Done when:** the home's devices are live entities; a reboot keeps the network; a
  backup holds Z2M's data and a restore brings the network back.
