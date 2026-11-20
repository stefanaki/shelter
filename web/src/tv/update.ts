// The TV app stays open for days, so it would keep running an old build after a deploy.
// It notices a new build by fetching its own page (never cached) and comparing the hashed
// script names with the ones it runs; then it reloads, but only while idle.
import { useEffect, useRef } from "react";
import { useHub } from "../core/hub";

export const CHECK_EVERY_MS = 5 * 60_000;
const PAGE = "/tv/";

/** Hashed build scripts (`/assets/tv-AbC123.js`) named in an HTML document, sorted. */
export function buildScripts(doc: Document): string[] {
  return [...doc.querySelectorAll<HTMLScriptElement>("script[src]")]
    .map((s) => new URL(s.getAttribute("src") ?? "", location.href).pathname)
    .filter((p) => p.startsWith("/assets/"))
    .sort();
}

export async function newBuildAvailable(fetchFn: typeof fetch = fetch): Promise<boolean> {
  const running = buildScripts(document);
  if (running.length === 0) return false; // dev server: Vite reloads by itself
  const r = await fetchFn(PAGE, { cache: "no-store" });
  if (!r.ok) return false;
  const served = buildScripts(new DOMParser().parseFromString(await r.text(), "text/html"));
  return served.length > 0 && served.join() !== running.join();
}

/** Reload into a new build: checks periodically and after each reconnect to the hub
 * (a deploy restarts it), and reloads once `idle` is true. */
export function useReloadOnNewBuild(
  idle: boolean,
  reload: () => void = () => location.reload(),
  check: () => Promise<boolean> = () => newBuildAvailable(),
) {
  const status = useHub((s) => s.status);
  const pending = useRef(false);
  const idleRef = useRef(idle);
  idleRef.current = idle;

  useEffect(() => {
    if (status !== "online") return;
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
  }, [status, check, reload]);

  useEffect(() => {
    if (idle && pending.current) reload();
  }, [idle, reload]);
}
