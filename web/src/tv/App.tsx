// TV renderer: idle dashboard until a key is pressed, then controls with the remote.
import {
  FocusContext,
  pause,
  resume,
  setFocus,
  useFocusable,
} from "@noriginmedia/norigin-spatial-navigation";
import { handleBack, PageRouteContext, Pressable, SurfaceContext, useNow } from "@shelter/sdk";
import type { Page } from "@shelter/sdk/v1";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConnectionBanner, Notices } from "../host/Notices";
import { PairingScreen } from "../host/PairingScreen";
import { reconnect, useHub } from "../core/hub";
import { HOME_ID, text } from "../core/view";
import { Home, useHomeRows } from "../host/Home";
import { PageSlot } from "../host/Slot";
import { useScreen } from "../core/screen";
import { KEY } from "../core/webos";
import { Idle } from "./Idle";
import { ScreenPlayer } from "./Player";
import { useReloadOnNewBuild } from "./update";

export const IDLE_AFTER_MS = 60_000;
const BACK_KEYS: number[] = [KEY.BACK, KEY.ESCAPE];

export function TvApp() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);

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
  if (!everOnline) {
    return (
      <main className="splash tv">
        <h1>{t("app.name")}</h1>
        <p className="muted">{t("conn.connecting")}</p>
      </main>
    );
  }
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
  const [hint, setHint] = useState(false);
  useReloadOnNewBuild(mode === "idle");
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toIdle = useCallback(() => {
    setMode("idle");
    setPage(HOME_ID);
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
    if (playing) clearTimeout(idleTimer.current); // no idle dashboard over a film
    else if (mode === "control") poke();
  }, [playing, mode, poke]);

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
        // Back: a page's own steps first (a sheet, a folder), then page -> home -> idle.
        if (handleBack()) {
          poke();
        } else if (page !== HOME_ID) {
          setPage(HOME_ID);
          poke();
        } else toIdle();
        return;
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
    <div className={`tv-app mode-${mode}`}>
      {mode === "idle" ? <Idle hint={hint} /> : <Control page={page} onPage={setPage} />}
      <ScreenPlayer />
      <ConnectionBanner />
      <Notices />
    </div>
  );
}

function Control({ page, onPage }: { page: string; onPage(id: string): void }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const now = useNow(1000);
  const pages = useHub((s) => s.pages);
  const rows = useHomeRows();
  const current = pages.find((p) => p.id === page) ?? null;
  return (
    <Focused focusKey="control" className="tv-control">
      <header className="tv-top">
        <span className="tv-brand">{t("app.name")}</span>
        {pages.length > 0 && (
          <nav className="tv-pages">
            <Pressable className="tv-page-tab" active={!current} onPress={() => onPage(HOME_ID)}>
              {t("nav.home")}
            </Pressable>
            {pages.map((p) => (
              <Pressable key={p.id} className="tv-page-tab" active={p.id === current?.id} onPress={() => onPage(p.id)}>
                {text(p.title, locale)}
              </Pressable>
            ))}
          </nav>
        )}
        <span className="tv-clock">
          {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
        </span>
      </header>
      {current ? <TvPage key={current.id} page={current} /> : <Home rows={rows} />}
    </Focused>
  );
}

/** A plugin page. Its own sub-route lives here (the TV has no address bar). */
function TvPage({ page }: { page: Page }) {
  const [path, setPath] = useState<string[]>([]);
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
  children,
}: {
  focusKey: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { ref, focusSelf } = useFocusable<object, HTMLDivElement>({
    focusKey,
    trackChildren: true,
    saveLastFocusedChild: true,
    isFocusBoundary: true,
  });
  useEffect(() => {
    // Wait a frame so the children have registered.
    const id = requestAnimationFrame(() => {
      focusSelf();
      void setFocus(focusKey);
    });
    return () => cancelAnimationFrame(id);
  }, [focusSelf, focusKey]);
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className={className}>
        {children}
      </div>
    </FocusContext.Provider>
  );
}
