// What the shell shows: home (one row per connection) and the plugins' pages (drawn by
// their UIs). Home is built here from the snapshot (plugin-ui-plan decision 10).
import type { ConnectionInfoOut, EntityOut, Page } from "@shelter/sdk";

export { text, type Text } from "@shelter/sdk";

export const HOME_ID = "home";

export interface HomeRow {
  connection: ConnectionInfoOut;
  entities: string[];
}

/** One row per connection, in the hub's order, titled with the connection's name. An
 * entity a page shows lives on that page instead. */
export function homeRows(
  order: string[],
  entities: Record<string, EntityOut>,
  connections: ConnectionInfoOut[],
  pages: Page[],
): HomeRow[] {
  const elsewhere = new Set(pages.flatMap((p) => p.entities));
  const byConnection = new Map<string, string[]>();
  for (const id of order) {
    const e = entities[id];
    if (!e || elsewhere.has(id)) continue;
    byConnection.set(e.connection, [...(byConnection.get(e.connection) ?? []), id]);
  }
  const rows: HomeRow[] = [];
  for (const connection of connections) {
    const ids = byConnection.get(connection.id);
    if (ids?.length) rows.push({ connection, entities: ids });
  }
  return rows;
}
