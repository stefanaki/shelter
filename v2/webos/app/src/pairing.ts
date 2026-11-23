// Pairing from the TV's side (architecture §5.5): get a code, show it, poll until an owner
// approves. The request survives a reload (it lives 10 minutes on the hub).
import type { PairCheck, PairCheckOut, PairStart, PairStartOut } from "./api.gen";

const KEY = "shelter.pairing";

/** A failed request: `status` 0 when the hub could not be reached. */
export class PairingFailed extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PairingFailed";
  }
}

// A request may hang while the TV sleeps; the poll goes on only once it ends.
const TIMEOUT_MS = 10_000;

async function post<T>(path: string, body: PairStart | PairCheck): Promise<T> {
  // AbortSignal.timeout is newer than Chromium 87.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    data = await res.json().catch(() => null);
  } catch (err) {
    throw new PairingFailed(0, err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new PairingFailed(res.status, messageOf(data) ?? `HTTP ${res.status}`);
  return data as T;
}

// Hub errors are {"error": {code, message}}.
function messageOf(data: unknown): string | null {
  const error = (data as { error?: { message?: unknown } } | null)?.error;
  return typeof error?.message === "string" ? error.message : null;
}

export function storedRequest(now = Date.now() / 1000): PairStartOut | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const req = JSON.parse(raw) as PairStartOut;
    return req.expires_at > now + 5 ? req : null;
  } catch {
    return null;
  }
}

function store(req: PairStartOut | null): void {
  try {
    if (req) localStorage.setItem(KEY, JSON.stringify(req));
    else localStorage.removeItem(KEY);
  } catch {
    /* not remembered across reloads */
  }
}

export async function startPairing(name: string): Promise<PairStartOut> {
  const req = await post<PairStartOut>("/api/pair", { name });
  store(req);
  return req;
}

export async function checkPairing(req: PairStartOut): Promise<PairCheckOut> {
  const res = await post<PairCheckOut>("/api/pair/check", { request_id: req.request_id, secret: req.secret });
  if (res.status !== "pending") store(null);
  return res;
}

export function forgetPairing(): void {
  store(null);
}

/** Where an owner approves this request: the hub's public URL, or this page's origin. */
export function approveUrl(req: PairStartOut, origin = location.origin): string {
  return req.approve_url ?? `${origin}/#/approve/${req.code}`;
}

/** The name the owner sees in the request. */
export function deviceName(ua = navigator.userAgent): string {
  return /Web0S|webOS/i.test(ua) ? "LG TV" : "TV app";
}
