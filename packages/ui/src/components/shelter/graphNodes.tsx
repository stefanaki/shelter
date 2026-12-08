import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { createContext, useContext, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { FOCUS_RING } from "../../lib/utils";
import type { GraphDirection } from "./graphLayout";

export interface GraphNode<D> {
  id: string;
  data: D;
  /** Its size in px: the view draws it at that size and lays the graph out by it. */
  width: number;
  height: number;
  /** What a screen reader calls it. */
  label: string;
  /** Its corners, for the focus ring; its body takes them from `GRAPH_RADIUS`. `lg` by
   * default. */
  radius?: GraphRadius;
}

export interface GraphNodeState {
  /** Chosen: `selected`. */
  selected: boolean;
  /** Hovered or focused. */
  active: boolean;
}

const NODE_TYPE = "shelter";

interface NodeData extends Record<string, unknown> {
  draw(): ReactNode;
}

export type FlowNode = Node<NodeData, typeof NODE_TYPE>;

const HANDLES: Record<GraphDirection, [target: Position, source: Position]> = {
  LR: [Position.Left, Position.Right],
  TB: [Position.Top, Position.Bottom],
};

export const DirectionContext = createContext<GraphDirection>("LR");

/** A node's corners as classes: its focus ring and its body take them from here. */
export const GRAPH_RADIUS = {
  lg: "rounded-lg",
  xl: "rounded-xl",
  full: "rounded-full",
} as const;

export type GraphRadius = keyof typeof GRAPH_RADIUS;

/** A node's corners: its `radius`, `lg` by default. */
export function radiusOf(node: GraphNode<unknown>): GraphRadius {
  return node.radius ?? "lg";
}

// Each node carries its size, its measure and its handles. React Flow otherwise measures a
// node in the page, and a node it is handed anew loses that measure: it hides the node
// until a resize observer measures it again, which a render that lands between the two
// skips, so the node stays hidden (the system map's e2e failed now and then).
export function flowNode<D>(
  node: GraphNode<D>,
  places: ReadonlyMap<string, { x: number; y: number }>,
  direction: GraphDirection,
  draw: () => ReactNode,
): FlowNode {
  const { width, height } = node;
  const [target, source] = HANDLES[direction];
  const across = direction === "LR";
  return {
    id: node.id,
    type: NODE_TYPE,
    position: places.get(node.id) ?? { x: 0, y: 0 },
    width,
    height,
    measured: { width, height },
    handles: [
      {
        type: "target",
        position: target,
        x: across ? 0 : width / 2,
        y: across ? height / 2 : 0,
      },
      {
        type: "source",
        position: source,
        x: across ? width : width / 2,
        y: across ? height / 2 : height,
      },
    ],
    ariaLabel: node.label,
    className: cn(GRAPH_RADIUS[radiusOf(node)], FOCUS_RING),
    data: { draw },
  };
}

export function nodeIdOf(element: EventTarget | null): string | null {
  if (!(element instanceof Element)) return null;
  return element.closest<HTMLElement>(".react-flow__node")?.dataset.id ?? null;
}

function FlowNodeView({ data }: NodeProps<FlowNode>) {
  const direction = useContext(DirectionContext);
  const [target, source] = HANDLES[direction];
  return (
    <>
      <Handle type="target" position={target} isConnectable={false} />
      {data.draw()}
      <Handle type="source" position={source} isConnectable={false} />
    </>
  );
}

export const NODE_TYPES = { [NODE_TYPE]: FlowNodeView };
