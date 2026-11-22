// The one detail dialog (docs/ui.md §8.3): an entity's full controls, opened by a card's
// expand button, the phone's mini-player or the command palette.
import { NowPlaying, ResponsiveDialog, type EntityOut } from "@shelter/sdk";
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
  // Opened once the plugin's UI is in, so the dialog takes its size once.
  if (!entity || loaded.status === "loading") return null;
  const size = loaded.status === "ready" && loaded.ui.detail ? loaded.ui.detailSize : undefined;
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && close()} title={entity.name} size={size}>
      <DetailBody entity={entity} onStop={close} />
    </ResponsiveDialog>
  );
}

/** What a detail shows: the plugin's detail, else Now Playing for a player, else the largest card. */
export function DetailBody({ entity, onStop }: { entity: EntityOut; onStop(): void }) {
  const loaded = usePluginUi(entity.plugin);
  const pluginDetail = loaded.status === "ready" && !!loaded.ui.detail;
  return entity.type === "media_player" && !pluginDetail ? <NowPlaying entity={entity} onStop={onStop} /> : <EntityDetail entity={entity} />;
}
