// What the shell shows: home (one row per plugin) and the plugins' pages (drawn by their
// UIs), from what the hub sent.
import {
  text,
  type ConnectionOut,
  type Locale,
  type PageOut,
  type Role,
} from "@shelter/sdk";
import type { Translate } from "./i18n";

export interface HomeRow {
  plugin: string;
  /** The name of the plugin's first connection. */
  name: string;
  entities: string[];
}

/** One row per plugin, placed by its first connection in the hub's order. Its cards follow
 * the connection order, then each connection's entity order. */
export function homeRows(
  order: string[],
  entities: Record<string, { connection: string }>,
  connections: ConnectionOut[],
): HomeRow[] {
  const byConnection = new Map<string, string[]>();
  for (const id of order) {
    const e = entities[id];
    if (!e) continue;
    byConnection.set(e.connection, [
      ...(byConnection.get(e.connection) ?? []),
      id,
    ]);
  }
  const rows = new Map<string, HomeRow>();
  for (const connection of connections) {
    const ids = byConnection.get(connection.id);
    if (!ids?.length) continue;
    const row = rows.get(connection.plugin);
    if (row) row.entities.push(...ids);
    else
      rows.set(connection.plugin, {
        plugin: connection.plugin,
        name: connection.name,
        entities: [...ids],
      });
  }
  return [...rows.values()];
}

/** A plugin page as the shell lists it: one of its manifest's pages, for one connection. */
export interface ShownPage {
  /** `<connection>.<page>`: the page's id in the shell's routes. */
  id: string;
  connection: string;
  plugin: string;
  page: PageOut;
  /** The connection's name when another connection of the plugin shows the page too; else
   * null. */
  of: string | null;
}

export function pageId(connection: string, page: string): string {
  return `${connection}.${page}`;
}

/** The pages this client sees, in the hub's order: each page of a plugin's manifest once
 * for each of its connections that runs. A guest sees only the pages marked `guests`. */
export function shownPages(
  connections: ConnectionOut[],
  role: Role | null,
): ShownPage[] {
  const running = connections.filter((c) => c.status === "running");
  const perPlugin = new Map<string, number>();
  for (const c of running)
    perPlugin.set(c.plugin, (perPlugin.get(c.plugin) ?? 0) + 1);
  return running.flatMap((c) =>
    (c.ui?.pages ?? [])
      .filter((page) => role === "owner" || page.guests)
      .map((page) => ({
        id: pageId(c.id, page.id),
        connection: c.id,
        plugin: c.plugin,
        page,
        of: (perPlugin.get(c.plugin) ?? 0) > 1 ? c.name : null,
      })),
  );
}

/** A page's title in `locale`, with its connection's name when it needs one. */
export function pageTitle(
  shown: ShownPage,
  locale: Locale,
  t: Translate,
): string {
  const title = text(shown.page.title, locale);
  return shown.of === null
    ? title
    : t("page.of", { page: title, connection: shown.of });
}
