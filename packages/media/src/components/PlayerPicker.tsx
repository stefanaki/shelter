// Where an item or a camera plays: the players that can play it and that this client may use
// (the hub sends a client only those). This client's own player comes first, as "This device".
// The picker is a button that names the chosen player and its state; it opens the list of
// players in a Popover, or a Drawer below `md`.
import {
  CaretDownIcon,
  CheckIcon,
  DeviceMobileIcon,
  SpeakerHifiIcon,
  TelevisionIcon,
} from "@phosphor-icons/react";
import {
  Button,
  cn,
  FOCUS_RING,
  MD_UP,
  useHost,
  useMediaQuery,
  type Entity,
} from "@shelter/sdk";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@shelter/sdk/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@shelter/sdk/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@shelter/sdk/ui/toggle-group";
import { useId, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { useOwnPlayer } from "../client";
import { isActive, playersFor, playerValue } from "../media";
import { useMediaT, type MessageKey } from "../messages";

/** The players for a library's items, and the one chosen: the first, until `onSelect`. */
export function usePlayerPick(library: string): PlayerPickerProps {
  const players = useHost(
    useShallow((s) => {
      const from = s.entities[library];
      return from
        ? playersFor(
            from,
            s.order.flatMap((id) => s.entities[id] ?? []),
          )
        : [];
    }),
  );
  const own = useOwnPlayer();
  return usePick(ownFirst(players, own));
}

function ownFirst(
  players: readonly Entity[],
  own: string | null,
): readonly Entity[] {
  const mine = players.find((p) => p.id === own);
  return mine ? [mine, ...players.filter((p) => p !== mine)] : players;
}

function usePick(players: readonly Entity[]): PlayerPickerProps {
  const [picked, onSelect] = useState<string | null>(null);
  const player =
    players.find((p) => p.id === picked)?.id ?? players[0]?.id ?? null;
  return { players, player, onSelect };
}

export interface PlayerPickerProps {
  players: readonly Entity[];
  player: string | null;
  onSelect(id: string): void;
  /** The plugin's action on one row ("Play here"), beside the player's name. */
  rowAction?(player: Entity): ReactNode;
}

/** Spread `usePlayerPick(source)` into it, or give it a list of players. */
export function PlayerPicker(props: PlayerPickerProps) {
  const t = useMediaT();
  const own = useOwnPlayer();
  const wide = useMediaQuery(MD_UP);
  const [open, setOpen] = useState(false);
  const chosen = props.players.find((p) => p.id === props.player);
  if (!chosen) {
    return (
      <Button variant="outline" size="sm" disabled>
        {t("media.noPlayers")}
      </Button>
    );
  }
  const value = playerValue(chosen);
  const state =
    value?.state === "playing" ||
    value?.state === "paused" ||
    value?.state === "off"
      ? STATE[value.state]
      : null;
  const trigger = (
    <Button
      variant="outline"
      size="sm"
      className="w-fit min-w-0 max-w-36 gap-1.5 bg-secondary md:max-w-64"
    >
      {value?.state === "playing" ? (
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-on" />
      ) : (
        <SpeakerHifiIcon aria-hidden />
      )}
      <span className="min-w-0 truncate">{nameOf(chosen, own, t)}</span>
      {/* A space for the button's name; a flex row draws none. */}
      {state ? " " : null}
      {state ? (
        <span className="hidden shrink-0 text-muted-foreground md:inline">
          · {t(state)}
        </span>
      ) : null}
      <CaretDownIcon aria-hidden className="size-3.5 shrink-0" />
    </Button>
  );
  const list = (
    <PlayerList
      {...props}
      onSelect={(id) => {
        props.onSelect(id);
        setOpen(false);
      }}
    />
  );
  if (!wide) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>{t("media.playOn")}</DrawerTitle>
          </DrawerHeader>
          <div className="px-2 pb-6">{list}</div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-1">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
          {t("media.playOn")}
        </p>
        {list}
      </PopoverContent>
    </Popover>
  );
}

const STATE = {
  playing: "media.statePlaying",
  paused: "media.statePaused",
  off: "media.stateOff",
} as const satisfies Record<string, MessageKey>;

function nameOf(
  player: Entity,
  own: string | null,
  t: ReturnType<typeof useMediaT>,
): string {
  return player.id === own ? t("media.thisDevice") : player.name;
}

/** The players as a list to choose one from: each with its state and what it plays. */
export function PlayerList({
  players,
  player,
  onSelect,
  rowAction,
}: PlayerPickerProps) {
  const t = useMediaT();
  const own = useOwnPlayer();
  return (
    <ToggleGroup
      type="single"
      orientation="vertical"
      value={player ?? ""}
      onValueChange={(id) => {
        if (id) onSelect(id);
      }}
      aria-label={t("media.playOn")}
      className="flex w-full flex-col items-stretch gap-0.5"
    >
      {players.map((p) => (
        <Row
          key={p.id}
          player={p}
          own={own}
          chosen={p.id === player}
          action={rowAction?.(p)}
        />
      ))}
    </ToggleGroup>
  );
}

function Row({
  player,
  own,
  chosen,
  action,
}: {
  player: Entity;
  own: string | null;
  chosen: boolean;
  action: ReactNode;
}) {
  const t = useMediaT();
  const id = useId();
  const v = playerValue(player);
  const Icon =
    player.id === own
      ? DeviceMobileIcon
      : v?.features?.streams
        ? TelevisionIcon
        : SpeakerHifiIcon;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <ToggleGroupItem
        value={player.id}
        aria-label={nameOf(player, own, t)}
        aria-describedby={id}
        className={cn(
          "h-auto min-w-0 flex-1 justify-start gap-3 px-2 py-1.5 text-left font-normal data-[state=on]:bg-transparent hover:bg-accent",
          FOCUS_RING,
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "size-5 shrink-0",
            v?.state === "playing" ? "text-on" : "text-muted-foreground",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{nameOf(player, own, t)}</span>
          <span id={id} className="truncate text-xs text-muted-foreground">
            {status(player, t)}
          </span>
        </span>
        {chosen ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
      </ToggleGroupItem>
      {action}
    </div>
  );
}

function status(player: Entity, t: ReturnType<typeof useMediaT>): string {
  const v = playerValue(player);
  if (!v || v.state === "off") return t("media.off");
  if (!isActive(v)) return t("media.ready");
  const what = v.item
    ? [v.item.title, v.item.subtitle].filter(Boolean).join(" · ")
    : (v.title ?? "");
  return [v.state === "paused" ? t("player.paused") : t("media.playing"), what]
    .filter(Boolean)
    .join(" · ");
}
