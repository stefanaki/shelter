import {
  BaseEdge,
  getStraightPath,
  useInternalNode,
  type Edge,
  type EdgeProps,
  type InternalNode,
} from "@xyflow/react";

/** A link's colour: the theme's status colours, else the muted foreground. */
export type LinkTone = "success" | "warning" | "destructive" | "offline";

export interface GraphLink {
  id: string;
  source: string;
  target: string;
  /** Drawn straight between the nodes' middles, and it places no node: a link across
   * the lanes, such as two routers' in a mesh. The others run from the source's side to
   * the target's, and put the target in a lane after the source's. */
  loose?: boolean;
  tone?: LinkTone;
  /** Its stroke in px; 1.5 by default. */
  weight?: number;
  dashed?: boolean;
}

const LOOSE_TYPE = "loose";

const STROKE: Record<LinkTone, string> = {
  success: "var(--success)",
  warning: "var(--warning)",
  destructive: "var(--destructive)",
  offline: "var(--offline)",
};

export function flowEdge(link: GraphLink, lit: string | null): Edge {
  const touches = link.source === lit || link.target === lit;
  return {
    id: link.id,
    type: link.loose ? LOOSE_TYPE : undefined,
    source: link.source,
    target: link.target,
    focusable: false,
    className: lit !== null && !touches ? "shelter-graph-faded" : undefined,
    style: {
      stroke: link.tone ? STROKE[link.tone] : undefined,
      strokeWidth: link.weight ?? 1.5,
      strokeDasharray: link.dashed ? "4 4" : undefined,
    },
  };
}

function middleOf(node: InternalNode): { x: number; y: number } {
  const { x, y } = node.internals.positionAbsolute;
  return {
    x: x + (node.measured.width ?? 0) / 2,
    y: y + (node.measured.height ?? 0) / 2,
  };
}

/** A loose link: straight from one node's middle to the other's. The nodes draw over its
 * ends, so it shows between them, whichever way they lie. */
function LooseLink({ id, source, target, style }: EdgeProps) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  if (!from || !to) return null;
  const start = middleOf(from);
  const end = middleOf(to);
  const [path] = getStraightPath({
    sourceX: start.x,
    sourceY: start.y,
    targetX: end.x,
    targetY: end.y,
  });
  return <BaseEdge id={id} path={path} style={style} />;
}

export const LINK_TYPES = { [LOOSE_TYPE]: LooseLink };
