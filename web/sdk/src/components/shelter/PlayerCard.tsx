// A media player's card body (docs/ui.md §10.3): art, title, where its sound goes and
// play/pause; wider, the progress; taller, the transport buttons. The full controls are in
// the detail.
import { Music, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward } from "lucide-react";
import type { ReactNode } from "react";
import type { EntityOut, MediaPlayer } from "../../api.gen";
import { isLive, useAction } from "../../hooks";
import type { CardSize } from "../../index";
import { usePlayerOutputs } from "../../media/audio";
import { clock, imageUrl, isActive, livePosition, playerValue } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { useNow } from "../../time";
import { Progress } from "../ui/progress";
import { IconButton } from "./IconButton";
import { Inline, Stack, Text } from "./layout";

const SKIP = 10;
/** Art from this width; the progress from WIDE; the transport row from TALL. */
const ART = 3;
const WIDE = 4;
const TALL = 3;

export function PlayerCard({ entity, size }: { entity: EntityOut; size: CardSize }) {
  const t = useMediaT();
  const call = useAction();
  const v = playerValue(entity);
  const { active: output } = usePlayerOutputs(entity.id);
  const active = v !== null && isActive(v);
  const item = active ? v.item : null;
  const run = (action: string, args: Record<string, unknown>, patch?: Partial<MediaPlayer>) =>
    void call(action, { player: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(() => undefined);
  const paused = v?.state === "paused";
  const toggle = () => run("media.control", { command: "toggle" }, { state: paused ? "playing" : "paused" });
  const playPause = (
    <IconButton icon={paused ? Play : Pause} label={paused ? t("media.resumeShort") : t("media.pause")} variant="secondary" onClick={toggle} />
  );
  const status = !isLive(entity)
    ? t("entity.unavailable")
    : !v || v.state === "off"
      ? t("media.off")
      : !active
        ? t("media.idle")
        : paused
          ? t("player.paused")
          : v.state === "buffering"
            ? t("player.loading")
            : t("media.playing");
  const tall = size.h >= TALL;
  return (
    <Stack gap={3}>
      <Inline gap={3}>
        {size.w >= ART && <Art src={item ? imageUrl(item.source, item.image, 96) : null} />}
        <Stack gap={0} grow>
          <Text role="body" truncate>
            {item?.title ?? status}
          </Text>
          <Text role="meta" truncate>
            {[item?.subtitle, item && status, output && t("media.on", { player: output.name })].filter(Boolean).join(" · ")}
          </Text>
        </Stack>
        {active && !tall && playPause}
      </Inline>
      {active && v && size.w >= WIDE && <Position v={v} />}
      {active && v && tall && (
        <Transport
          entity={entity}
          playPause={playPause}
          onSkip={(next) => run("media.control", { command: next ? "next" : "previous" })}
          onSeekBy={(seconds) => run("media.seek", { position: Math.max(0, livePosition(v) + seconds) })}
        />
      )}
    </Stack>
  );
}

function Art({ src }: { src: string | null }) {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <Music className="h-5 w-5" aria-hidden />}
    </span>
  );
}

function Position({ v }: { v: MediaPlayer }) {
  const t = useMediaT();
  const now = useNow(1000);
  const pos = livePosition(v, now.getTime());
  const of = v.duration ?? 0;
  return (
    <Stack gap={1}>
      <Progress value={of ? Math.min(100, (pos / of) * 100) : 0} aria-label={t("media.position")} />
      <Inline justify="between">
        <Text role="meta">{clock(pos)}</Text>
        <Text role="meta">{of ? clock(of) : ""}</Text>
      </Inline>
    </Stack>
  );
}

function Transport({
  entity,
  playPause,
  onSkip,
  onSeekBy,
}: {
  entity: EntityOut;
  playPause: ReactNode;
  onSkip(next: boolean): void;
  onSeekBy(seconds: number): void;
}) {
  const t = useMediaT();
  const skips = entity.capabilities.includes("next_previous");
  const seeks = entity.capabilities.includes("seek");
  return (
    <Inline justify="center" gap={1}>
      {skips && <IconButton icon={SkipBack} label={t("media.previous")} onClick={() => onSkip(false)} />}
      {seeks && <IconButton icon={RotateCcw} label={t("media.back10")} onClick={() => onSeekBy(-SKIP)} />}
      {playPause}
      {seeks && <IconButton icon={RotateCw} label={t("media.forward10")} onClick={() => onSeekBy(SKIP)} />}
      {skips && <IconButton icon={SkipForward} label={t("media.next")} onClick={() => onSkip(true)} />}
    </Inline>
  );
}
