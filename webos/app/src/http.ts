// What the hub says when it refuses an HTTP request: its status, and a `ShelterError`'s
// message as the body's `detail`.

/** The hub's reason for refusing `response`, or its status when the body gives none. */
export async function refusal(response: Response): Promise<string> {
  const data: unknown = await response.json().catch(() => null);
  const detail =
    data !== null && typeof data === "object"
      ? (data as { detail?: unknown }).detail
      : undefined;
  return typeof detail === "string" ? detail : `HTTP ${response.status}`;
}
