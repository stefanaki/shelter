// The one detail dialog (docs/ui.md §8.3): an entity's full controls, opened by a card's
// expand button or the command palette.
import { ResponsiveDialog } from "@shelter/sdk";
import { create } from "zustand";
import { useHub } from "../core/hub";
import { useEntityEntry } from "./loader";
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
  const found = useEntityEntry(entity);
  // Opened once the UI that draws it is in, so the dialog takes its size once.
  if (!entity || found.status === "loading") return null;
  const size =
    found.status === "ready" && found.entry.detail
      ? found.entry.detailSize
      : undefined;
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && close()}
      title={entity.name}
      size={size}
    >
      <EntityDetail entity={entity} close={close} />
    </ResponsiveDialog>
  );
}
