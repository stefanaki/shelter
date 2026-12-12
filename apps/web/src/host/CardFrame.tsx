import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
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

/** The tone's data as the custom properties the theme's `[data-tone]` rules read. A
 * signal's colour is the theme's own, so it carries only its level. */
function toneStyle(tone: Tone): CSSProperties {
  const level = String(tone.level ?? 1);
  if ("signal" in tone) return { "--tone-level": level } as CSSProperties;
  return {
    "--tone": tone.rgb.map(Math.round).join(" "),
    "--tone-on-dark": toneInk(tone.rgb, "dark").join(" "),
    "--tone-on-light": toneInk(tone.rgb, "light").join(" "),
    "--tone-level": level,
  } as CSSProperties;
}

function toneData(tone: Tone): string {
  return "signal" in tone ? tone.signal : "";
}

/** Running when live on a healthy connection; degraded when restored or its connection has
 * a problem; offline without a state. */
function statusOf(entity: Entity, healthy: boolean): CardStatus {
  const status = entity.state?.status;
  if (!entity.state || status === "offline") return "offline";
  return status === "live" && healthy ? "running" : "degraded";
}

/** Reports the card's height at its content's (header and body), in px, while its entry is
 * in; null while it loads. */
function useContentHeight(
  card: RefObject<HTMLElement | null>,
  body: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  measuring: boolean,
  onMeasure: ((px: number | null) => void) | undefined,
): void {
  const report = useRef(onMeasure);
  report.current = onMeasure;
  const wanted = onMeasure !== undefined;
  useLayoutEffect(() => {
    if (!wanted) return;
    const [c, b, inner] = [card.current, body.current, content.current];
    if (!measuring || !c || !b || !inner) {
      report.current?.(null);
      return;
    }
    // What is around the body (header, borders), and the body's content at its own height.
    const measure = () =>
      report.current?.(
        c.getBoundingClientRect().height -
          b.getBoundingClientRect().height +
          inner.getBoundingClientRect().height,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    observer.observe(c);
    return () => observer.disconnect();
  }, [card, body, content, measuring, wanted]);
}

export function CardFrame({
  entity,
  size,
  editing = false,
  dragAnywhere = false,
  onRemove,
  onMeasure,
}: {
  entity: Entity;
  size: CardSize;
  editing?: boolean;
  dragAnywhere?: boolean;
  onRemove?(): void;
  /** Gets the card's height at its content's, as that changes, for a frame sized to its
   * content (a card in the chat); null while its entry loads. Without it the card fills
   * its box, as the dashboard's cells want. */
  onMeasure?(px: number | null): void;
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
  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useContentHeight(
    cardRef,
    bodyRef,
    contentRef,
    found.status !== "loading",
    onMeasure,
  );
  let tone: Tone | null = null;
  if (!offline && entry?.tone) {
    try {
      tone = entry.tone(entity) ?? null;
    } catch (err) {
      console.error(`entity tone for ${entity.id} failed`, err);
    }
  }
  return (
    <Card
      ref={cardRef}
      className={cn(
        "relative isolate flex h-full min-w-0 flex-col gap-0 overflow-hidden py-0",
        tone && "border-tone/30",
        editing && "select-none ring-1 ring-ring/40 hover:ring-ring",
      )}
      data-card={entity.id}
      data-status={status}
      data-tone={tone ? toneData(tone) : undefined}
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
      {/* Taller content scrolls inside the frame; past its end the page scrolls. */}
      <ScrollRegion
        ref={bodyRef}
        className={cn(
          "flex-1 [&>[data-radix-scroll-area-viewport]>div]:h-full",
          (offline || editing) && "pointer-events-none",
          offline ? "opacity-50" : editing && "opacity-70",
        )}
        aria-disabled={offline || undefined}
        inert={offline || editing || undefined}
        data-scroll="card"
      >
        {/* In a cell the content is at least the body's height, so a picture can fill it
            (VideoView's `fill`); measured, it keeps its own height. */}
        <div
          ref={contentRef}
          className={cn(
            "flex flex-col px-3 pb-3",
            onMeasure === undefined && "min-h-full",
          )}
        >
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
