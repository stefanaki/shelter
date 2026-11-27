// A plug's calls and what its controls may do. A plug kept on refuses what can cut its power;
// its controls are disabled for those changes before the hub has to refuse them.
import { operations, stateOf, useRole, type Entity } from "@shelter/sdk";
import type { PlugState, TapoOperations, TapoPlugSetArgs } from "./types.gen";

export const tapo = operations<TapoOperations>();

export interface Plug {
  v: PlugState;
  /** Offline, or a guest: nothing changes. */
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

/** The switch turns it off only when it may switch off. */
export function canSwitch(v: PlugState): boolean {
  return !(v.kept_on && v.on);
}
