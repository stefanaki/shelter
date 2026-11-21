// What the card and the remote share: the calls to the TV with the state they expect back,
// and the names of the keys.
import { stateOf, useAction, type DPadKey, type EntityOut, type Television } from "@shelter/sdk";
import { useT } from "./i18n";

/** Our own TV app, listed first so it's always one tap away. */
export const SHELTER_APP = "org.shelter.tv";
export const LIVE_TV = "com.webos.app.livetv";

export function useTv(entity: EntityOut) {
  const call = useAction();
  const v = stateOf<Television>(entity);
  const run = (action: string, args: Record<string, unknown>, patch?: Partial<Television>) =>
    void call(action, { tv: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(
      () => undefined,
    );
  return {
    v,
    can: (capability: string) => entity.capabilities.includes(capability),
    offline: entity.state?.status === "offline",
    power: () => v && run("tv.power", { on: !v.on }, { on: !v.on }),
    press: (command: string) => run("tv.remote", { command }),
    step: (up: boolean) =>
      run(
        "tv.remote",
        { command: up ? "volume_up" : "volume_down" },
        v?.volume != null ? { volume: clamp(v.volume + (up ? 1 : -1)) } : undefined,
      ),
    mute: () => v && run("tv.remote", { command: v.muted ? "unmute" : "mute" }, { muted: !v.muted }),
    openApp: (app: string, name: string) => run("tv.open", { app }, { app, app_name: name }),
    openInput: (input: string) => run("tv.open", { input }, { input }),
  };
}

/** The D-pad's keys, named for the TV's remote. */
export function useArrowKeys(): Record<DPadKey, string> {
  const t = useT();
  return { up: t("tv.up"), down: t("tv.down"), left: t("tv.left"), right: t("tv.right"), ok: t("tv.ok") };
}

/** What is on screen: the input, else the app. */
export function showing(v: Television): string | null {
  const input = v.input ? v.inputs?.find((i) => i.id === v.input)?.name : null;
  return input ?? v.app_name ?? null;
}

/** Shelter first, then the TV's order; Shelter is kept even past `max`. */
export function appList(v: Television, max: number) {
  const all = v.apps ?? [];
  const ours = all.filter((a) => a.id === SHELTER_APP);
  return [...ours, ...all.filter((a) => a.id !== SHELTER_APP)].slice(0, max);
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));
