import {
  CellTowerIcon,
  CpuIcon,
  ShareNetworkIcon,
} from "@phosphor-icons/react";
import {
  cn,
  formatAgo,
  GRAPH_RADIUS,
  stateOf,
  useLocale,
  type Entity,
  type GraphNodeState,
  type GraphRadius,
  type IconType,
} from "@shelter/sdk";
import { useT, type Translate } from "./i18n";
import { useKindIcon } from "./kinds";
import type { Point, Role } from "./mesh";
import { linkRating, LINK_WORD, type LinkRating } from "./presence";
import type { DeviceState } from "./types.gen";

export type Health = "ok" | "unanswered" | "offline";

const BORDER: Record<Role, string> = {
  coordinator: "border-2 border-primary",
  router: "border",
  end: "border",
};

const BADGE: Record<Role, string> = {
  coordinator: "size-9 bg-primary text-primary-foreground",
  router: "size-8 bg-muted text-foreground",
  end: "size-7 bg-muted text-muted-foreground",
};

export const DOT: Record<Health, string> = {
  ok: "bg-success",
  unanswered: "bg-warning",
  offline: "bg-offline",
};

export const QUALITY_TEXT: Record<LinkRating, string> = {
  good: "text-success",
  fair: "text-warning",
  weak: "text-destructive",
};

export function healthOf(point: Point, entity: Entity | undefined): Health {
  if (entity?.state?.status === "offline") return "offline";
  return point.node.failed.length > 0 ? "unanswered" : "ok";
}

export function roleWord(role: Role, t: Translate): string {
  switch (role) {
    case "coordinator":
      return t("bindings.coordinator");
    case "router":
      return t("device.router");
    case "end":
      return t("device.endDevice");
  }
}

function lineOf(point: Point, t: Translate): string {
  const role = roleWord(point.role, t);
  if (point.role === "coordinator")
    return t("map.coordinatorLine", { count: point.neighbours.length });
  if (point.uplink === null) return t("map.lineAlone", { role });
  return t("map.line", { role, quality: point.uplink });
}

interface Shown {
  point: Point;
  entity: Entity | undefined;
  name: string;
}

export function MeshNode({
  point,
  entity,
  name,
  state,
  radius,
}: Shown & {
  state: GraphNodeState;
  radius: GraphRadius;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        "flex size-full items-center gap-2.5 bg-card px-3 text-card-foreground",
        GRAPH_RADIUS[radius],
        BORDER[point.role],
        point.role === "end" && "pl-2",
        state.active && "bg-accent",
      )}
    >
      <PointBadge point={point} entity={entity} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {lineOf(point, t)}
        </span>
      </div>
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          DOT[healthOf(point, entity)],
        )}
      />
    </div>
  );
}

function PointBadge({ point, entity }: Omit<Shown, "name">) {
  return entity ? (
    <DeviceBadge point={point} device={entity} />
  ) : (
    <Badge role={point.role} icon={roleIcon(point.role)} />
  );
}

function roleIcon(role: Role): IconType {
  switch (role) {
    case "coordinator":
      return ShareNetworkIcon;
    case "router":
      return CellTowerIcon;
    case "end":
      return CpuIcon;
  }
}

function Badge({ role, icon: Glyph }: { role: Role; icon: IconType }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        BADGE[role],
      )}
    >
      <Glyph aria-hidden className="size-4" />
    </span>
  );
}

function DeviceBadge({ point, device }: { point: Point; device: Entity }) {
  const info = stateOf<DeviceState>(device)?.info ?? null;
  return <Badge role={point.role} icon={useKindIcon(device, info)} />;
}

const NEIGHBOURS_SHOWN = 6;

export function MeshInfo({
  point,
  entity,
  name,
  nameOf,
}: Shown & {
  nameOf(ieee: string): string;
}) {
  const t = useT();
  const locale = useLocale();
  const { node, neighbours } = point;
  const health = healthOf(point, entity);
  const made = [node.model, node.vendor].filter(Boolean).join(" · ");
  const more = neighbours.length - NEIGHBOURS_SHOWN;
  const heard =
    health === "unanswered"
      ? t("map.unanswered")
      : health === "offline"
        ? t("device.unavailable")
        : node.last_seen != null
          ? t("map.seen", { when: formatAgo(node.last_seen, locale) })
          : null;
  return (
    <section
      aria-label={name}
      className="flex w-72 flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-popover"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <PointBadge point={point} entity={entity} />
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <span className="truncate text-xs text-muted-foreground">
            {roleWord(point.role, t)}
            {made ? ` · ${made}` : null}
          </span>
        </div>
      </div>
      <span className="font-mono text-xs text-muted-foreground">
        {node.ieee_address}
      </span>
      {neighbours.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("map.noLinks")}</p>
      ) : (
        <ul aria-label={t("map.neighbours")} className="flex flex-col gap-1.5">
          {neighbours.slice(0, NEIGHBOURS_SHOWN).map((n) => (
            <NeighbourRow
              key={n.ieee}
              name={nameOf(n.ieee)}
              quality={n.quality}
            />
          ))}
          {more > 0 ? (
            <li className="text-xs text-muted-foreground">
              {t("map.more", { count: more })}
            </li>
          ) : null}
        </ul>
      )}
      {heard ? (
        <p
          className={cn(
            "text-xs",
            health === "ok" ? "text-muted-foreground" : "text-warning",
          )}
        >
          {heard}
        </p>
      ) : null}
      {entity ? (
        <p className="border-t pt-2 text-xs text-muted-foreground">
          {t("map.openHint")}
        </p>
      ) : null}
    </section>
  );
}

const MAX_QUALITY = 255;

const QUALITY_BAR: Record<LinkRating, string> = {
  good: "bg-success",
  fair: "bg-warning",
  weak: "bg-destructive",
};

function NeighbourRow({ name, quality }: { name: string; quality: number }) {
  const t = useT();
  const rating = linkRating(quality);
  return (
    <li className="flex min-w-0 flex-col gap-1 text-xs">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate">{name}</span>
        <span
          className={cn(
            "shrink-0 font-mono tabular-nums",
            QUALITY_TEXT[rating],
          )}
        >
          {quality}
          <span className="sr-only"> {t(LINK_WORD[rating])}</span>
        </span>
      </div>
      <span aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full", QUALITY_BAR[rating])}
          style={{ width: `${(quality / MAX_QUALITY) * 100}%` }}
        />
      </span>
    </li>
  );
}
