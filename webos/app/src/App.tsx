// The TV is a screen (docs/ui.md §8.4): the pairing code until an owner approves it, then the
// idle screen, and the player while the hub plays something on it. The phone is the remote.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { Hub } from "./hub";
import { translator, type Translate } from "./i18n";
import { Idle } from "./Idle";
import { PairingScreen } from "./PairingScreen";
import { Player } from "./Player";
import { useReloadOnNewBuild } from "./update";
import { BACK_KEYS } from "./webos";

export const HINT_MS = 4000;

export function App({ hub }: { hub: Hub }) {
  const status = useStore(hub.state, (s) => s.status);
  const locale = useStore(hub.state, (s) => s.locale);
  const t = useMemo(() => translator(locale), [locale]);
  const onPaired = useCallback(() => hub.reconnect(), [hub]);

  // Back must never leave the app: webOS would close it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (BACK_KEYS.includes(e.keyCode)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status === "unpaired") return <PairingScreen t={t} onPaired={onPaired} />;
  return <Screen hub={hub} t={t} />;
}

function Screen({ hub, t }: { hub: Hub; t: Translate }) {
  const status = useStore(hub.state, (s) => s.status);
  const locale = useStore(hub.state, (s) => s.locale);
  const playing = useStore(hub.screen.state, (s) => s.playing);
  // Counts keys while the hint shows, so each one keeps it up for HINT_MS.
  const [hint, setHint] = useState(0);
  useReloadOnNewBuild(status === "online", playing === null);

  // With nothing playing, the remote has nothing to do: say where the controls are.
  useEffect(() => {
    if (playing) return;
    const onKey = () => setHint((n) => n + 1);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing]);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(0), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  return (
    <div className="screen">
      {playing ? (
        <Player
          key={playing.key}
          hub={hub}
          playing={playing}
          t={t}
          locale={locale}
        />
      ) : (
        <Idle t={t} locale={locale} hint={hint > 0} />
      )}
      {status !== "online" && (
        <div role="status" className="banner">
          {status === "offline" ? t("conn.offline") : t("conn.connecting")}
        </div>
      )}
    </div>
  );
}
