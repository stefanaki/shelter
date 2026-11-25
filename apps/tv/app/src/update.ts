// The TV app stays open for days, so it would keep running an old build after a deploy. It
// notices a new build by fetching its own page (never cached) and comparing the hashed script
// names with the ones it runs; then it reloads, but only while idle.
import { useEffect, useRef } from "react";

const CHECK_EVERY_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;
const PAGE = "/tv/";
const ASSETS = "/tv/assets/";

/** Hashed build scripts (`/tv/assets/index-AbC123.js`) named in an HTML document, sorted. */
export function buildScripts(doc: Document): string[] {
  return Array.from(doc.querySelectorAll<HTMLScriptElement>("script[src]"))
    .map((s) => new URL(s.getAttribute("src") ?? "", location.href).pathname)
    .filter((p) => p.startsWith(ASSETS))
    .sort();
}

export async function newBuildAvailable(
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const running = buildScripts(document);
  if (running.length === 0) return false; // dev server: Vite reloads by itself
  // AbortSignal.timeout is newer than Chromium 87.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const r = await fetchFn(PAGE, { cache: "no-store", signal: abort.signal });
    if (!r.ok) return false;
    const served = buildScripts(
      new DOMParser().parseFromString(await r.text(), "text/html"),
    );
    return served.length > 0 && served.join() !== running.join();
  } finally {
    clearTimeout(timer);
  }
}

const reloadPage = () => location.reload();

/** Reload into a new build: checks periodically and after each reconnect to the hub (a
 * deploy restarts it), and reloads once `idle` is true. */
export function useReloadOnNewBuild(
  online: boolean,
  idle: boolean,
  reload: () => void = reloadPage,
  check: () => Promise<boolean> = newBuildAvailable,
) {
  const pending = useRef(false);
  const idleRef = useRef(idle);
  idleRef.current = idle;

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    const run = () =>
      check()
        .then((changed) => {
          if (cancelled || !changed) return;
          pending.current = true;
          if (idleRef.current) reload();
        })
        .catch(() => undefined); // the hub is unreachable: try again later
    void run();
    const timer = setInterval(run, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [online, check, reload]);

  useEffect(() => {
    if (idle && pending.current) reload();
  }, [idle, reload]);
}
