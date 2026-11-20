// The dashboard (docs/ui.md §8.2): entity cards on a grid the person arranges. Outside edit
// mode nothing moves, so touch scrolling and taps are safe.
import { EmptyState, IconButton, LoadingState, type CardSize } from "@shelter/sdk";
import { Check, Pencil, Plus } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { GridLayout, useContainerWidth, type Layout, type LayoutItem } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { useHub } from "../core/hub";
import { CardFrame, MissingCard } from "../host/CardFrame";
import { breakpointFor, clampSize, COLUMNS, layoutFor, splitMissing, type Item, type Offer } from "./layout";
import { useOffers } from "./offers";
import { useDashboard } from "./store";

const ROW_REM = 5;
const GAP_REM = 1;

function remPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export function Dashboard() {
  const { ready, offers, uis } = useOffers();
  const open = useDashboard((s) => s.open);
  const dashboard = useDashboard((s) => s.dashboard);
  useEffect(() => {
    if (ready) open(offers);
  }, [ready, offers, open]);
  if (!ready || !dashboard) return <LoadingState />;
  return <Grid offers={offers} uis={uis} />;
}

function Grid({ offers, uis }: { offers: Offer[]; uis: ReturnType<typeof useOffers>["uis"] }) {
  const t = useHub((s) => s.t);
  const { dashboard, editing, setBreakpoint, setItems, add, remove } = useDashboard(
    useShallow((s) => ({ dashboard: s.dashboard, editing: s.editing, setBreakpoint: s.setBreakpoint, setItems: s.setItems, add: s.add, remove: s.remove })),
  );
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  // This render's breakpoint; the store follows it for the catalog's add and remove.
  const breakpoint = breakpointFor(width);
  useEffect(() => setBreakpoint(breakpoint), [breakpoint, setBreakpoint]);
  const columns = COLUMNS[breakpoint];
  const sizes = useMemo(() => new Map(offers.map((o) => [o.entity, o.sizes])), [offers]);
  const items = dashboard ? layoutFor(dashboard, breakpoint, offers) : [];
  const { present, missing } = splitMissing(items, offers);
  const shown = editing ? items : present;
  const rem = remPx();

  const layout: Layout = shown.map((it) => {
    const bounds = sizes.get(it.entity);
    const { w, h } = bounds ? clampSize(it.w, it.h, bounds, columns) : { w: Math.min(it.w, columns), h: it.h };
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

  /** The grid's items, plus the missing ones it does not draw (their places are kept). */
  const commit = (next: Layout) => {
    const moved: Item[] = next
      .filter((l) => sizes.has(l.i) || missing.some((m) => m.entity === l.i))
      .map((l) => ({ entity: l.i, x: l.x, y: l.y, w: l.w, h: l.h }));
    const drawn = new Set(moved.map((m) => m.entity));
    setItems([...moved, ...items.filter((it) => !drawn.has(it.entity))]);
  };

  if (shown.length === 0 && !editing) return <EmptyState title={t("dashboard.empty")} />;
  return (
    <div ref={containerRef} className="w-full min-w-0" data-breakpoint={breakpoint}>
      {!mounted ? null : (
        <GridLayout
          width={width}
          layout={layout}
          gridConfig={{
            cols: columns,
            rowHeight: ROW_REM * rem,
            margin: [GAP_REM * rem, GAP_REM * rem],
            containerPadding: [0, 0],
          }}
          // A button in the handle (remove) does not start a drag.
          dragConfig={{ enabled: editing, handle: "[data-drag-handle]", cancel: "button", bounded: false }}
          resizeConfig={{ enabled: editing, handles: ["se"] }}
          dropConfig={{
            enabled: editing,
            defaultItem: { w: 2, h: 2 },
            onDragOver: () => {
              const o = useDashboard.getState().dragging;
              if (!o) return false;
              const { w, h } = clampSize(o.sizes.default[0], o.sizes.default[1], o.sizes, columns);
              return { w, h };
            },
          }}
          onLayoutChange={(next) => editing && commit(next)}
          onDrop={(_, item: LayoutItem | undefined) => {
            const o = useDashboard.getState().dragging;
            useDashboard.getState().setDragging(null);
            if (o && item) add(o, offers, { x: item.x, y: item.y });
          }}
        >
          {shown.map((it) => {
            const l = layout.find((x) => x.i === it.entity)!;
            return (
              <div key={it.entity} className="min-w-0">
                <GridCard
                  id={it.entity}
                  offered={sizes.has(it.entity)}
                  uis={uis}
                  size={{ w: l.w, h: l.h }}
                  editing={editing}
                  onRemove={() => remove(it.entity, offers)}
                />
              </div>
            );
          })}
        </GridLayout>
      )}
    </div>
  );
}

/** One cell: the entity's framed card, or a placeholder where a missing one was. It reads
 * only its own entity, so a state update redraws one card. */
function GridCard({
  id,
  offered,
  uis,
  size,
  editing,
  onRemove,
}: {
  id: string;
  offered: boolean;
  uis: ReturnType<typeof useOffers>["uis"];
  size: CardSize;
  editing: boolean;
  onRemove(): void;
}) {
  const entity = useHub((s) => s.entities[id]);
  if (!entity || !offered) return <MissingCard entity={id} onRemove={onRemove} />;
  return <CardFrame entity={entity} ui={uis[entity.plugin] ?? null} size={size} editing={editing} onRemove={onRemove} />;
}

/** The header's buttons on the dashboard: edit, then add (phone) and done. */
export function DashboardActions() {
  const t = useHub((s) => s.t);
  const { editing, edit, done, setCatalogOpen } = useDashboard();
  const { offers } = useOffers();
  if (!editing) return <IconButton icon={Pencil} label={t("dashboard.edit")} onClick={edit} />;
  return (
    <>
      <span className="md:hidden">
        <IconButton icon={Plus} label={t("dashboard.add")} onClick={() => setCatalogOpen(true)} />
      </span>
      <IconButton icon={Check} variant="secondary" label={t("dashboard.done")} onClick={() => done(offers)} />
    </>
  );
}
