import {
  CornersOutIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
} from "@phosphor-icons/react";
import {
  useReactFlow,
  useStore,
  type FitViewOptions,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useEffect, type RefObject } from "react";
import { useSdkT } from "../../i18n";
import type { GraphDirection, Point } from "./graphLayout";
import { IconButton } from "./IconButton";

/** Where a fit puts the view: around the graph, or at a zoom with one node near the edge
 * its lanes leave from, so the lanes after it fill the view. */
export type GraphFit =
  | { kind: "graph"; options: FitViewOptions }
  | {
      kind: "start";
      place: Point;
      width: number;
      height: number;
      direction: GraphDirection;
      zoom: number;
    };

// As far from the view's edge as a phone's page gutter.
const START_MARGIN = 16;

interface ViewSize {
  width: number;
  height: number;
}

function fitTo(flow: ReactFlowInstance, fit: GraphFit, view: ViewSize) {
  if (fit.kind === "graph") return flow.fitView(fit.options);
  const { place, width, height, direction, zoom } = fit;
  const across = direction === "LR";
  // The view draws a point at `point * zoom + viewport`.
  const x = across
    ? START_MARGIN - place.x * zoom
    : view.width / 2 - (place.x + width / 2) * zoom;
  const y = across
    ? view.height / 2 - (place.y + height / 2) * zoom
    : START_MARGIN - place.y * zoom;
  return flow.setViewport({ x, y, zoom });
}

interface FitProps {
  fit: GraphFit;
  moved: RefObject<boolean>;
}

function useViewSize(): ViewSize {
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  return { width, height };
}

/** Fits the view again when nodes come or go, the fit changes (a phone turned wide) or the
 * view's size does, until the person has moved it. */
export function Refit({ shape, fit, moved }: FitProps & { shape: string }) {
  const flow = useReactFlow();
  const { width, height } = useViewSize();
  useEffect(() => {
    if (!moved.current) void fitTo(flow, fit, { width, height });
  }, [shape, fit, flow, moved, width, height]);
  return null;
}

export function Zoom({ fit, moved }: FitProps) {
  const t = useSdkT();
  const flow = useReactFlow();
  const view = useViewSize();
  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <IconButton
        icon={MagnifyingGlassPlusIcon}
        label={t("graph.zoomIn")}
        onClick={() => {
          moved.current = true;
          void flow.zoomIn();
        }}
      />
      <IconButton
        icon={MagnifyingGlassMinusIcon}
        label={t("graph.zoomOut")}
        onClick={() => {
          moved.current = true;
          void flow.zoomOut();
        }}
      />
      <IconButton
        icon={CornersOutIcon}
        label={t("graph.fit")}
        onClick={() => {
          moved.current = false;
          void fitTo(flow, fit, view);
        }}
      />
    </div>
  );
}
