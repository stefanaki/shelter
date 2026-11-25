// The mini-player (docs/ui.md §8.1): shown while any player the client sees is playing or
// paused: art, title, where it plays, play/pause, and a switcher when several play. On the
// phone it is a dock above the tab bar that opens the player's detail; from `md` it is a pill
// in the header that opens the same detail in a popover under it.
import {
  isActive,
  isPlayer,
  media,
  playerValue,
  useImageUrl,
  usePlayerOutputs,
  whereItPlays,
} from "@shelter/media";
import { IconButton, ScrollRegion, type Entity } from "@shelter/sdk";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@shelter/sdk/ui/dropdown-menu";
import { cn } from "@shelter/sdk/lib/utils";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@shelter/sdk/ui/popover";
import {
  CaretUpDownIcon,
  MusicNotesIcon,
  PauseIcon,
  PlayIcon,
} from "@phosphor-icons/react";
import {
  useEffect,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { useHub } from "../core/hub";
import { href, useRoute } from "../core/router";
import { useDetail } from "../host/Detail";
import { EntityDetail } from "../host/Slot";

type Form = "dock" | "pill";

// `accent` is the pill's own `secondary`, so hover there would not show.
const PILL_HOVER = "hover:bg-input/50 data-[state=open]:bg-input/50";

/** The players that are playing or paused, in the hub's order. */
function usePlaying(): string[] {
  return useHub(
    useShallow((s) =>
      s.order.filter((id) => {
        const e = s.entities[id];
        return e !== undefined && isPlayer(e) && isActive(playerValue(e));
      }),
    ),
  );
}

export function MiniPlayer({ form }: { form: Form }) {
  const playing = usePlaying();
  const [chosen, setChosen] = useState<string | null>(null);
  const id = playing.find((p) => p === chosen) ?? playing[0];
  const player = useHub((s) => (id ? s.entities[id] : undefined));
  if (!player) return null;
  return form === "pill" ? (
    <Pill player={player} playing={playing} onChoose={setChosen} />
  ) : (
    <Dock player={player} playing={playing} onChoose={setChosen} />
  );
}

interface LineProps {
  player: Entity;
  playing: string[];
  onChoose(id: string): void;
}

function Dock(props: LineProps) {
  const open = useDetail((s) => s.open);
  return (
    <div
      className="flex h-14 shrink-0 items-center gap-2 border-t bg-sidebar px-2"
      data-mini-player={props.player.id}
    >
      <Line
        {...props}
        form="dock"
        wrap={(info) => (
          <Info {...info} onClick={() => open(props.player.id)} />
        )}
      />
    </div>
  );
}

function Pill(props: LineProps) {
  const [open, setOpen] = useState(false);
  const at = href(useRoute());
  useEffect(() => setOpen(false), [at]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          className="flex h-10 w-80 min-w-40 shrink items-center gap-1 rounded-md border border-input bg-secondary p-0.5"
          data-mini-player={props.player.id}
        >
          <Line
            {...props}
            form="pill"
            wrap={(info) => (
              <PopoverTrigger asChild>
                <Info {...info} />
              </PopoverTrigger>
            )}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="center"
        sideOffset={8}
        className="w-96 p-0"
        aria-label={props.player.name}
      >
        {/* Radix sizes the viewport to its content, so the cap goes on the viewport. */}
        <ScrollRegion className="*:data-radix-scroll-area-viewport:max-h-[min(40rem,calc(var(--radix-popover-content-available-height)-1rem))]">
          <div className="p-4">
            <EntityDetail entity={props.player} close={() => setOpen(false)} />
          </div>
        </ScrollRegion>
      </PopoverContent>
    </Popover>
  );
}

interface InfoProps {
  form: Form;
  label: string;
  title: string;
  where: string;
  art: string | null;
  onClick?(): void;
}

/** The art, the title and where it plays, as the one button that opens the detail. */
function Info({
  form,
  label,
  title,
  where,
  art,
  ...trigger
}: InfoProps & Omit<ComponentPropsWithRef<"button">, keyof InfoProps>) {
  const pill = form === "pill";
  return (
    <button
      type="button"
      {...trigger}
      className={cn(
        "flex min-w-0 flex-1 items-center text-left",
        pill
          ? cn("gap-2 self-stretch rounded-sm pr-2", PILL_HOVER)
          : "gap-3 rounded-md p-1 hover:bg-accent",
      )}
      aria-label={label}
    >
      <span
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground",
          pill ? "h-8 w-8 rounded-sm" : "h-10 w-10 rounded-md",
        )}
      >
        {art ? (
          <img src={art} alt="" className="h-full w-full object-cover" />
        ) : (
          <MusicNotesIcon className="h-4 w-4" aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          className={cn("truncate font-medium", pill ? "text-xs" : "text-sm")}
        >
          {title}
        </span>
        <span className="truncate text-xs text-muted-foreground">{where}</span>
      </span>
    </button>
  );
}

function Line({
  player,
  playing,
  onChoose,
  form,
  wrap,
}: LineProps & { form: Form; wrap(info: InfoProps): ReactNode }) {
  const t = useHub((s) => s.t);
  const entities = useHub((s) => s.entities);
  const { active: output } = usePlayerOutputs(player.id);
  const v = playerValue(player)!;
  const item = v.item;
  const title = item?.title ?? v.title ?? player.name;
  const art = useImageUrl(item?.source ?? "", item?.image, 96);
  const paused = v.state === "paused";
  const hover = form === "pill" ? cn("h-8 w-8", PILL_HOVER) : undefined;
  const toggle = () =>
    void media
      .call(
        player.id,
        "media.player.control",
        { command: "toggle" },
        {
          optimistic: {
            entityId: player.id,
            patch: { state: paused ? "playing" : "paused" },
          },
        },
      )
      .catch(() => undefined);
  return (
    <>
      {wrap({
        form,
        label: t("player.mini", { title }),
        title,
        where: whereItPlays(player, output),
        art,
      })}
      {playing.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              icon={CaretUpDownIcon}
              label={t("player.switch")}
              className={hover}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align={form === "pill" ? "center" : "end"}>
            <DropdownMenuRadioGroup value={player.id} onValueChange={onChoose}>
              {playing.map((id) => (
                <DropdownMenuRadioItem key={id} value={id}>
                  {playerValue(entities[id])?.item?.title ??
                    playerValue(entities[id])?.title ??
                    entities[id]?.name ??
                    id}{" "}
                  · {entities[id]?.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <IconButton
        icon={paused ? PlayIcon : PauseIcon}
        label={paused ? t("player.play") : t("player.pause")}
        onClick={toggle}
        className={hover}
      />
    </>
  );
}
