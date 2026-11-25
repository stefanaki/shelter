// What the card and the remote share: the calls to the TV with the state they expect back,
// and the names of the keys.
import type { DPadKey } from "@shelter/media";
import { operations, stateOf, type Entity } from "@shelter/sdk";
import { useT } from "./i18n";
import type { LgTvState, LgtvOperations, MediaTvRemoteArgs } from "./types.gen";

const lgtv = operations<LgtvOperations>();

export type Command = NonNullable<MediaTvRemoteArgs["command"]>;

/** Our own TV app, listed first so it's always one tap away. */
const SHELTER_APP = "org.shelter.tv";
export const LIVE_TV = "com.webos.app.livetv";

export function useTv(entity: Entity) {
  const v = stateOf<LgTvState>(entity);
  const optimistic = (patch?: Partial<LgTvState>) =>
    patch ? { optimistic: { entityId: entity.id, patch } } : undefined;
  const remote = (args: MediaTvRemoteArgs, patch?: Partial<LgTvState>) =>
    void lgtv
      .call(entity.id, "media.tv.remote", args, optimistic(patch))
      .catch(() => undefined);
  const open = (
    args: { app: string } | { input: string },
    patch: Partial<LgTvState>,
  ) =>
    void lgtv
      .call(entity.id, "media.tv.open", args, optimistic(patch))
      .catch(() => undefined);
  return {
    v,
    offline: entity.state?.status === "offline",
    power: () =>
      v &&
      void lgtv
        .call(
          entity.id,
          "media.tv.power",
          { on: !v.on },
          optimistic({ on: !v.on }),
        )
        .catch(() => undefined),
    press: (command: Command) => remote({ command }),
    step: (up: boolean) =>
      remote(
        { command: up ? "volume_up" : "volume_down" },
        v?.volume != null
          ? { volume: clamp(v.volume + (up ? 1 : -1)) }
          : undefined,
      ),
    mute: () =>
      v &&
      remote({ command: v.muted ? "unmute" : "mute" }, { muted: !v.muted }),
    openApp: (app: string, name: string) =>
      open({ app }, { app, app_name: name }),
    openInput: (input: string) => open({ input }, { input }),
  };
}

/** The D-pad's keys, named for the TV's remote. */
export function useArrowKeys(): Record<DPadKey, string> {
  const t = useT();
  return {
    up: t("tv.up"),
    down: t("tv.down"),
    left: t("tv.left"),
    right: t("tv.right"),
    ok: t("tv.ok"),
  };
}

/** What is on screen: the input, else the app. */
export function showing(v: LgTvState): string | null {
  const input = v.input ? v.inputs?.find((i) => i.id === v.input)?.name : null;
  return input ?? v.app_name ?? null;
}

/** Shelter first, then the TV's order; Shelter is kept even past `max`. */
export function appList(v: Pick<LgTvState, "apps">, max: number) {
  const all = v.apps ?? [];
  const ours = all.filter((a) => a.id === SHELTER_APP);
  return [...ours, ...all.filter((a) => a.id !== SHELTER_APP)].slice(0, max);
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));
