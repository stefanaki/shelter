/** The URL of a connection's route: `/c/<connection>/<path>`, each
 * segment of `path` encoded, with `params` as its query. */
export function routeUrl(
  connection: string,
  path: string,
  params: Record<string, string | number> = {},
): string {
  if (
    !connection ||
    connection === "." ||
    connection === ".." ||
    connection.includes("/") ||
    connection.includes("\\") ||
    connection.includes("\0")
  ) {
    throw new Error(`invalid route connection: ${connection}`);
  }
  const parts = path.replace(/^\/+/, "").split("/");
  for (const part of parts) {
    if (
      part === "." ||
      part === ".." ||
      part.includes("\\") ||
      part.includes("\0")
    ) {
      throw new Error(`invalid route path segment: ${part}`);
    }
  }
  const segments = parts.map(encodeURIComponent).join("/");
  const query = new URLSearchParams(
    Object.entries(params).map(([name, value]) => [name, String(value)]),
  ).toString();
  const url = `/c/${encodeURIComponent(connection)}/${segments}`;
  return query ? `${url}?${query}` : url;
}
