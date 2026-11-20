// REST client. Auth is the HttpOnly cookie set when pairing finished; same origin only.
import type { ActionResultOut, HubInfo } from "./api.gen";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err; // the caller's own AbortError, as fetch gave it
    throw new ApiFailure(0, "network", String(err));
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const { code, message } = errorOf(data, res.status);
    throw new ApiFailure(res.status, code, message);
  }
  return data as T;
}

// Hub errors are {"error": {code, message}}; framework errors are {"detail": ...}.
function errorOf(data: unknown, status: number): { code: string; message: string } {
  if (data && typeof data === "object") {
    const d = data as { error?: { code?: string; message?: string }; detail?: unknown };
    if (d.error?.code) return { code: d.error.code, message: d.error.message ?? d.error.code };
    if (typeof d.detail === "string") return { code: `http_${status}`, message: d.detail };
  }
  return { code: `http_${status}`, message: `HTTP ${status}` };
}

export const http = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown = {}, signal?: AbortSignal) => request<T>("POST", path, body, signal),
  put: <T>(path: string, body: unknown = {}) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown = {}) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

export const info = () => http.get<HubInfo>("/api/info");

export const callAction = (action: string, args: Record<string, unknown>, confirmed = false) =>
  http.post<ActionResultOut>(`/api/actions/${encodeURIComponent(action)}`, { args, confirmed });
