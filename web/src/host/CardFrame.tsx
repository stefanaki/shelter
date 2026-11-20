// The card frame (docs/ui.md §8.3, U6): the shell's header around the plugin's body, with
// the plugin's icon, the entity's name, its status, and the expand button that opens the
// detail (the shell's one DetailDialog). Offline entities dim the body and disable its
// controls.
import { IconButton, type CardSize, type EntityOut, type PluginUi } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { Card } from "@shelter/sdk/ui/card";
import { Box, Maximize2, X } from "lucide-react";
import { useHub } from "../core/hub";
import type { MessageKey } from "../core/i18n";
import { useDetail } from "./Detail";
import { ScrollRegion } from "./ScrollRegion";
import { EntityCard } from "./Slot";

export type CardStatus = "running" | "degraded" | "offline";

const DOT: Record<CardStatus, string> = { running: "bg-success", degraded: "bg-warning", offline: "bg-muted-foreground" };

/** Running when live on a healthy connection; degraded when stale or its connection has a
 * problem; offline without a value. */
export function statusOf(entity: EntityOut, healthy: boolean): CardStatus {
  const status = entity.state?.status;
  if (!entity.state || status === "offline") return "offline";
  return status === "live" && healthy ? "running" : "degraded";
}

export function CardFrame({
  entity,
  ui,
  size,
  editing = false,
  onRemove,
}: {
  entity: EntityOut;
  ui: PluginUi | null;
  size: CardSize;
  editing?: boolean;
  onRemove?(): void;
}) {
  const t = useHub((s) => s.t);
  const healthy = useHub((s) => (s.connections.find((c) => c.id === entity.connection)?.health.level ?? "ok") === "ok");
  const openDetail = useDetail((s) => s.open);
  const Icon = ui?.icon?.(entity) ?? Box;
  const status = statusOf(entity, healthy);
  const offline = status === "offline";
  return (
    <Card className="flex h-full min-w-0 flex-col overflow-hidden" data-card={entity.id} data-status={status}>
      {/* While editing, the header is the drag handle. */}
      <div
        data-drag-handle={editing || undefined}
        className={cn("flex h-10 shrink-0 items-center gap-2 pl-3 pr-1", editing && "cursor-grab touch-none")}
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{entity.name}</span>
        <span role="img" aria-label={t(`status.${status}` as MessageKey)} className={cn("mr-2 h-2 w-2 shrink-0 rounded-full", DOT[status])} />
        {ui?.detail && !editing && (
          <IconButton icon={Maximize2} size="sm" label={t("card.expand", { name: entity.name })} onClick={() => openDetail(entity.id)} />
        )}
        {editing && onRemove && <IconButton icon={X} size="sm" label={t("card.remove", { name: entity.name })} onClick={onRemove} />}
      </div>
      {/* Taller content scrolls inside the frame; past its end the page scrolls. */}
      <ScrollRegion
        className={cn("flex-1", offline && "opacity-50", (offline || editing) && "pointer-events-none")}
        aria-disabled={offline || undefined}
        inert={offline || editing || undefined}
        data-scroll="card"
      >
        <div className="px-3 pb-3">
          <EntityCard entityId={entity.id} size={size} />
        </div>
      </ScrollRegion>
    </Card>
  );
}

/** Where a missing entity's card was, shown while editing so the person can remove it. */
export function MissingCard({ entity, onRemove }: { entity: string; onRemove(): void }) {
  const t = useHub((s) => s.t);
  return (
    <div className="flex h-full min-w-0 flex-col gap-1 rounded-xl border border-dashed p-3 text-muted-foreground" data-missing={entity}>
      <div data-drag-handle className="flex cursor-grab touch-none items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-mono">{entity}</span>
        <IconButton icon={X} size="sm" label={t("card.remove", { name: entity })} onClick={onRemove} />
      </div>
      <span className="text-xs">{t("card.missing")}</span>
    </div>
  );
}
