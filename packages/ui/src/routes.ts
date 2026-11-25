/** The URL of a connection's route (architecture §4.5): `/c/<connection>/<path>`, each
 * segment of `path` encoded, with `params` as its query. */
export function routeUrl(
  connection: string,
  path: string,
  params: Record<string, string | number> = {},
): string {
  const segments = path.split("/").map(encodeURIComponent).join("/");
  const query = new URLSearchParams(
    Object.entries(params).map(([name, value]) => [name, String(value)]),
  ).toString();
  const url = `/c/${encodeURIComponent(connection)}/${segments}`;
  return query ? `${url}?${query}` : url;
}
