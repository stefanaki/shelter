// Dragging a catalog entry onto the grid (docs/ui.md §8.2) with dnd-kit: pointer events, so
// mouse and pen behave alike, and an overlay that follows the pointer. The grid listens
// through `useCatalogDrop` and previews the card where it would land.
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDndMonitor,
  useDraggable,
  useSensor,
  useSensors,
  type Active,
  type DragEndEvent,
  type DragMoveEvent,
} from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import type { IconType } from "@shelter/sdk";
import { useState, type ReactNode } from "react";
import type { Offer } from "./layout";

export interface Point {
  x: number;
  y: number;
}

interface CatalogDrag {
  offer: Offer;
  name: string;
  Icon: IconType;
}

function dragOf(active: Active | null): CatalogDrag | null {
  return (active?.data.current as CatalogDrag | undefined) ?? null;
}

/** The pointer's viewport position during or at the end of a drag. */
function pointerOf(e: DragMoveEvent | DragEndEvent): Point | null {
  const start = getEventCoordinates(e.activatorEvent);
  return start && { x: start.x + e.delta.x, y: start.y + e.delta.y };
}

export function CatalogDnd({ children }: { children: ReactNode }) {
  // A short travel starts a drag, so the entry's add button still takes a click.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const [active, setActive] = useState<CatalogDrag | null>(null);
  return (
    <DndContext
      sensors={sensors}
      autoScroll={false}
      onDragStart={(e) => setActive(dragOf(e.active))}
      onDragEnd={() => setActive(null)}
      onDragCancel={() => setActive(null)}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {active && <DragChip drag={active} />}
      </DragOverlay>
    </DndContext>
  );
}

function DragChip({ drag: { offer, name, Icon } }: { drag: CatalogDrag }) {
  const [w, h] = offer.sizes.default;
  return (
    <div className="flex w-max cursor-grabbing items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg ring-1 ring-ring/40">
      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
      <span className="font-medium">{name}</span>
      <span className="font-mono text-xs text-muted-foreground">
        {w}×{h}
      </span>
    </div>
  );
}

/** Makes a catalog entry draggable. The keyboard's way in is the entry's add button. */
export function useCatalogDrag(drag: CatalogDrag, disabled: boolean) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `catalog:${drag.offer.entity}`,
    data: drag,
    disabled,
  });
  return {
    ref: setNodeRef,
    listeners: disabled ? undefined : listeners,
    isDragging,
  };
}

/** The grid's side of a drag: the offer and the pointer as it moves and where it ends. */
export function useCatalogDrop(handlers: {
  move(offer: Offer, pointer: Point): void;
  drop(offer: Offer, pointer: Point): void;
  cancel(): void;
}) {
  const on = (
    e: DragMoveEvent | DragEndEvent,
    f: (offer: Offer, pointer: Point) => void,
  ) => {
    const drag = dragOf(e.active);
    const pointer = pointerOf(e);
    if (drag && pointer) f(drag.offer, pointer);
  };
  useDndMonitor({
    onDragMove: (e) => on(e, handlers.move),
    onDragEnd: (e) => {
      on(e, handlers.drop);
      handlers.cancel();
    },
    onDragCancel: () => handlers.cancel(),
  });
}
