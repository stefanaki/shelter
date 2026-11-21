// A media_player's transport buttons, by what the player can do. The full set adds stop, and
// shuffle and repeat when the player's state has them; those two are the player's plugin's
// operations (`<plugin>.shuffle`, `<plugin>.repeat`), as the media contract has none.
import {
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import type { EntityOut, MediaPlayer } from "../../api.gen";
import { useAction } from "../../hooks";
import { livePosition, playerValue } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { IconButton } from "./IconButton";
import { SKIP_S, useSeek } from "./SeekBar";

type RepeatMode = NonNullable<MediaPlayer["repeat"]>;
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "context", context: "track", track: "off" };

export interface PlayerControlsProps {
  entity: EntityOut;
  /** Only skip, seek and play/pause, for a card. */
  compact?: boolean;
  /** After Stop (a dialog closes). */
  onStop?(): void;
}

export function PlayerControls({ entity, compact, onStop }: PlayerControlsProps) {
  const t = useMediaT();
  const call = useAction();
  const seek = useSeek(entity.id);
  const v = playerValue(entity);
  if (!v) return null;
  const can = (capability: string) => entity.capabilities.includes(capability);
  const run = (action: string, args: Record<string, unknown>, patch?: Partial<MediaPlayer>) =>
    void call(action, { player: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(
      () => undefined,
    );
  const control = (command: string, patch?: Partial<MediaPlayer>) => run("media.control", { command }, patch);
  const seekBy = (seconds: number) => seek(Math.min(v.duration ?? Infinity, livePosition(v) + seconds));
  const paused = v.state === "paused";
  const repeat = v.repeat ?? null;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-center gap-1">
      {!compact && v.shuffle != null ? (
        <IconButton
          icon={Shuffle}
          label={t("media.shuffle")}
          pressed={v.shuffle}
          onClick={() => run(`${entity.plugin}.shuffle`, { on: !v.shuffle }, { shuffle: !v.shuffle })}
        />
      ) : null}
      {can("next_previous") ? <IconButton icon={SkipBack} label={t("media.previous")} onClick={() => control("previous")} /> : null}
      {can("seek") ? (
        <IconButton icon={RotateCcw} label={t("media.back10")} onClick={() => seekBy(-SKIP_S)} />
      ) : null}
      <IconButton
        icon={paused ? Play : Pause}
        label={paused ? t("media.resumeShort") : t("media.pause")}
        variant={compact ? "secondary" : "default"}
        size={compact ? "default" : "lg"}
        onClick={() => control("toggle", { state: paused ? "playing" : "paused" })}
      />
      {can("seek") ? (
        <IconButton icon={RotateCw} label={t("media.forward10")} onClick={() => seekBy(SKIP_S)} />
      ) : null}
      {can("next_previous") ? <IconButton icon={SkipForward} label={t("media.next")} onClick={() => control("next")} /> : null}
      {!compact && repeat !== null ? (
        <IconButton
          icon={repeat === "track" ? Repeat1 : Repeat}
          label={t(`media.repeat.${repeat}`)}
          pressed={repeat !== "off"}
          onClick={() => run(`${entity.plugin}.repeat`, { mode: NEXT_REPEAT[repeat] }, { repeat: NEXT_REPEAT[repeat] })}
        />
      ) : null}
      {!compact && can("stop") ? (
        <IconButton
          icon={Square}
          label={t("media.stop")}
          onClick={() => {
            control("stop");
            onStop?.();
          }}
        />
      ) : null}
    </div>
  );
}
