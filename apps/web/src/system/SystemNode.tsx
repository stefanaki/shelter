// One node of the system map: an icon, a name, a line of detail and a status dot.
import {
  BooksIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CubeIcon,
  HardDrivesIcon,
  PlayCircleIcon,
  PlugIcon,
  PuzzlePieceIcon,
  SpeakerHighIcon,
  TelevisionIcon,
  VideoCameraIcon,
  type Icon,
} from "@phosphor-icons/react";
import { cn, type ConnectionOut } from "@shelter/sdk";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useHub } from "../core/hub";
import type { Translate } from "../core/i18n";
import type { Item, Kind, SystemNode as SystemNodeType, Tone } from "./graph";

const DOT: Record<Tone, string> = {
  ok: "bg-success",
  busy: "bg-info",
  warn: "bg-warning",
  error: "bg-destructive",
  off: "bg-offline",
};

const KIND_ICON: Record<Kind, Icon> = {
  tv: TelevisionIcon,
  player: PlayCircleIcon,
  library: BooksIcon,
  source: VideoCameraIcon,
  output: SpeakerHighIcon,
  other: CubeIcon,
};

export interface Described {
  icon: Icon;
  title: string;
  detail: string;
}

export function describe(item: Item, t: Translate): Described {
  switch (item.kind) {
    case "hub":
      return {
        icon: HardDrivesIcon,
        title: t("system.hub"),
        detail: t("system.hubDetail", { plugins: item.plugins }),
      };
    case "plugin":
      return {
        icon: PuzzlePieceIcon,
        title: item.name,
        detail: t("system.pluginDetail", { connections: item.connections }),
      };
    case "connection":
      return {
        icon: PlugIcon,
        title: item.connection.name,
        detail: connectionStatus(item.connection, t),
      };
    case "group": {
      const live = item.entities.filter((e) => e.status === "live").length;
      return {
        icon: KIND_ICON[item.entityKind],
        title: t(`system.kind.${item.entityKind}`, {
          count: item.entities.length,
        }),
        detail: t("system.live", { live }),
      };
    }
    case "entity":
      return {
        icon: KIND_ICON[item.entity.kind],
        title: item.entity.name,
        detail: item.entity.type,
      };
  }
}

export function connectionStatus(
  connection: ConnectionOut,
  t: Translate,
): string {
  if (connection.health.problem) return connection.health.problem;
  switch (connection.status) {
    case "running":
      return t("settings.running");
    case "starting":
      return t("settings.starting");
    case "error":
      return t("settings.failed");
    case "stopped":
      return t("settings.stopped");
  }
}

export function SystemNode({ data, selected }: NodeProps<SystemNodeType>) {
  const t = useHub((s) => s.t);
  const { icon: ItemIcon, title, detail } = describe(data.item, t);
  const group = data.item.kind === "group" ? data.item : null;
  const Caret = group?.expanded ? CaretLeftIcon : CaretRightIcon;
  return (
    <div
      className={cn(
        "flex h-14 w-52 items-center gap-2 rounded-lg border bg-card px-3 text-card-foreground",
        selected && "ring-2 ring-ring",
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <ItemIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </div>
      {group ? (
        <Caret aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : null}
      <span
        aria-hidden
        className={cn("size-2 shrink-0 rounded-full", DOT[data.tone])}
      />
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
