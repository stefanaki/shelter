import type { GraphLink, GraphNode, GraphRadius, LinkTone } from "@shelter/sdk";
import { linkRating, type LinkRating } from "./presence";
import type { MapNode, NetworkMap } from "./types.gen";

export type Role = "coordinator" | "router" | "end";

export const ROLES: readonly Role[] = ["coordinator", "router", "end"];

export interface Pair {
  id: string;
  a: string;
  b: string;
  qualities: number[];
  quality: number;
}

interface Neighbour {
  ieee: string;
  quality: number;
}

export interface Point {
  node: MapNode;
  role: Role;
  hops: number | null;
  neighbours: Neighbour[];
  uplink: number | null;
}

export interface Mesh {
  points: Point[];
  pairs: Pair[];
  counts: Record<Role, number>;
}

const ROLE_OF: Record<string, Role> = {
  Coordinator: "coordinator",
  Router: "router",
  EndDevice: "end",
};

function roleOf(node: MapNode): Role {
  return ROLE_OF[node.type] ?? "end";
}

export function readMesh(
  map: NetworkMap,
  nameOf: (node: MapNode) => string,
): Mesh {
  const known = new Set(map.nodes.map((node) => node.ieee_address));
  const pairs = pairsOf(map, known);
  const hops = hopsFrom(map.nodes, pairs);
  const neighbours = new Map<string, Neighbour[]>();
  const add = (from: string, to: string, quality: number) =>
    neighbours.set(from, [
      ...(neighbours.get(from) ?? []),
      { ieee: to, quality },
    ]);
  for (const pair of pairs) {
    add(pair.a, pair.b, pair.quality);
    add(pair.b, pair.a, pair.quality);
  }
  const points = map.nodes.map((node): Point => {
    const own = (neighbours.get(node.ieee_address) ?? []).sort(
      (x, y) => y.quality - x.quality,
    );
    const at = hops.get(node.ieee_address) ?? null;
    const up = own.find((n) => {
      const there = hops.get(n.ieee);
      return at !== null && there !== undefined && there < at;
    });
    return {
      node,
      role: roleOf(node),
      hops: at,
      neighbours: own,
      uplink: up?.quality ?? null,
    };
  });
  points.sort(
    (x, y) =>
      ROLES.indexOf(x.role) - ROLES.indexOf(y.role) ||
      nameOf(x.node).localeCompare(nameOf(y.node)),
  );
  const counts = { coordinator: 0, router: 0, end: 0 };
  for (const point of points) counts[point.role] += 1;
  return { points, pairs, counts };
}

function pairsOf(map: NetworkMap, known: ReadonlySet<string>): Pair[] {
  const pairs = new Map<string, Pair>();
  for (const link of map.links) {
    if (link.source === link.target) continue;
    if (!known.has(link.source) || !known.has(link.target)) continue;
    const first = link.source < link.target;
    const a = first ? link.source : link.target;
    const b = first ? link.target : link.source;
    const id = `${a}~${b}`;
    const pair = pairs.get(id) ?? { id, a, b, qualities: [], quality: 0 };
    pair.qualities.push(link.link_quality);
    pair.quality = Math.min(...pair.qualities);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

function hopsFrom(
  nodes: readonly MapNode[],
  pairs: readonly Pair[],
): Map<string, number> {
  const hops = new Map<string, number>();
  const coordinator = nodes.find((node) => roleOf(node) === "coordinator");
  if (!coordinator) return hops;
  const next = new Map<string, string[]>();
  for (const { a, b } of pairs) {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  hops.set(coordinator.ieee_address, 0);
  let wave = [coordinator.ieee_address];
  for (let step = 1; wave.length > 0; step++) {
    const reached: string[] = [];
    for (const ieee of wave)
      for (const neighbour of next.get(ieee) ?? [])
        if (!hops.has(neighbour)) {
          hops.set(neighbour, step);
          reached.push(neighbour);
        }
    wave = reached;
  }
  return hops;
}

const NODE_SHAPE: Record<
  Role,
  { width: number; height: number; radius: GraphRadius }
> = {
  coordinator: { width: 224, height: 64, radius: "xl" },
  router: { width: 208, height: 56, radius: "lg" },
  end: { width: 192, height: 48, radius: "full" },
};

const LINK_LOOK: Record<
  LinkRating,
  { tone: LinkTone; weight: number; dashed: boolean }
> = {
  good: { tone: "success", weight: 3, dashed: false },
  fair: { tone: "warning", weight: 2, dashed: false },
  weak: { tone: "destructive", weight: 1.5, dashed: true },
};

export function meshGraph(
  mesh: Mesh,
  label: (point: Point) => string,
): { nodes: GraphNode<Point>[]; links: GraphLink[] } {
  const hops = new Map(
    mesh.points.map((point) => [point.node.ieee_address, point.hops]),
  );
  const nodes = mesh.points.map((point): GraphNode<Point> => ({
    id: point.node.ieee_address,
    data: point,
    label: label(point),
    ...NODE_SHAPE[point.role],
  }));
  const links = mesh.pairs.map((pair): GraphLink => {
    const from = hops.get(pair.a) ?? null;
    const to = hops.get(pair.b) ?? null;
    const across = from === null || to === null || from === to;
    const [source, target] =
      from !== null && to !== null && to < from
        ? [pair.b, pair.a]
        : [pair.a, pair.b];
    return {
      id: pair.id,
      source,
      target,
      loose: across,
      ...LINK_LOOK[linkRating(pair.quality)],
    };
  });
  return { nodes, links };
}
