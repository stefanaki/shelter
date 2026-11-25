// The dashboard (docs/ui.md §8.2): entity cards on a grid the person arranges. Outside edit
// mode nothing moves, so touch scrolling and taps are safe.
import {
  EmptyState,
  IconButton,
  LoadingState,
  useMediaQuery,
  type CardSize,
} from "@shelter/sdk";
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  PencilSimpleIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { GridLayout, useContainerWidth, type Layout } from "react-grid-layout";
import { GridBackground } from "react-grid-layout/extras";
import "react-grid-layout/css/styles.css";
import "./grid.css";
import { useHub } from "../core/hub";
import { CardFrame, MissingCard } from "../host/CardFrame";
import { useCatalogDrop, type Point } from "./drag";
import { cellAt, DROP_ID, withDrop } from "./drop";
import { arrangeByKey } from "./keys";
import {
  breakpointFor,
  clampSize,
  COLUMNS,
  layoutFor,
  splitMissing,
  type Item,
  type Offer,
} from "./layout";
import { useOffers } from "./offers";
import { useDashboard } from "./store";

const ROW_REM = 5;
const GAP_REM = 1;
/** Empty rows drawn below the cards while editing, to drop or drag into. */
const SPARE_ROWS = 2;

function remPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export function Dashboard() {
  const { ready, offers } = useOffers();
  const open = useDashboard((s) => s.open);
  const dashboard = useDashboard((s) => s.dashboard);
  useEffect(() => {
    if (ready) open(offers);
  }, [ready, offers, open]);
  if (!ready || !dashboard) return <LoadingState />;
  return <Grid offers={offers} />;
}

/** A catalog entry over the grid, and the cell it would land on. */
interface Drop {
  offer: Offer;
  x: number;
  y: number;
  w: number;
  h: number;
}

function Grid({ offers }: { offers: Offer[] }) {
  const t = useHub((s) => s.t);
  const { dashboard, editing, setBreakpoint, setItems, remove } = useDashboard(
    useShallow((s) => ({
      dashboard: s.dashboard,
      editing: s.editing,
      setBreakpoint: s.setBreakpoint,
      setItems: s.setItems,
      remove: s.remove,
    })),
  );
  const { width, containerRef, mounted } = useContainerWidth({
    measureBeforeMount: true,
  });
  // A mouse or pen drags a card from anywhere on it; a finger only by its header, so the
  // page still scrolls under the cards.
  const finePointer = useMediaQuery("(pointer: fine)");
  // This render's breakpoint; the store follows it for the catalog's add and remove.
  const breakpoint = breakpointFor(width);
  useEffect(() => setBreakpoint(breakpoint), [breakpoint, setBreakpoint]);
  const columns = COLUMNS[breakpoint];
  const sizes = useMemo(
    () => new Map(offers.map((o) => [o.entity, o.sizes])),
    [offers],
  );
  const items = dashboard ? layoutFor(dashboard, breakpoint, offers) : [];
  const { present, missing } = splitMissing(items, offers);
  const shown = editing ? items : present;
  const rem = remPx();
  const rowHeight = ROW_REM * rem;
  const margin = GAP_REM * rem;
  const [drop, setDrop] = useState<Drop | null>(null);
  const keysHint = useId();

  const placed: Layout = shown.map((it) => {
    const bounds = sizes.get(it.entity);
    const { w, h } = bounds
      ? clampSize(it.w, it.h, bounds, columns)
      : { w: Math.min(it.w, columns), h: it.h };
    return {
      i: it.entity,
      x: Math.min(it.x, columns - w),
      y: it.y,
      w,
      h,
      ...(bounds && {
        minW: Math.min(bounds.min[0], columns),
        minH: bounds.min[1],
        maxW: Math.min(bounds.max[0], columns),
        maxH: bounds.max[1],
      }),
    };
  });
  // While a catalog entry is over the grid, the other cards make room as for a move.
  const layout = drop
    ? withDrop(placed, drop.x, drop.y, drop.w, drop.h, columns)
    : placed;

  /** The grid's items, plus the missing ones it does not draw (their places are kept). */
  const commit = (next: Layout) => {
    const moved: Item[] = next
      .filter((l) => sizes.has(l.i) || missing.some((m) => m.entity === l.i))
      .map((l) => ({ entity: l.i, x: l.x, y: l.y, w: l.w, h: l.h }));
    const drawn = new Set(moved.map((m) => m.entity));
    setItems([...moved, ...items.filter((it) => !drawn.has(it.entity))]);
  };

  /** Where `offer` would land with the pointer at `pointer`; null off the grid. */
  const dropAt = (offer: Offer, pointer: Point): Drop | null => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (
      !rect ||
      pointer.x < rect.left ||
      pointer.x > rect.right ||
      pointer.y < rect.top
    )
      return null;
    const { w, h } = clampSize(
      offer.sizes.default[0],
      offer.sizes.default[1],
      offer.sizes,
      columns,
    );
    const geometry = {
      left: rect.left,
      top: rect.top,
      width,
      cols: columns,
      rowHeight,
      margin,
    };
    return { offer, ...cellAt(geometry, pointer.x, pointer.y, w, h), w, h };
  };
  useCatalogDrop({
    move: (offer, pointer) => {
      const next = dropAt(offer, pointer);
      setDrop((d) =>
        d && next && d.offer === next.offer && d.x === next.x && d.y === next.y
          ? d
          : next,
      );
    },
    // The same layout the preview showed, with the entity in the placeholder's place.
    drop: (offer, pointer) => {
      const d = dropAt(offer, pointer);
      if (d)
        commit(
          withDrop(placed, d.x, d.y, d.w, d.h, columns).map((l) =>
            l.i === DROP_ID ? { ...l, i: offer.entity } : l,
          ),
        );
    },
    cancel: () => setDrop(null),
  });

  /** Arrow keys on a focused card move it; with Shift they resize it. */
  const onKey = (id: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const next = arrangeByKey(layout, id, e.key, e.shiftKey, columns);
    if (!next) return;
    e.preventDefault();
    commit(next);
    // Keep the card in view once the grid's 200ms move transition ends.
    const card = e.currentTarget;
    setTimeout(() => card.scrollIntoView({ block: "nearest" }), 220);
  };

  if (shown.length === 0 && !editing)
    return <EmptyState title={t("dashboard.empty")} />;
  const rows = layout.reduce((b, l) => Math.max(b, l.y + l.h), 0) + SPARE_ROWS;
  return (
    <div
      ref={containerRef}
      className="relative w-full min-w-0"
      style={
        editing
          ? { minHeight: rows * (rowHeight + margin) - margin }
          : undefined
      }
      data-breakpoint={breakpoint}
    >
      {editing && (
        <p id={keysHint} className="sr-only">
          {t("dashboard.keys")}
        </p>
      )}
      {!mounted ? null : (
        <>
          {editing && (
            <GridBackground
              className="dashboard-cells"
              width={width}
              cols={columns}
              rowHeight={rowHeight}
              margin={[margin, margin]}
              containerPadding={[0, 0]}
              rows={rows}
              borderRadius={12}
            />
          )}
          <GridLayout
            width={width}
            layout={layout}
            gridConfig={{
              cols: columns,
              rowHeight,
              margin: [margin, margin],
              containerPadding: [0, 0],
            }}
            // A button on the card (remove) does not start a drag.
            dragConfig={{
              enabled: editing,
              handle: "[data-drag-handle], [data-drag-area]",
              cancel: "button",
              bounded: false,
              threshold: 4,
            }}
            resizeConfig={{ enabled: editing, handles: ["se"] }}
            // Only a person's gesture commits (drag, resize, drop, keys): the grid follows the
            // `layout` prop, and committing its own echoes back can loop between two layouts.
            onDragStop={(next) => commit(next)}
            onResizeStop={(next) => commit(next)}
          >
            {shown.map((it) => {
              const l = layout.find((x) => x.i === it.entity)!;
              return (
                <div
                  key={it.entity}
                  className="min-w-0 rounded-xl outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  tabIndex={editing ? 0 : undefined}
                  aria-describedby={editing ? keysHint : undefined}
                  onKeyDown={editing ? onKey(it.entity) : undefined}
                >
                  <GridCard
                    id={it.entity}
                    offered={sizes.has(it.entity)}
                    size={{ w: l.w, h: l.h }}
                    editing={editing}
                    dragAnywhere={finePointer}
                    onRemove={() => remove(it.entity, offers)}
                  />
                </div>
              );
            })}
            {drop && (
              <div key={DROP_ID} className="dashboard-drop" aria-hidden />
            )}
          </GridLayout>
        </>
      )}
    </div>
  );
}

