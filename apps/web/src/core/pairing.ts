import type { PairCheckOut, PairStartOut } from "@shelter/sdk";
import { http } from "@shelter/sdk";

const KEY = "shelter.pairing";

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
  const req = await http.post<PairStartOut>("/api/pair", { name });
  store(req);
  return req;
}

export async function checkPairing(req: PairStartOut): Promise<PairCheckOut> {
  const res = await http.post<PairCheckOut>("/api/pair/check", {
    request_id: req.request_id,
    secret: req.secret,
  });
  if (res.status !== "pending") store(null);
  return res;
}

export function forgetPairing(): void {
  store(null);
}

export function approveUrl(
  req: PairStartOut,
  origin = location.origin,
): string {
  return req.approve_url ?? `${origin}/#/approve/${req.code}`;
}

export function deviceName(ua = navigator.userAgent): string {
  if (/Web0S|webOS/i.test(ua)) return "LG TV";
  if (/Android/i.test(ua))
    return /Mobile/i.test(ua) ? "Android phone" : "Android tablet";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Macintosh/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows PC";
  if (/Linux/i.test(ua)) return "Linux PC";
  return "Browser";
}
