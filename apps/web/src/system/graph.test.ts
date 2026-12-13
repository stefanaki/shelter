import type { ConnectionOut } from "@shelter/sdk";
import { layoutGraph } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { connection } from "../core/testing";
import {
  buildGraph,
  HUB_ID,
  kindOf,
  NODE_HEIGHT,
  NODE_WIDTH,
  type EntityRow,
  type Graph,
} from "./graph";

function entity(
  id: string,
  types: string[],
  status: EntityRow["status"] = "live",
): EntityRow {
  return {
    id,
    name: id,
    connection: id.split(".")[0] ?? "",
    type: types[0] ?? "",
    kind: kindOf(types),
    status,
  };
}

function build(
  connections: ConnectionOut[],
  entities: EntityRow[],
  pluginNames: ReadonlyMap<string, string>,
  expanded: ReadonlySet<string>,
): Graph {
  return buildGraph(
    connections,
    entities,
    pluginNames,
    expanded,
    (item) => item.kind,
  );
}

const links = (graph: Graph) =>
  graph.links.map((link) => `${link.source} -> ${link.target}`);

const places = (graph: Graph) => layoutGraph(graph.nodes, graph.links, "LR");

const node = (graph: Graph, id: string) => graph.nodes.find((n) => n.id === id);

test("an entity's kind is the media interface it implements; a TV is a TV before a player", () => {
  expect(kindOf(["lgtv.tv", "media.tv", "media.player"])).toBe("tv");
  expect(kindOf(["spotify.player", "media.player"])).toBe("player");
  expect(kindOf(["jellyfin.library", "media.library"])).toBe("library");
  expect(kindOf(["webcam.camera", "media.stream_source"])).toBe("source");
  expect(kindOf(["pipewire.output", "media.audio_output"])).toBe("output");
  expect(kindOf(["tapo.light"])).toBe("other");
});

test("the hub owns its plugins, a plugin its connections, a connection its groups of entities", () => {
  const graph = build(
    [connection("tapo_desk", { plugin: "tapo" }), connection("lgtv")],
    [
      entity("lgtv.living", ["lgtv.tv", "media.tv"]),
      entity("lgtv.screen", ["media.player"]),
      entity("tapo_desk.lamp", ["tapo.light"]),
    ],
    new Map([["tapo", "TP-Link Tapo"]]),
    new Set(),
  );

  expect(links(graph)).toEqual([
    "hub -> plugin:tapo",
    "plugin:tapo -> connection:tapo_desk",
    "connection:tapo_desk -> group:tapo_desk/other",
    "hub -> plugin:lgtv",
    "plugin:lgtv -> connection:lgtv",
    "connection:lgtv -> group:lgtv/tv",
    "connection:lgtv -> group:lgtv/player",
  ]);
  expect(node(graph, "plugin:tapo")?.data.item).toMatchObject({
    name: "TP-Link Tapo",
  });
  expect(node(graph, "plugin:lgtv")?.data.item).toMatchObject({
    name: "lgtv",
  });
});

test("a group shows its entities once it is expanded", () => {
  const players = [
    entity("spotify.pc", ["media.player"]),
    entity("spotify.phone", ["media.player"], "offline"),
  ];
  const plugins = new Map<string, string>();
  const collapsed = build([connection("spotify")], players, plugins, new Set());
  const expanded = build(
    [connection("spotify")],
    players,
    plugins,
    new Set(["group:spotify/player"]),
  );

  expect(node(collapsed, "entity:spotify.pc")).toBeUndefined();
  expect(node(collapsed, "group:spotify/player")?.data.tone).toBe("warn");
  expect(links(expanded)).toContain(
    "group:spotify/player -> entity:spotify.phone",
  );
  expect(node(expanded, "entity:spotify.phone")?.data.tone).toBe("off");
});

test("tones follow a connection's status and health; a plugin takes its worst connection's", () => {
  const graph = build(
    [
      connection("a", { plugin: "p" }),
      connection("b", {
        plugin: "p",
        health: { level: "degraded", problem: "slow" },
      }),
      connection("c", { plugin: "q", status: "error" }),
      connection("d", { plugin: "q", status: "stopped" }),
      connection("e", { plugin: "r", status: "starting" }),
    ],
    [],
    new Map(),
    new Set(),
  );
  const tone = (id: string) => node(graph, id)?.data.tone;

  expect(["a", "b", "c", "d", "e"].map((c) => tone(`connection:${c}`))).toEqual(
    ["ok", "warn", "error", "off", "busy"],
  );
  expect(["p", "q", "r"].map((p) => tone(`plugin:${p}`))).toEqual([
    "warn",
    "error",
    "busy",
  ]);
});

test("the lanes run left to right: hub, plugins, connections, groups, entities", () => {
  const graph = build(
    [connection("jellyfin")],
    [entity("jellyfin.films", ["media.library"])],
    new Map(),
    new Set(["group:jellyfin/library"]),
  );
  const x = (id: string) => places(graph).get(id)?.x ?? NaN;

  const lanes = [
    HUB_ID,
    "plugin:jellyfin",
    "connection:jellyfin",
    "group:jellyfin/library",
    "entity:jellyfin.films",
  ].map(x);
  for (let i = 1; i < lanes.length; i++)
    expect(lanes[i]! - lanes[i - 1]!).toBeGreaterThan(NODE_WIDTH);
});

test("no two cards overlap, however many entities a group opens", () => {
  const lights = Array.from({ length: 30 }, (_, i) =>
    entity(`tapo.light_${i}`, ["tapo.light"]),
  );
  const graph = build(
    ["a", "b", "c", "d", "e", "f", "g"].map((id) => connection(id)),
    [...lights.map((l) => ({ ...l, connection: "a" }))],
    new Map(),
    new Set(["group:a/other"]),
  );

  const laidOut = places(graph);
  const boxes = graph.nodes.map((n) => laidOut.get(n.id)!);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const apart =
        Math.abs(a.x - b.x) >= NODE_WIDTH || Math.abs(a.y - b.y) >= NODE_HEIGHT;
      expect(apart, `${graph.nodes[i]!.id} and ${graph.nodes[j]!.id}`).toBe(
        true,
      );
    }
});
