import { Graph as Layout, layout } from "@dagrejs/dagre";

/** Lanes left to right, or top to bottom. */
export type GraphDirection = "LR" | "TB";

interface Box {
  id: string;
  width: number;
  height: number;
}

interface Lane {
  source: string;
  target: string;
}

export interface Point {
  x: number;
  y: number;
}

const RANK_GAP = 72;
const NODE_GAP = 12;

/** Each box's top-left corner. A lane's target goes in a lane after its source's. */
export function layoutGraph(
  boxes: readonly Box[],
  lanes: readonly Lane[],
  direction: GraphDirection,
): Map<string, Point> {
  const graph = new Layout();
  graph.setGraph({ rankdir: direction, ranksep: RANK_GAP, nodesep: NODE_GAP });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const box of boxes)
    graph.setNode(box.id, { width: box.width, height: box.height });
  for (const lane of lanes) graph.setEdge(lane.source, lane.target);
  layout(graph);
  const places = new Map<string, Point>();
  for (const box of boxes) {
    const { x, y } = graph.node(box.id);
    // dagre gives centres; React Flow places a node by its top-left corner.
    places.set(box.id, { x: x - box.width / 2, y: y - box.height / 2 });
  }
  return places;
}
