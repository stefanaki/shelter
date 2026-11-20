// The one detail dialog (docs/ui.md §8.3): an entity's full controls, opened by a card's
// expand button, the mini-player or the command palette.
import { NowPlayingControls, ResponsiveDialog } from "@shelter/sdk";
import { create } from "zustand";
import { useHub } from "../core/hub";
import { usePluginUi } from "./loader";
import { EntityDetail } from "./Slot";

interface DetailState {
  entity: string | null;
  open(entity: string): void;
  close(): void;
}

export const useDetail = create<DetailState>()((set) => ({
  entity: null,
  open: (entity) => set({ entity }),
  close: () => set({ entity: null }),
}));

export function DetailDialog() {
  const id = useDetail((s) => s.entity);
  const close = useDetail((s) => s.close);
  const entity = useHub((s) => (id ? s.entities[id] : undefined));
  const loaded = usePluginUi(entity?.plugin ?? "");
  const pluginDetail = loaded.status === "ready" && !!loaded.ui.detail;
  if (!entity) return null;
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && close()} title={entity.name}>
      {entity.type === "media_player" && !pluginDetail ? (
        <NowPlayingControls entity={entity} onStop={close} />
      ) : (
        <EntityDetail entity={entity} />
      )}
    </ResponsiveDialog>
  );
}
