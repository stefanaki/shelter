// The fixture plugin, which the shell's own screens draw: its connection, its entities with
// their states, its pages, and its UI module, written against the shell's shared modules as
// a built plugin UI is.
import type {
  ConnectionOut,
  EntityOut,
  JsonValue,
  PageOut,
  UiOut,
} from "../../../packages/ui/src/wire.gen";

type Size = "min" | "default" | "max";
const SIZE_NAMES: Size[] = ["min", "default", "max"];
export type Sizes = Record<Size, [number, number]>;

const FIXTURE = "fixture";
const PAGES: PageOut[] = [
  {
    id: "rooms",
    title: { en: "Rooms", el: "Δωμάτια" },
    icon: "door",
    guests: false,
  },
  { id: "lights", title: "Lights", icon: "lightbulb", guests: true },
];
export const FIXTURE_UI: UiOut = {
  entry: `/plugins/${FIXTURE}/ui/index.js`,
  css: [],
  pages: PAGES,
};

/** The card sizes the module declares, by entity type. */
const SIZES: Record<string, Sizes> = {
  "fixture.light": { min: [2, 2], default: [4, 2], max: [4, 4] },
  "fixture.sensor": { min: [2, 2], default: [2, 2], max: [4, 3] },
};

/** An entity with its state, as the hub sends them: the entity in `sync` or `connection`,
 * its state in a `state` message. */
export interface Fixture {
  entity: EntityOut;
  value: Record<string, JsonValue>;
}

export function fixture(
  id: string,
  name: string,
  types: string[],
  value: Record<string, JsonValue>,
  guests = true,
): Fixture {
  return {
    entity: { id, connection: id.split(".")[0]!, name, types, guests },
    value,
  };
}

const LAMP = fixture("fixture.desk", "Desk lamp", ["fixture.light"], {
  on: true,
  brightness: 70,
  brightness_range: { min: 1, max: 100 },
  color: "#ffc94d",
  colors: ["#ff6b5e", "#ffc94d", "#7fb8ff", "#9be38b"],
  effects: [
    "Aurora",
    "Bubbling Cauldron",
    "Candy Cane",
    "Christmas",
    "Flicker",
    "Icicle",
    "Lightning",
    "Ocean",
    "Rainbow",
    "Raindrop",
    "Spring",
    "Sunset",
  ],
});

const TEMPERATURE = fixture(
  "fixture.temperature",
  "Temperature",
  ["fixture.sensor"],
  { value: 21.5, unit: "°C" },
);

export const FIXTURES: Fixture[] = [
  LAMP,
  TEMPERATURE,
  fixture("fixture.humidity", "Humidity", ["fixture.sensor"], {
    value: 48,
    unit: "%",
  }),
  // No entry of its own: the module draws it as the sensor it also is.
  fixture(
    "fixture.hall",
    "Hall thermostat",
    ["fixture.thermostat", "fixture.sensor"],
    { value: 19, unit: "°C" },
    false,
  ),
];

export interface SizedFixture {
  fixture: Fixture;
  cells: [number, number];
}

/** One copy of `base` per size, with the size in its id and name. */
export function sized(base: Fixture, sizes: Sizes): SizedFixture[] {
  return SIZE_NAMES.map((size) => ({
    fixture: {
      entity: {
        ...base.entity,
        id: `${base.entity.id}_${size}`,
        name: `${base.entity.name} (${size})`,
      },
      value: base.value,
    },
    cells: sizes[size],
  }));
}

/** The lamp and a sensor at each size. */
export const SIZED: SizedFixture[] = [LAMP, TEMPERATURE].flatMap((base) =>
  sized(base, SIZES[base.entity.types[0]!]!),
);

export const FIXTURE_CONNECTION: ConnectionOut = {
  id: FIXTURE,
  plugin: FIXTURE,
  name: "Fixture",
  status: "running",
  health: { level: "ok", problem: null },
  ui: FIXTURE_UI,
};

/** The module. A light's card grows with its size: the switch, then the brightness from
 * four cells wide, then the colours and effects from four cells high; its detail holds all
 * of them under three icon buttons. A sensor's card is its value. */
