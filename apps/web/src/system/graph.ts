import type {
  ConnectionOut,
  EntityStatus,
  GraphLink,
  GraphNode,
} from "@shelter/sdk";

export type Tone = "ok" | "busy" | "warn" | "error" | "off";

export type Kind = "tv" | "player" | "library" | "source" | "output" | "other";

const KINDS: [type: string, kind: Kind][] = [
  ["media.tv", "tv"],
  ["media.player", "player"],
  ["media.library", "library"],
  ["media.stream_source", "source"],
  ["media.audio_output", "output"],
];

const KIND_ORDER: Kind[] = [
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

export interface NodeData {
  item: Item;
  tone: Tone;
}

export type SystemNode = GraphNode<NodeData>;

export interface Graph {
  nodes: SystemNode[];
  links: GraphLink[];
}

// The size GraphView draws each node at.
export const NODE_WIDTH = 208;
export const NODE_HEIGHT = 56;

export const HUB_ID = "hub";

export function groupId(connection: string, kind: Kind): string {
  return `group:${connection}/${kind}`;
}

function connectionTone(connection: ConnectionOut): Tone {
  if (connection.status === "starting") return "busy";
  if (connection.status === "stopped") return "off";
  if (connection.status === "error" || connection.health.level === "error")
    return "error";
  return connection.health.level === "degraded" ? "warn" : "ok";
}

function entityTone(status: EntityStatus | null): Tone {
  if (status === "live") return "ok";
  return status === "restored" ? "busy" : "off";
}

const SEVERITY: Tone[] = ["ok", "busy", "off", "warn", "error"];

function worst(tones: Tone[]): Tone {
  return tones.reduce<Tone>(
    (worse, tone) =>
      SEVERITY.indexOf(tone) > SEVERITY.indexOf(worse) ? tone : worse,
    "ok",
  );
}

function groupTone(entities: EntityRow[]): Tone {
  const tones = entities.map((e) => entityTone(e.status));
  if (tones.includes("off")) return "warn";
  return tones.includes("busy") ? "busy" : "ok";
}

/** `pluginNames` by plugin id; a plugin without one shows its id. `label` names a node to
 * a screen reader. */
export function buildGraph(
  connections: ConnectionOut[],
  entities: EntityRow[],
  pluginNames: ReadonlyMap<string, string>,
  expanded: ReadonlySet<string>,
  label: (item: Item) => string,
): Graph {
  const nodes: SystemNode[] = [];
  const links: GraphLink[] = [];
  const add = (id: string, item: Item, tone: Tone) =>
    nodes.push({
      id,
      data: { item, tone },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      label: label(item),
    });
  const link = (source: string, target: string) =>
    links.push({ id: `${source}->${target}`, source, target });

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
  return { nodes, links };
}
