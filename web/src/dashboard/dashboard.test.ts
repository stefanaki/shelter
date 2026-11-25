import type { CardSizes } from "@shelter/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clampSize,
  firstRun,
  layoutFor,
  newEntities,
  splitMissing,
  type Dashboard,
  type Offer,
} from "./layout";
import { PLACEHOLDER_SIZES } from "../host/Slot";
import { offersFrom } from "./offers";
import {
  loadDashboard,
  resetDashboard,
  STORAGE_KEY,
  useDashboard,
} from "./store";

const LIGHT: CardSizes = { min: [2, 2], default: [3, 2], max: [4, 4] };
const WIDE: CardSizes = { min: [4, 2], default: [6, 3], max: [12, 6] };
const offer = (entity: string, sizes = LIGHT): Offer => ({ entity, sizes });

beforeEach(() => {
  localStorage.clear();
  resetDashboard();
});

describe("first run", () => {
  it("places every offered entity at its default size, in the hub's order", () => {
    const d = loadDashboard([
      offer("tapo.desk"),
      offer("tapo.strip"),
      offer("spotify.library", WIDE),
      offer("k8s.cpu"),
    ]);
    expect(d.layouts.lg).toEqual([
      { entity: "tapo.desk", x: 0, y: 0, w: 3, h: 2 },
      { entity: "tapo.strip", x: 3, y: 0, w: 3, h: 2 },
      { entity: "spotify.library", x: 6, y: 0, w: 6, h: 3 },
      { entity: "k8s.cpu", x: 0, y: 2, w: 3, h: 2 },
    ]);
    expect(d.known).toEqual([
      "tapo.desk",
      "tapo.strip",
      "spotify.library",
      "k8s.cpu",
    ]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(d);
  });
});

describe("later", () => {
  it("puts a new entity in the catalog only, marked new", () => {
    loadDashboard([offer("tapo.desk")]);
    const offers = [offer("tapo.desk"), offer("tapo.strip")];
    const d = loadDashboard(offers);
    expect(layoutFor(d, "lg", offers).map((it) => it.entity)).toEqual([
      "tapo.desk",
    ]);
    expect(newEntities(d, offers)).toEqual(new Set(["tapo.strip"]));
  });

  it("keeps a missing entity's place and draws it again when it returns", () => {
    const d = firstRun([offer("tapo.desk"), offer("k8s.cpu")]);
    const without = [offer("k8s.cpu")];
    const { present, missing } = splitMissing(
      layoutFor(d, "lg", without),
      without,
    );
    expect(present.map((it) => it.entity)).toEqual(["k8s.cpu"]);
    expect(missing).toEqual([{ entity: "tapo.desk", x: 0, y: 0, w: 3, h: 2 }]);
    const back = [offer("tapo.desk"), offer("k8s.cpu")];
    expect(splitMissing(layoutFor(d, "lg", back), back).present).toHaveLength(
      2,
    );
  });

  it.each([
    ["not JSON", "{oops"],
    ["another version", JSON.stringify({ version: 2, layouts: {}, known: [] })],
    [
      "a bad item",
      JSON.stringify({
        version: 1,
        layouts: { lg: [{ entity: "x", x: -1, y: 0, w: 1, h: 1 }] },
        known: [],
      }),
    ],
  ])(
    "replaces a stored value that is %s with the first-run layout",
    (_, raw) => {
      localStorage.setItem(STORAGE_KEY, raw);
      const d = loadDashboard([offer("tapo.desk")]);
      expect(d.layouts.lg).toEqual([
        { entity: "tapo.desk", x: 0, y: 0, w: 3, h: 2 },
      ]);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(d));
    },
  );
});

describe("breakpoints", () => {
  it("derives a narrower layout from the next wider one, in reading order", () => {
    const offers = [offer("a"), offer("wide", WIDE), offer("b")];
    const d: Dashboard = {
      version: 1,
      layouts: {
        lg: [
          { entity: "b", x: 0, y: 2, w: 4, h: 2 },
          { entity: "wide", x: 4, y: 0, w: 8, h: 3 },
          { entity: "a", x: 0, y: 0, w: 4, h: 2 },
        ],
      },
      known: [],
    };
    // md (8 columns) from lg; sm (4 columns) from md once md has its own.
    expect(layoutFor(d, "md", offers)).toEqual([
      { entity: "a", x: 0, y: 0, w: 4, h: 2 },
      { entity: "wide", x: 0, y: 2, w: 8, h: 3 },
      { entity: "b", x: 0, y: 5, w: 4, h: 2 },
    ]);
    const sm = layoutFor(
      { ...d, layouts: { ...d.layouts, md: layoutFor(d, "md", offers) } },
      "sm",
      offers,
    );
    expect(sm.map((it) => [it.entity, it.w])).toEqual([
      ["a", 4],
      ["wide", 4],
      ["b", 4],
    ]);
  });
});

