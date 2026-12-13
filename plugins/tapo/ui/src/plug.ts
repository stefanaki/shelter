import {
  operations,
  powerTone,
  signalTone,
  stateOf,
  useRole,
  type Entity,
  type Tone,
} from "@shelter/sdk";
import type { PlugState, TapoOperations, TapoPlugSetArgs } from "./types.gen";

export const tapo = operations<TapoOperations>();

export interface Plug {
  v: PlugState;
  locked: boolean;
  set(args: TapoPlugSetArgs): void;
  toggle(): void;
}

export function usePlug(entity: Entity): Plug | null {
  const owner = useRole() === "owner";
  const v = stateOf<PlugState>(entity);
  if (!v) return null;
  const locked = !owner || entity.state?.status === "offline";
  const set = (args: TapoPlugSetArgs) => {
    const { on, ...config } = args;
    const patch: Partial<PlugState> = {
      ...(on == null ? {} : { on }),
      config: { ...v.config, ...config },
    };
    void tapo
      .call(entity.id, "tapo.plug.set", args, {
        optimistic: { entityId: entity.id, patch },
      })
      .catch(() => undefined);
  };
  const toggle = () =>
    void tapo
      .call(
        entity.id,
        "tapo.plug.toggle",
        {},
        { optimistic: { entityId: entity.id, patch: { on: !v.on } } },
      )
      .catch(() => undefined);
  return { v, locked, set, toggle };
}

export function canSwitch(v: PlugState): boolean {
  return !(v.kept_on && v.on);
}

/** An overload is a warning, whether it cut the plug off or not; a plug that is on is warm,
 * by what it draws. */
export function plugTone(entity: Entity): Tone | null {
  const v = stateOf<PlugState>(entity);
  if (v?.overloaded) return signalTone("warning");
  return v?.on ? powerTone(v.power) : null;
}
