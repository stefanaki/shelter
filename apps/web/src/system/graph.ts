// What runs on the hub as a graph (docs/ui.md §8.7): the hub, its plugins, their
// connections, and each connection's entities in groups by kind (TVs, players, libraries…).
// Laid out left to right in lanes by dagre, so the places stay put as nodes come and go.
import { Graph as Layout, layout } from "@dagrejs/dagre";
import type { ConnectionOut, EntityStatus } from "@shelter/sdk";
import type { Edge, Node } from "@xyflow/react";

/** How a node reads at a glance: the theme's status colours. */
export type Tone = "ok" | "busy" | "warn" | "error" | "off";

/** What an entity is, by the media interface it implements (architecture §6). */
export type Kind = "tv" | "player" | "library" | "source" | "output" | "other";

/** In the order a kind wins: a TV is also a player. */
const KINDS: [type: string, kind: Kind][] = [
  ["media.tv", "tv"],
  ["media.player", "player"],
  ["media.library", "library"],
  ["media.stream_source", "source"],
  ["media.audio_output", "output"],
];

export const KIND_ORDER: Kind[] = [
  "tv",
  "player",
  "library",
  "source",
  "output",
  "other",
];

export function kindOf(types: readonly string[]): Kind {
  return KINDS.find(([type]) => types.includes(type))?.[1] ?? "other";
}

export interface EntityRow {
  id: string;
  name: string;
  connection: string;
  /** Its most specific type id. */
  type: string;
  kind: Kind;
  status: EntityStatus | null;
}

export type Item =
  | { kind: "hub"; plugins: number; connections: number }
  | { kind: "plugin"; id: string; name: string; connections: number }
  | { kind: "connection"; connection: ConnectionOut }
  | {
      kind: "group";
      connection: string;
      entityKind: Kind;
      entities: EntityRow[];
      expanded: boolean;
    }
  | { kind: "entity"; entity: EntityRow };

export interface NodeData extends Record<string, unknown> {
  item: Item;
  tone: Tone;
}

export type SystemNode = Node<NodeData, "system">;

export interface Graph {
  nodes: SystemNode[];
  edges: Edge[];
}

// As the node component draws them: Tailwind's w-52 and h-14.
export const NODE_WIDTH = 208;
export const NODE_HEIGHT = 56;
const RANK_GAP = 72;
const NODE_GAP = 12;

export const HUB_ID = "hub";

export function groupId(connection: string, kind: Kind): string {
  return `group:${connection}/${kind}`;
}

export function connectionTone(connection: ConnectionOut): Tone {
  if (connection.status === "starting") return "busy";
  if (connection.status === "stopped") return "off";
  if (connection.status === "error" || connection.health.level === "error")
    return "error";
  return connection.health.level === "degraded" ? "warn" : "ok";
}

export function entityTone(status: EntityStatus | null): Tone {
  if (status === "live") return "ok";
  return status === "restored" ? "busy" : "off";
}

const SEVERITY: Tone[] = ["ok", "busy", "off", "warn", "error"];

/** A plugin is as healthy as its least healthy connection. */
function worst(tones: Tone[]): Tone {
  return tones.reduce<Tone>(
    (worse, tone) =>
      SEVERITY.indexOf(tone) > SEVERITY.indexOf(worse) ? tone : worse,
    "ok",
  );
}

/** A group is as healthy as its least healthy entity; one offline is a warning. */
function groupTone(entities: EntityRow[]): Tone {
  const tones = entities.map((e) => entityTone(e.status));
  if (tones.includes("off")) return "warn";
  return tones.includes("busy") ? "busy" : "ok";
}

/** `pluginNames` by plugin id; a plugin without one shows its id. */
export function buildGraph(
  connections: ConnectionOut[],
  entities: EntityRow[],
  pluginNames: ReadonlyMap<string, string>,
  expanded: ReadonlySet<string>,
): Graph {
  const nodes: SystemNode[] = [];
  const edges: Edge[] = [];
  const add = (id: string, item: Item, tone: Tone) =>
    nodes.push({
      id,
      type: "system",
      position: { x: 0, y: 0 },
      data: { item, tone },
    });
  const link = (source: string, target: string) =>
    edges.push({ id: `${source}->${target}`, source, target });

  const addGroups = (connection: string, parent: string) => {
    const own = entities.filter((e) => e.connection === connection);
    for (const entityKind of KIND_ORDER) {
      const members = own.filter((e) => e.kind === entityKind);
      if (members.length === 0) continue;
      const group = groupId(connection, entityKind);
      const open = expanded.has(group);
      add(
        group,
        {
          kind: "group",
          connection,
          entityKind,
          entities: members,
          expanded: open,
        },
        groupTone(members),
      );
      link(parent, group);
      if (!open) continue;
      for (const entity of members) {
        const id = `entity:${entity.id}`;
        add(id, { kind: "entity", entity }, entityTone(entity.status));
        link(group, id);
      }
    }
  };

  const plugins = [...new Set(connections.map((c) => c.plugin))];
  add(
    HUB_ID,
    { kind: "hub", plugins: plugins.length, connections: connections.length },
    "ok",
  );
  for (const plugin of plugins) {
    const own = connections.filter((c) => c.plugin === plugin);
    const pluginNode = `plugin:${plugin}`;
    add(
      pluginNode,
      {
        kind: "plugin",
        id: plugin,
        name: pluginNames.get(plugin) ?? plugin,
        connections: own.length,
      },
      worst(own.map(connectionTone)),
    );
    link(HUB_ID, pluginNode);
    for (const connection of own) {
      const connectionNode = `connection:${connection.id}`;
      add(
        connectionNode,
        { kind: "connection", connection },
        connectionTone(connection),
      );
      link(pluginNode, connectionNode);
      addGroups(connection.id, connectionNode);
    }
  }
  return { nodes: laidOut(nodes, edges), edges };
}

function laidOut(nodes: SystemNode[], edges: Edge[]): SystemNode[] {
  const lanes = new Layout();
  lanes.setGraph({ rankdir: "LR", ranksep: RANK_GAP, nodesep: NODE_GAP });
  lanes.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes)
    lanes.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const edge of edges) lanes.setEdge(edge.source, edge.target);
  layout(lanes);
  return nodes.map((node) => {
    const { x, y } = lanes.node(node.id);
    // dagre gives centres; React Flow places a node by its top-left corner.
    return {
      ...node,
      position: { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
    };
  });
}
