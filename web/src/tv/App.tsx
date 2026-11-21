// The TV (docs/ui.md §8.4): the idle screen until a key, then a rail of pages and home's
// shelves, driven by the remote. Back: a page's own steps, then the detail, then the rail,
// then home, then idle.
import {
  FocusContext,
  getCurrentFocusKey,
  pause,
  resume,
  setFocus,
  useFocusable,
} from "@noriginmedia/norigin-spatial-navigation";
import { handleBack, PageRouteContext, SurfaceContext, useNow, type PageOut } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { House, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { reconnect, useHub } from "../core/hub";
import { parseRoute } from "../core/router";
import { useScreen } from "../core/screen";
import { HOME_ID, text } from "../core/view";
import { KEY } from "../core/webos";
import { DetailDialog, useDetail } from "../host/Detail";
import { ConnectionBanner, Notices, Splash } from "../host/Notices";
import { NavIcon } from "../host/PageIcon";
import { PairingScreen } from "../host/PairingScreen";
import { ScrollRegion } from "../host/ScrollRegion";
import { PageSlot } from "../host/Slot";
import { Home, tileKey } from "./Home";
import { Idle } from "./Idle";
import { ScreenPlayer } from "./Player";
import { useReloadOnNewBuild } from "./update";

export const IDLE_AFTER_MS = 60_000;
const BACK_KEYS: number[] = [KEY.BACK, KEY.ESCAPE];
const RAIL = "rail";
const railKey = (id: string) => `rail-${id}`;
const inRail = (key: string | null) => key === RAIL || !!key?.startsWith(railKey(""));

export function TvApp() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);

  // Back must never leave the app (it would close it on webOS).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (BACK_KEYS.includes(e.keyCode)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status === "unpaired") {
    return (
      <Focused focusKey="pairing">
        <PairingScreen surface="tv" onPaired={reconnect} />
      </Focused>
    );
  }
  if (!everOnline) return <Splash />;
  return (
    <SurfaceContext.Provider value="tv">
      <TvShell />
    </SurfaceContext.Provider>
  );
}

type Mode = "idle" | "control";

