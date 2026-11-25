// The card frame (docs/ui.md §8.3, U6): the shell's header around the plugin's body, with
// the entry's icon, the entity's name, its status when not running, and the expand button
// that opens the detail (the shell's one DetailDialog). Offline entities dim the body and
// disable its controls. The entry's tone (U19) colours the frame; the theme decides how.
import type { CSSProperties } from "react";
import {
  IconButton,
  ScrollRegion,
  type CardSize,
  type Entity,
  type Tone,
} from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { Card } from "@shelter/sdk/ui/card";
import { ArrowsOutSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useHub } from "../core/hub";
import type { MessageKey } from "../core/i18n";
import { useDetail } from "./Detail";
import { entityIcon, useEntityEntry } from "./loader";
import { EntityCard } from "./Slot";
import { toneInk } from "./toneInk";

type CardStatus = "running" | "degraded" | "offline";

// The dashboard's cell and gap.
const CELL_REM = 5;
const GAP_REM = 1;
const span = (cells: number) =>
  `${cells * CELL_REM + (cells - 1) * GAP_REM}rem`;

/** A card's box outside the grid (a card in the chat): its size in cells, as the
 * dashboard draws it. */
export function cardBox(size: CardSize): { width: string; height: string } {
  return { width: span(size.w), height: span(size.h) };
}

// Running is the normal case and draws nothing, so a dot on the dashboard means a problem.
const DOT: Record<Exclude<CardStatus, "running">, string> = {
  degraded: "bg-warning",
  offline: "bg-offline",
};
const STATUS_LABEL: Record<Exclude<CardStatus, "running">, MessageKey> = {
  degraded: "status.degraded",
  offline: "status.offline",
};

/** The tone's data as the custom properties the theme's `[data-tone]` rules read (U4). */
function toneStyle(tone: Tone): CSSProperties {
  return {
    "--tone": tone.rgb.map(Math.round).join(" "),
    "--tone-on-dark": toneInk(tone.rgb, "dark").join(" "),
    "--tone-on-light": toneInk(tone.rgb, "light").join(" "),
    "--tone-level": String(tone.level ?? 1),
  } as CSSProperties;
}

/** Running when live on a healthy connection; degraded when restored or its connection has
 * a problem; offline without a state. */
function statusOf(entity: Entity, healthy: boolean): CardStatus {
  const status = entity.state?.status;
  if (!entity.state || status === "offline") return "offline";
  return status === "live" && healthy ? "running" : "degraded";
}

export function CardFrame({
  entity,
  size,
  editing = false,
  dragAnywhere = false,
  onRemove,
}: {
  entity: Entity;
  size: CardSize;
  editing?: boolean;
  /** While editing, the whole card is a drag handle, not only its header. */
  dragAnywhere?: boolean;
  onRemove?(): void;
}) {
  const t = useHub((s) => s.t);
  const healthy = useHub(
    (s) =>
      (s.connections.find((c) => c.id === entity.connection)?.health.level ??
        "ok") === "ok",
  );
  const openDetail = useDetail((s) => s.open);
  const found = useEntityEntry(entity);
  const entry = found.status === "ready" ? found.entry : null;
  const Icon = entityIcon(entity, found);
  const status = statusOf(entity, healthy);
  const offline = status === "offline";
  const tone = offline ? null : (entry?.tone?.(entity) ?? null);
  return (
    <Card
      className={cn(
        "relative isolate flex h-full min-w-0 flex-col gap-0 overflow-hidden py-0",
        tone && "border-tone/30",
        editing && "select-none ring-1 ring-ring/40 hover:ring-ring",
      )}
      data-card={entity.id}
      data-status={status}
      data-tone={tone ? "" : undefined}
      style={tone ? toneStyle(tone) : undefined}
    >
      {/* Under the content and over the card's surface, inside its isolated stack. */}
      {tone && (
        <div
          className="pointer-events-none absolute inset-0 -z-10 bg-tone-wash opacity-tone"
          aria-hidden
        />
      )}
      <div
        data-drag-handle={editing || undefined}
        className={cn(
          "flex h-10 shrink-0 items-center gap-2 pl-3 pr-1",
          editing && "cursor-grab touch-none",
        )}
      >
        <Icon
          weight={tone ? "duotone" : "regular"}
          className={cn(
            "h-4 w-4 shrink-0",
            tone ? "text-tone" : "text-muted-foreground",
          )}
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {entity.name}
        </span>
        {status !== "running" && (
          <span
            role="img"
            aria-label={t(STATUS_LABEL[status])}
            className={cn("mr-2 h-2 w-2 shrink-0 rounded-full", DOT[status])}
          />
        )}
        {entry?.detail && !editing && (
          <IconButton
            icon={ArrowsOutSimpleIcon}
            size="sm"
            label={t("card.expand", { name: entity.name })}
            onClick={() => openDetail(entity.id)}
          />
        )}
        {editing && onRemove && (
          <IconButton
            icon={XIcon}
            size="sm"
            label={t("card.remove", { name: entity.name })}
            onClick={onRemove}
          />
        )}
      </div>
      {/* Taller content scrolls inside the frame; past its end the page scrolls. The body is
          at least the cell's height, so a picture can fill it (VideoView's `fill`). */}
      <ScrollRegion
        className={cn(
          "flex-1 [&>[data-radix-scroll-area-viewport]>div]:h-full",
          (offline || editing) && "pointer-events-none",
          offline ? "opacity-50" : editing && "opacity-70",
        )}
        aria-disabled={offline || undefined}
        inert={offline || editing || undefined}
        data-scroll="card"
      >
        <div className="flex min-h-full flex-col px-3 pb-3">
          <EntityCard entityId={entity.id} size={size} />
        </div>
      </ScrollRegion>
      {editing && dragAnywhere && (
        <div
          data-drag-area
          className="absolute inset-x-0 bottom-0 top-10 cursor-grab"
          aria-hidden
        />
      )}
    </Card>
  );
}

/** Where a missing entity's card was, shown while editing so the person can remove it. */
export function MissingCard({
  entity,
  onRemove,
}: {
  entity: string;
  onRemove(): void;
}) {
  const t = useHub((s) => s.t);
  return (
    <div
      className="flex h-full min-w-0 flex-col gap-1 rounded-xl border border-dashed p-3 text-muted-foreground"
      data-missing={entity}
    >
      <div
        data-drag-handle
        className="flex cursor-grab touch-none items-center gap-2"
      >
        <span className="min-w-0 flex-1 truncate text-sm font-mono">
          {entity}
        </span>
        <IconButton
          icon={XIcon}
          size="sm"
          label={t("card.remove", { name: entity })}
          onClick={onRemove}
        />
      </div>
      <span className="text-xs">{t("card.missing")}</span>
    </div>
  );
}
