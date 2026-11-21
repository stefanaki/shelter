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
import {
  handleBack,
  OpenPageContext,
  PageRouteContext,
  SurfaceContext,
  useNow,
  type IconType,
  type PageOut,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { House } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject, type ReactNode } from "react";
import { reconnect, useHub } from "../core/hub";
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
/** Where a page starts: its top from the rail, a place in it from a card. Each opening
 * counts up, so the page starts over there; one opened from a card takes focus. */
type Start = { path: string[]; opened: number; card: boolean };
const TOP: Start = { path: [], opened: 0, card: false };

export function TvShell({ idleAfterMs = IDLE_AFTER_MS }: { idleAfterMs?: number }) {
  const [mode, setMode] = useState<Mode>("idle");
  const [page, setPage] = useState(HOME_ID);
  const [start, setStart] = useState<Start>(TOP);
  // The page's own Back: after the handlers (a sheet, full screen) and the detail.
  const pageBack = useRef<() => boolean>(() => false);
  const [hint, setHint] = useState(false);
  useReloadOnNewBuild(mode === "idle");
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toIdle = useCallback(() => {
    useDetail.getState().close();
    setMode("idle");
    setPage(HOME_ID);
  }, []);
  const onPage = useCallback((id: string) => {
    setStart((s) => ({ path: [], opened: s.opened + 1, card: false }));
    setPage(id);
  }, []);
  const openPage = useCallback((id: string, path: string[] = []) => {
    useDetail.getState().close();
    setStart((s) => ({ path, opened: s.opened + 1, card: true }));
    setPage(id);
  }, []);
  const poke = useCallback(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(toIdle, idleAfterMs);
  }, [toIdle, idleAfterMs]);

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
        if (!inRail(getCurrentFocusKey()) && pageBack.current()) return;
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
      <OpenPageContext.Provider value={openPage}>
        {mode === "idle" ? <Idle hint={hint} /> : <Control page={page} start={start} onPage={onPage} pageBack={pageBack} />}
      </OpenPageContext.Provider>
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
  pageBack,
}: {
  page: string;
  start: Start;
  onPage(id: string): void;
  pageBack: MutableRefObject<() => boolean>;
}) {
  const pages = useHub((s) => s.pages);
  const current = pages.find((p) => p.id === page) ?? null;
  return (
    // Home focuses its first tile itself; a page starts on the rail.
    <Focused focusKey="control" className="flex h-full" autoFocus={current !== null}>
      <Rail pages={pages} current={current?.id ?? HOME_ID} onPage={onPage} />
      <main className="flex min-w-0 flex-1 flex-col">
        <ScrollRegion className="flex-1" data-scroll="main">
          <div className="p-6">
            {current ? <TvPage key={`${current.id}#${start.opened}`} page={current} start={start} back={pageBack} /> : <Home />}
          </div>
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
  const items: { id: string; label: string; icon: IconType | string | null }[] = [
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
            <NavIcon icon={item.icon} active={item.id === current} />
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

/** The marker of a page's own link on the TV, as `route.href` writes it. */
const PLACE = "#place/";

/** A plugin page. Its own sub-route and its history live here (the TV has no address bar):
 * Back walks back through the places the page went to, and a link to a place goes there
 * instead of to the URL. Opened from a card or moved to another place, it takes focus. */
function TvPage({ page, start, back }: { page: PageOut; start: Start; back: MutableRefObject<() => boolean> }) {
  const [history, setHistory] = useState<string[][]>([start.path]);
  const path = history[history.length - 1] ?? [];
  const route = useMemo(
    () => ({
      path,
      href: (to: string[]) => PLACE + to.map(encodeURIComponent).join("/"),
      navigate: (to: string[]) => setHistory((h) => [...h, to]),
    }),
    [path],
  );
  const follow = (e: MouseEvent) => {
    const link = (e.target as Element).closest("a");
    const to = link?.getAttribute("href");
    if (!to?.startsWith(PLACE)) return;
    e.preventDefault();
    const place = to.slice(PLACE.length);
    route.navigate(place ? place.split("/").map(decodeURIComponent) : []);
  };
  useEffect(() => {
    back.current = () => {
      if (history.length < 2) return false;
      setHistory((h) => h.slice(0, -1));
      return true;
    };
    return () => {
      back.current = () => false;
    };
  }, [back, history.length]);
  // The place left took the remote's focus with it: give it to the new place.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) {
      moved.current = true;
      return;
    }
    const id = requestAnimationFrame(() => setFocus("page"));
    return () => cancelAnimationFrame(id);
  }, [path]);
  return (
    <Focused focusKey="page" boundary={false} autoFocus={start.card}>
      <PageRouteContext.Provider value={route}>
        <div className="contents" onClickCapture={follow}>
          <PageSlot page={page} />
        </div>
      </PageRouteContext.Provider>
    </Focused>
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
