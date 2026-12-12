import "@xyflow/react/dist/base.css";
import "./graph.css";
import {
  Background,
  Panel,
  ReactFlow,
  type Edge,
  type PanelPosition,
} from "@xyflow/react";
import {
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Refit, Zoom, type GraphFit } from "./graphControls";
import { layoutGraph, type GraphDirection } from "./graphLayout";
import { flowEdge, LINK_TYPES, type GraphLink } from "./graphLinks";
import {
  DirectionContext,
  flowNode,
  nodeIdOf,
  NODE_TYPES,
  type FlowNode,
  type GraphNode,
  type GraphNodeState,
} from "./graphNodes";
import { MD_UP, useMediaQuery } from "./media-query";

export type { GraphLink, LinkTone } from "./graphLinks";
export {
  GRAPH_RADIUS,
  radiusOf,
  type GraphNode,
  type GraphNodeState,
  type GraphRadius,
} from "./graphNodes";

interface GraphViewProps<D> {
  /** The view's accessible name. */
  label: string;
  nodes: readonly GraphNode<D>[];
  links: readonly GraphLink[];
  direction?: GraphDirection;
  /** Draws a node's body, which fills its size. */
  view(node: GraphNode<D>, state: GraphNodeState): ReactNode;
  /** The chosen node's id: its links stand out. */
  selected?: string | null;
  /** A click on a node, or Enter or Space on it. */
  onNodeClick?(node: GraphNode<D>): void;
  onPaneClick?(): void;
  /** What a phone shows first, at a size it can read: the graph's middle (by default), or
   * its start, the first node near the edge its lanes leave from (the left, or the top top
   * to bottom), with the lanes after it filling the view (a mesh's coordinator). */
  phoneFit?: "middle" | "start";
  /** What shows at the top right while a node is hovered or focused: its facts. */
  info?(node: GraphNode<D>): ReactNode;
  /** `GraphPanel`s over the view. */
  children?: ReactNode;
}

// Close to the view's edges, and a little larger than life for a small graph, so it fills
// the view rather than sitting small in its middle.
const FIT_WIDE: GraphFit = {
  kind: "graph",
  options: { maxZoom: 1.25, padding: 0.04 },
};
// A phone cannot fit a large graph at a size it can read: it shows a part, and pans.
const FIT_PHONE_MIDDLE: GraphFit = {
  kind: "graph",
  options: { minZoom: 0.7, maxZoom: 1 },
};
const PHONE_START_ZOOM = 0.85;

export function GraphView<D>({
  label,
  nodes,
  links,
  direction = "LR",
  view,
  selected = null,
  onNodeClick,
  onPaneClick,
  phoneFit = "middle",
  info,
  children,
}: GraphViewProps<D>) {
  const wide = useMediaQuery(MD_UP);
  const [active, setActive] = useState<string | null>(null);
  // Set once the person pans or zooms: the view then stays where they put it.
  const moved = useRef(false);
  const byId = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const places = useMemo(
    () =>
      layoutGraph(
        nodes,
        links.filter((link) => !link.loose),
        direction,
      ),
    [nodes, links, direction],
  );
  const first = nodes[0] ?? null;
  const start = first === null ? undefined : places.get(first.id);
  const fit = useMemo((): GraphFit => {
    if (wide) return FIT_WIDE;
    if (phoneFit === "middle" || first === null || start === undefined)
      return FIT_PHONE_MIDDLE;
    return {
      kind: "start",
      place: start,
      width: first.width,
      height: first.height,
      direction,
      zoom: PHONE_START_ZOOM,
    };
  }, [wide, phoneFit, first, start, direction]);
  const flowNodes = useMemo(
    () =>
      nodes.map((node) => {
        const state = {
          selected: node.id === selected,
          active: node.id === active,
        };
        return flowNode(node, places, direction, () => view(node, state));
      }),
    [nodes, places, direction, view, selected, active],
  );
  const lit = active ?? selected;
  const shown = active === null ? undefined : byId.get(active);
  const flowEdges = useMemo(
    () => links.map((link) => flowEdge(link, lit)),
    [links, lit],
  );
  const shape = nodes.map((node) => node.id).join("\n");

  const open = (id: string | null) => {
    const node = id === null ? undefined : byId.get(id);
    if (node) onNodeClick?.(node);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const id = nodeIdOf(event.target);
    if (id === null) return;
    event.preventDefault();
    open(id);
  };
  const focus = (event: FocusEvent<HTMLDivElement>) =>
    setActive(nodeIdOf(event.target));
  const blur = (event: FocusEvent<HTMLDivElement>) => {
    if (nodeIdOf(event.relatedTarget) === null) setActive(null);
  };

  return (
    <DirectionContext value={direction}>
      <div
        role="group"
        aria-label={label}
        className="shelter-graph relative min-h-0 flex-1"
        onKeyDown={keyDown}
        onFocus={focus}
        onBlur={blur}
      >
        <ReactFlow<FlowNode, Edge>
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={NODE_TYPES}
          edgeTypes={LINK_TYPES}
          onNodeClick={(_, node) => open(node.id)}
          onNodeMouseEnter={(_, node) => setActive(node.id)}
          onNodeMouseLeave={() => setActive(null)}
          onPaneClick={onPaneClick}
          onMoveStart={(event) => {
            // A move the code makes (a fit) has no event.
            if (event) moved.current = true;
          }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView={fit.kind === "graph"}
          fitViewOptions={fit.kind === "graph" ? fit.options : undefined}
          minZoom={0.1}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} />
          <Refit shape={shape} fit={fit} moved={moved} />
          <Panel position="bottom-left">
            <Zoom fit={fit} moved={moved} />
          </Panel>
          {/* A phone has no hover, and the panel would cover its small view: a tap opens
              the node. */}
          {info && shown && wide ? (
            <Panel position="top-right" className="pointer-events-none">
              {info(shown)}
            </Panel>
          ) : null}
          {children}
        </ReactFlow>
      </div>
    </DirectionContext>
  );
}

/** A panel over the graph, at one of its corners or edges. */
export function GraphPanel({
  position,
  children,
}: {
  position: PanelPosition;
  children?: ReactNode;
}) {
  return <Panel position={position}>{children}</Panel>;
}
