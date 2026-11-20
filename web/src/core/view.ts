// What the shell shows: home (one row per plugin) and the plugins' pages (drawn by their
// UIs). Home is built here from the sync (plugin-ui-plan decision 10).
import type { ConnectionOut, EntityOut, PageOut } from "@shelter/sdk";

export { text, type Text } from "@shelter/sdk";

export const HOME_ID = "home";

export interface HomeRow {
  plugin: string;
  /** The plugin's name; every connection of a plugin carries it. */
  name: string;
  entities: string[];
}

/** One row per plugin, placed by its first connection in the hub's order. Its cards follow
 * the connection order, then each connection's entity order. An entity a page shows lives
 * on that page instead. */
export function homeRows(
  order: string[],
  entities: Record<string, EntityOut>,
  connections: ConnectionOut[],
  pages: PageOut[],
): HomeRow[] {
  const elsewhere = new Set(pages.flatMap((p) => p.entities));
  const byConnection = new Map<string, string[]>();
  for (const id of order) {
    const e = entities[id];
    if (!e || elsewhere.has(id)) continue;
    byConnection.set(e.connection, [...(byConnection.get(e.connection) ?? []), id]);
  }
  const rows = new Map<string, HomeRow>();
  for (const connection of connections) {
    const ids = byConnection.get(connection.id);
    if (!ids?.length) continue;
    const row = rows.get(connection.plugin);
    if (row) row.entities.push(...ids);
    else rows.set(connection.plugin, { plugin: connection.plugin, name: connection.name, entities: [...ids] });
  }
  return [...rows.values()];
}