export const FIXTURE_MODULE = `
import { createElement as h } from "/sdk/v3/react.js";
import {
  Button, ColourSwatches, IconButton, Inline, List, ListRow, PageHeader, RangeSlider, Section, Stack, Stat, Switch, Text,
  call, hexTone, stateOf, useEntities,
} from "/sdk/v3/sdk.js";

const SIZES = ${JSON.stringify(SIZES)};

const glyph = (...shapes) => ({ className, style }) =>
  h("svg", { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 256 256", fill: "currentColor", width: "1em", height: "1em", className, style, "aria-hidden": true }, ...shapes);
const Bulb = glyph(h("circle", { cx: 128, cy: 104, r: 72 }), h("rect", { x: 96, y: 192, width: 64, height: 32, rx: 8 }));
const Gauge = glyph(h("rect", { x: 112, y: 32, width: 32, height: 136, rx: 16 }), h("circle", { cx: 128, cy: 192, r: 40 }));
const Minus = glyph(h("rect", { x: 40, y: 116, width: 176, height: 24, rx: 12 }));
const Plus = glyph(h("rect", { x: 40, y: 116, width: 176, height: 24, rx: 12 }), h("rect", { x: 116, y: 40, width: 24, height: 176, rx: 12 }));
const Power = glyph(h("rect", { x: 116, y: 24, width: 24, height: 104, rx: 12 }), h("path", { d: "M72 64a88 88 0 1 0 112 0l-16 18a64 64 0 1 1-80 0z" }));

const set = (entity, args) => call(entity.id, "fixture.light.set", args);

function Brightness({ entity, light }) {
  return h(RangeSlider, { entity, range: "brightness_range", label: "Brightness", value: light.brightness, onCommit: (brightness) => set(entity, { brightness }), format: (v) => v + "%" });
}

function Colours({ entity, light }) {
  return h(Stack, { gap: 3 },
    h(ColourSwatches, { entity, list: "colors", label: "Colour", selected: light.color, onSelect: (color) => set(entity, { color }) }),
    h(Inline, { gap: 2, wrap: true }, ...light.effects.map((effect) => h(Button, { key: effect, variant: "outline", size: "sm", onClick: () => set(entity, { effect }) }, effect))),
  );
}

function Head({ entity, light }) {
  return h(Inline, { justify: "between" },
    h(Stat, { value: light.on ? light.brightness : "Off", unit: light.on ? "%" : null }),
    h(Switch, { "aria-label": "On", checked: light.on, onCheckedChange: (on) => set(entity, { on }) }),
  );
}

function LightCard({ entity, size }) {
  const light = stateOf(entity);
  if (!light) return null;
  return h(Stack, { gap: 3 },
    h(Head, { entity, light }),
    size.w >= 4 && h(Brightness, { entity, light }),
    size.h >= 4 && h(Colours, { entity, light }),
  );
}

function LightDetail({ entity }) {
  const light = stateOf(entity);
  if (!light) return null;
  const step = (by) => set(entity, { brightness: Math.min(100, Math.max(1, light.brightness + by)) });
  return h(Stack, { gap: 4 },
    h(Inline, { gap: 2, justify: "center" },
      h(IconButton, { icon: Minus, label: "Dimmer", variant: "outline", onClick: () => step(-10) }),
      h(IconButton, { icon: Power, label: light.on ? "Turn off" : "Turn on", variant: "outline", onClick: () => set(entity, { on: !light.on }) }),
      h(IconButton, { icon: Plus, label: "Brighter", variant: "outline", onClick: () => step(10) }),
    ),
    h(Head, { entity, light }),
    h(Brightness, { entity, light }),
    h(Colours, { entity, light }),
  );
}

function SensorCard({ entity }) {
  const reading = stateOf(entity);
  return reading && h(Stat, { value: reading.value, unit: reading.unit });
}

function Rows({ entities }) {
  return h(List, null, ...entities.map((e) => h(ListRow, { key: e.id, title: e.name, meta: e.id })));
}

function Rooms({ connection }) {
  const lights = useEntities({ type: "fixture.light", connection });
  const sensors = useEntities({ type: "fixture.sensor", connection });
  return h(Stack, { gap: 6 },
    h(PageHeader, { title: "Rooms", description: "What each room holds" }),
    h(Section, { title: "Lights" }, h(Rows, { entities: lights })),
    h(Section, { title: "Sensors" }, h(Rows, { entities: sensors })),
  );
}

function Lights({ connection }) {
  const lights = useEntities({ type: "fixture.light", connection });
  return h(Stack, { gap: 6 }, h(PageHeader, { title: "Lights" }), h(Rows, { entities: lights }), h(Text, { role: "muted" }, lights.length + " lights"));
}

export default {
  entities: {
    "fixture.light": {
      sizes: SIZES["fixture.light"],
      icon: () => Bulb,
      tone: (entity) => {
        const light = stateOf(entity);
        return light?.on ? hexTone(light.color, light.brightness / 100) : null;
      },
      card: LightCard,
      detail: LightDetail,
    },
    "fixture.sensor": { sizes: SIZES["fixture.sensor"], icon: () => Gauge, card: SensorCard },
  },
  pages: [
    { id: "rooms", view: Rooms },
    { id: "lights", view: Lights },
  ],
};
`;
