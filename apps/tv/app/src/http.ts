export async function refusal(response: Response): Promise<string> {
  const data: unknown = await response.json().catch(() => null);
  const detail =
    data !== null && typeof data === "object"
      ? (data as { detail?: unknown }).detail
      : undefined;
  return typeof detail === "string" ? detail : `HTTP ${response.status}`;
}