/** One cell: the entity's framed card, or a placeholder where a missing one was. It reads
 * only its own entity, so a state update redraws one card. */
function GridCard({
  id,
  offered,
  size,
  editing,
  dragAnywhere,
  onRemove,
}: {
  id: string;
  offered: boolean;
  size: CardSize;
  editing: boolean;
  dragAnywhere: boolean;
  onRemove(): void;
}) {
  const entity = useHub((s) => s.entities[id]);
  if (!entity || !offered)
    return <MissingCard entity={id} onRemove={onRemove} />;
  return (
    <CardFrame
      entity={entity}
      size={size}
      editing={editing}
      dragAnywhere={dragAnywhere}
      onRemove={onRemove}
    />
  );
}

/** The header's buttons on the dashboard: edit, then reset, add (phone) and done. */
export function DashboardActions() {
  const t = useHub((s) => s.t);
  const { editing, edit, done, reset, setItems, setCatalogOpen } =
    useDashboard();
  const { offers } = useOffers();
  if (!editing)
    return (
      <IconButton
        icon={PencilSimpleIcon}
        label={t("dashboard.edit")}
        onClick={edit}
      />
    );
  const onReset = () => {
    const before = reset(offers);
    toast(t("dashboard.resetDone"), {
      duration: 10_000,
      action: { label: t("dashboard.undo"), onClick: () => setItems(before) },
    });
  };
  return (
    <>
      <IconButton
        icon={ArrowCounterClockwiseIcon}
        label={t("dashboard.reset")}
        onClick={onReset}
      />
      <span className="md:hidden">
        <IconButton
          icon={PlusIcon}
          label={t("dashboard.add")}
          onClick={() => setCatalogOpen(true)}
        />
      </span>
      <IconButton
        icon={CheckIcon}
        variant="secondary"
        label={t("dashboard.done")}
        onClick={() => done(offers)}
      />
    </>
  );
}
