// The home screen, on both surfaces: a row per connection, each entity drawn by its
// plugin's card.
import { FocusContext, useFocusable } from "@shelter/sdk";
import { useMemo } from "react";
import { useHub } from "../core/hub";
import { homeRows, type HomeRow } from "../core/view";
import { EntityCard } from "./Slot";

/** Home's rows. Rebuilt when the entities, pages or connections change, not on state. */
export function useHomeRows(): HomeRow[] {
  const order = useHub((s) => s.order);
  const pages = useHub((s) => s.pages);
  const connections = useHub((s) => s.connections);
  return useMemo(
    () => homeRows(order, useHub.getState().entities, connections, pages),
    [order, pages, connections],
  );
}

export function Home({ rows }: { rows: HomeRow[] }) {
  return (
    <section className="view-page" data-view="home">
      {rows.map((row) => (
        <Row key={row.connection.id} row={row} />
      ))}
    </section>
  );
}

function Row({ row }: { row: HomeRow }) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    trackChildren: true,
    saveLastFocusedChild: true,
  });
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className="view-row" data-connection={row.connection.id}>
        <h2 className="view-row-title">{row.connection.name}</h2>
        <div className="view-row-items">
          {row.entities.map((id) => (
            <EntityCard key={id} entityId={id} />
          ))}
        </div>
      </div>
    </FocusContext.Provider>
  );
}
