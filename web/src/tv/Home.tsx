// The TV's home (docs/ui.md §8.4): a shelf per plugin in the hub's order, each a row of
// tiles at their type's default size. OK on a tile opens its detail.
import { FocusContext, setFocus, useFocusable } from "@noriginmedia/norigin-spatial-navigation";
import { FocusOffContext, ScrollArea, ScrollBar, type PluginUi } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useHub } from "../core/hub";
import { homeRows, type HomeRow } from "../core/view";
import { CardFrame } from "../host/CardFrame";
import { useDetail } from "../host/Detail";
import { usePluginUis } from "../host/loader";
import { defaultSize } from "../host/Slot";

export const tileKey = (entity: string) => `tile-${entity}`;

/** Home's rows. Rebuilt when the entities, pages or connections change, not on state. */
function useHomeRows(): HomeRow[] {
  const order = useHub((s) => s.order);
  const pages = useHub((s) => s.pages);
  const connections = useHub((s) => s.connections);
  return useMemo(() => homeRows(order, useHub.getState().entities, connections, pages), [order, pages, connections]);
}

/** A shelf per plugin, focusing the first tile when it first appears. */
export function Home() {
  const t = useHub((s) => s.t);
  const rows = useHomeRows();
  const plugins = useMemo(() => rows.map((r) => r.plugin), [rows]);
  const uis = usePluginUis(plugins);
  const first = rows[0]?.entities[0];
  const focused = useRef(false);
  useEffect(() => {
    if (!first || focused.current) return;
    focused.current = true;
    // Wait a frame so the tiles have registered.
    const id = requestAnimationFrame(() => setFocus(tileKey(first)));
    return () => cancelAnimationFrame(id);
  }, [first]);
  if (rows.length === 0) return <p className="p-6 text-center text-muted-foreground">{t("home.empty")}</p>;
  return (
    <div className="flex flex-col gap-6" data-view="home">
      {rows.map((row) => {
        const loaded = uis[row.plugin];
        return (
          <Shelf key={row.plugin} title={row.name} plugin={row.plugin}>
            {row.entities.map((id) => (
              <Tile key={id} id={id} ui={loaded?.status === "ready" ? loaded.ui : null} />
            ))}
          </Shelf>
        );
      })}
    </div>
  );
}

function Shelf({ title, plugin, children }: { title: string; plugin: string; children: ReactNode }) {
  const { ref, focusKey } = useFocusable<object, HTMLElement>({ trackChildren: true, saveLastFocusedChild: true });
  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={ref} className="flex min-w-0 flex-col gap-3" data-shelf={plugin}>
        <h2 className="text-lg font-semibold">{title}</h2>
        <ScrollArea>
          {/* Room for the focused tile's ring and lift. */}
          <div className="flex gap-4 p-3 pb-5">{children}</div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </section>
    </FocusContext.Provider>
  );
}

const REM_PER_CELL = 5;
const REM_GAP = 1;
const span = (cells: number) => cells * REM_PER_CELL + (cells - 1) * REM_GAP;

/** A plugin's card at its type's default size. OK opens its detail; its own controls are
 * in the detail, so nothing inside takes the remote's focus. */
function Tile({ id, ui }: { id: string; ui: PluginUi | null }) {
  const entity = useHub((s) => s.entities[id]);
  const open = useDetail((s) => s.open);
  const { ref, focused } = useFocusable<object, HTMLDivElement>({
    focusKey: tileKey(id),
    onEnterPress: () => open(id),
    onFocus: ({ node }) => node?.scrollIntoView?.({ block: "nearest", inline: "nearest" }),
  });
  if (!entity) return null;
  const size = defaultSize(ui, entity);
  return (
    <div
      ref={ref}
      data-tile={id}
      data-focused={focused || undefined}
      className={cn(
        "shrink-0 rounded-xl transition-transform",
        focused && "scale-104 ring-2 ring-ring ring-offset-2 ring-offset-background",
      )}
      // The tile's size in grid cells, as the dashboard draws it.
      style={{ width: `${span(size.w)}rem`, height: `${span(size.h)}rem` }}
      onClick={() => open(id)}
    >
      <FocusOffContext.Provider value>
        <CardFrame entity={entity} ui={ui} size={size} />
      </FocusOffContext.Provider>
    </div>
  );
}