describe("sizes", () => {
  it("clamps to the type's min and max and to the columns", () => {
    expect(clampSize(1, 1, LIGHT, 12)).toEqual({ w: 2, h: 2 });
    expect(clampSize(9, 9, LIGHT, 12)).toEqual({ w: 4, h: 4 });
    expect(clampSize(12, 3, WIDE, 8)).toEqual({ w: 8, h: 3 });
  });
});

describe("editing", () => {
  it("adds at the first free spot, removes, and stores on done", () => {
    const offers = [offer("tapo.desk"), offer("tapo.strip")];
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        layouts: { lg: [{ entity: "tapo.desk", x: 0, y: 0, w: 3, h: 2 }] },
        known: ["tapo.desk"],
      }),
    );
    const s = useDashboard.getState();
    s.open(offers);
    s.edit();
    s.add(offers[1]!, offers);
    s.remove("tapo.desk", offers);
    expect(
      JSON.parse(localStorage.getItem(STORAGE_KEY)!).layouts.lg,
    ).toHaveLength(1); // not stored yet
    s.done(offers);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(stored.layouts.lg).toEqual([
      { entity: "tapo.strip", x: 3, y: 0, w: 3, h: 2 },
    ]); // beside the desk lamp, then removed
    expect(stored.known).toEqual(["tapo.desk", "tapo.strip"]);
  });

  it("resets to the first-run layout and hands back the one it replaced", () => {
    const offers = [offer("tapo.desk"), offer("tapo.strip")];
    const s = useDashboard.getState();
    s.open(offers);
    s.remove("tapo.desk", offers);
    const before = s.reset(offers);
    expect(before.map((it) => it.entity)).toEqual(["tapo.strip"]);
    expect(useDashboard.getState().dashboard!.layouts.lg).toEqual(
      firstRun(offers).layouts.lg,
    );
  });
});

describe("offers", () => {
  const thing = (id: string, types: string[]) => {
    const connection = id.split(".")[0]!;
    return {
      id,
      connection,
      name: id,
      types,
      guests: false,
      state: { value: {}, status: "live" as const, at: 0 },
    };
  };
  const rows = [
    { plugin: "tapo", name: "Tapo", entities: ["tapo.a", "tapo.b"] },
    { plugin: "bare", name: "Bare", entities: ["bare.x"] },
    { plugin: "broken", name: "Broken", entities: ["broken.y"] },
  ];
  const entities = Object.fromEntries(
    [
      thing("tapo.a", ["tapo.light"]),
      thing("tapo.b", ["tapo.plug"]),
      thing("bare.x", ["bare.thing"]),
      thing("broken.y", ["broken.thing"]),
    ].map((e) => [e.id, e]),
  );
  const tapo = {
    entities: { "tapo.light": { sizes: LIGHT }, "tapo.plug": {} },
  };

  it("offers the sized types, and every entity no loaded UI draws at the placeholder's sizes", () => {
    const { offers, groups } = offersFrom(rows, entities, [
      { plugin: "tapo", loaded: { status: "ready", ui: tapo, key: "t" } },
      { plugin: "bare", loaded: { status: "none" } },
      { plugin: "broken", loaded: { status: "failed", error: "boom" } },
    ]);
    expect(offers).toEqual([
      { entity: "tapo.a", sizes: LIGHT },
      { entity: "bare.x", sizes: PLACEHOLDER_SIZES },
      { entity: "broken.y", sizes: PLACEHOLDER_SIZES },
    ]); // tapo.b: its entry gives no size
    expect(groups.map((g) => [g.plugin, g.entities])).toEqual([
      ["tapo", ["tapo.a"]],
      ["bare", ["bare.x"]],
      ["broken", ["broken.y"]],
    ]);
  });

  it("offers an entity at the size of another UI's entry for one of its types", () => {
    const media = { entities: { "media.player": { sizes: WIDE } } };
    const speaker = thing("spotify.pc", ["spotify.speaker", "media.player"]);
    const { offers } = offersFrom(
      [{ plugin: "spotify", name: "Spotify", entities: ["spotify.pc"] }],
      { "spotify.pc": speaker },
      [
        { plugin: "spotify", loaded: { status: "none" } },
        { plugin: "media", loaded: { status: "ready", ui: media, key: "m" } },
      ],
    );
    expect(offers).toEqual([{ entity: "spotify.pc", sizes: WIDE }]);
  });
});