export function TvShell({ idleAfterMs = IDLE_AFTER_MS }: { idleAfterMs?: number }) {
  const [mode, setMode] = useState<Mode>("idle");
  const [page, setPage] = useState(HOME_ID);
  // Where a page opened from a card starts; `n` draws the page afresh on each opening.
  const [start, setStart] = useState({ path: [] as string[], n: 0 });
  const [hint, setHint] = useState(false);
  useReloadOnNewBuild(mode === "idle");
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toIdle = useCallback(() => {
    useDetail.getState().close();
    setMode("idle");
    setPage(HOME_ID);
  }, []);
  const poke = useCallback(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(toIdle, idleAfterMs);
  }, [toIdle, idleAfterMs]);

  const showPage = useCallback((id: string) => {
    setStart((s) => ({ path: [], n: s.n }));
    setPage(id);
  }, []);
  // A card opens a page through the hash (the store's `openPage`). The TV keeps no address,
  // so the hash is read once and cleared, and the same page can be opened again.
  useEffect(() => {
    const onHash = () => {
      const route = parseRoute(location.hash);
      if (route.name !== "page") return;
      history.replaceState(null, "", location.pathname + location.search);
      useDetail.getState().close();
      setStart((s) => ({ path: route.path, n: s.n + 1 }));
      setPage(route.id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const playing = useScreen((s) => s.playing !== null);
  useEffect(() => {
    if (mode === "idle" || playing) pause();
    else resume();
  }, [mode, playing]);
  useEffect(() => {
    if (playing) clearTimeout(idleTimer.current); // no idle screen over a film
    else if (mode === "control") poke();
  }, [playing, mode, poke]);

  // A closed detail puts the remote's focus back on its tile.
  useEffect(
    () =>
      useDetail.subscribe((s, before) => {
        if (before.entity && !s.entity) setFocus(tileKey(before.entity));
      }),
    [],
  );

  useEffect(() => {
    // Capture phase, so the first key in idle mode only wakes the controls and never
    // reaches spatial navigation (which would act on it).
    const onKey = (e: KeyboardEvent) => {
      if (useScreen.getState().playing) return; // the player has the remote
      if (mode === "idle") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (BACK_KEYS.includes(e.keyCode)) {
          setHint(true);
          return;
        }
        setMode("control");
        poke();
        return;
      }
      if (BACK_KEYS.includes(e.keyCode)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        poke();
        if (handleBack()) return;
        if (useDetail.getState().entity) return useDetail.getState().close();
        if (!inRail(getCurrentFocusKey())) return setFocus(RAIL);
        if (page !== HOME_ID) return setPage(HOME_ID);
        return toIdle();
      }
      poke();
    };
    const onPointer = () => {
      if (mode === "idle") setMode("control");
      poke();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onPointer);
    window.addEventListener("click", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("click", onPointer);
    };
  }, [mode, page, poke, toIdle]);

  useEffect(() => () => clearTimeout(idleTimer.current), []);
  useEffect(() => {
    if (!hint) return;
    const h = setTimeout(() => setHint(false), 4000);
    return () => clearTimeout(h);
  }, [hint]);

  return (
    <div className="relative h-screen cursor-none overflow-hidden bg-background" data-mode={mode}>
      {mode === "idle" ? <Idle hint={hint} /> : <Control page={page} start={start} onPage={showPage} />}
      <ScreenPlayer />
      <div className="absolute inset-x-0 top-0">
        <ConnectionBanner />
      </div>
      <Notices />
    </div>
  );
}

function Control({
  page,
  start,
  onPage,
}: {
  page: string;
  start: { path: string[]; n: number };
  onPage(id: string): void;
}) {
  const pages = useHub((s) => s.pages);
  const current = pages.find((p) => p.id === page) ?? null;
  return (
    // Home focuses its first tile itself; a page starts on the rail.
    <Focused focusKey="control" className="flex h-full" autoFocus={current !== null}>
      <Rail pages={pages} current={current?.id ?? HOME_ID} onPage={onPage} />
      <main className="flex min-w-0 flex-1 flex-col">
        <ScrollRegion className="flex-1" data-scroll="main">
          <div className="p-6">{current ? <TvPage key={`${current.id}:${start.n}`} page={current} start={start.path} /> : <Home />}</div>
        </ScrollRegion>
      </main>
      <DetailBoundary />
    </Focused>
  );
}

/** Home and the pages, as buttons that show their labels while the rail has focus. */
function Rail({ pages, current, onPage }: { pages: PageOut[]; current: string; onPage(id: string): void }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const now = useNow(1000);
  const { ref, focusKey, hasFocusedChild } = useFocusable<object, HTMLElement>({
    focusKey: RAIL,
    trackChildren: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: railKey(current),
  });
  const items: { id: string; label: string; icon: LucideIcon | string | null }[] = [
    { id: HOME_ID, label: t("nav.home"), icon: House },
    ...pages.map((p) => ({ id: p.id, label: text(p.title, locale), icon: p.icon })),
  ];
  return (
    <FocusContext.Provider value={focusKey}>
      <nav
        ref={ref}
        aria-label={t("nav.label")}
        data-open={hasFocusedChild}
        className="group flex w-20 shrink-0 flex-col gap-2 border-r bg-sidebar p-3 data-[open=true]:w-64"
      >
        <span className="mb-4 font-mono text-lg tabular-nums text-muted-foreground">
          {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
        </span>
        {items.map((item) => (
          <Button
            key={item.id}
            focusKey={railKey(item.id)}
            variant={item.id === current ? "secondary" : "ghost"}
            aria-label={item.label}
            aria-current={item.id === current ? "page" : undefined}
            className="h-12 justify-start gap-3 px-3 text-base [&_svg]:h-6 [&_svg]:w-6"
            onClick={() => onPage(item.id)}
          >
            <NavIcon icon={item.icon} />
            <span className="hidden truncate group-data-[open=true]:inline">{item.label}</span>
          </Button>
        ))}
      </nav>
    </FocusContext.Provider>
  );
}

/** The detail Dialog, with its own focus boundary while open. */
function DetailBoundary() {
  const open = useDetail((s) => s.entity !== null);
  return open ? (
    <Focused focusKey="detail" boundary>
      <DetailDialog />
    </Focused>
  ) : null;
}

/** A plugin page. Its own sub-route lives here (the TV has no address bar). */
function TvPage({ page, start }: { page: PageOut; start: string[] }) {
  const [path, setPath] = useState(start);
  const route = useMemo(() => ({ path, href: () => "#", navigate: setPath }), [path]);
  return (
    <PageRouteContext.Provider value={route}>
      <PageSlot page={page} />
    </PageRouteContext.Provider>
  );
}

/** A focus root that takes focus when it appears. */
function Focused({
  focusKey,
  className,
  boundary = true,
  autoFocus = true,
  children,
}: {
  focusKey: string;
  className?: string;
  boundary?: boolean;
  autoFocus?: boolean;
  children: ReactNode;
}) {
  const { ref, focusSelf } = useFocusable<object, HTMLDivElement>({
    focusKey,
    trackChildren: true,
    saveLastFocusedChild: true,
    isFocusBoundary: boundary,
  });
  useEffect(() => {
    if (!autoFocus) return;
    // Wait a frame so the children have registered.
    const id = requestAnimationFrame(() => focusSelf());
    return () => cancelAnimationFrame(id);
    // Only when it appears.
  }, []);
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className={className}>
        {children}
      </div>
    </FocusContext.Provider>
  );
}
