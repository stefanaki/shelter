// A media_player's transport buttons, by what the player can do. The full set adds stop, and
// shuffle and repeat when the player's state has them.
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, PauseIcon, PlayIcon, RepeatIcon, RepeatOnceIcon, ShuffleIcon, SkipBackIcon, SkipForwardIcon, StopIcon } from "@phosphor-icons/react";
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
  // A camera shown live (`video`) has no position to seek in.
  const can = (capability: string) => entity.capabilities.includes(capability) && !(capability === "seek" && v.video);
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
          icon={ShuffleIcon}
          label={t("media.shuffle")}
          pressed={v.shuffle}
          onClick={() => run("media.shuffle", { on: !v.shuffle }, { shuffle: !v.shuffle })}
        />
      ) : null}
      {can("next_previous") ? <IconButton icon={SkipBackIcon} label={t("media.previous")} onClick={() => control("previous")} /> : null}
      {can("seek") ? (
        <IconButton icon={ArrowCounterClockwiseIcon} label={t("media.back10")} onClick={() => seekBy(-SKIP_S)} />
      ) : null}
      <IconButton
        icon={paused ? PlayIcon : PauseIcon}
        label={paused ? t("media.resumeShort") : t("media.pause")}
        variant={compact ? "secondary" : "default"}
        size={compact ? "default" : "lg"}
        onClick={() => control("toggle", { state: paused ? "playing" : "paused" })}
      />
      {can("seek") ? (
        <IconButton icon={ArrowClockwiseIcon} label={t("media.forward10")} onClick={() => seekBy(SKIP_S)} />
      ) : null}
      {can("next_previous") ? <IconButton icon={SkipForwardIcon} label={t("media.next")} onClick={() => control("next")} /> : null}
      {!compact && repeat !== null ? (
        <IconButton
          icon={repeat === "track" ? RepeatOnceIcon : RepeatIcon}
          label={t(`media.repeat.${repeat}`)}
          pressed={repeat !== "off"}
          onClick={() => run("media.repeat", { mode: NEXT_REPEAT[repeat] }, { repeat: NEXT_REPEAT[repeat] })}
        />
      ) : null}
      {!compact && can("stop") ? (
        <IconButton
          icon={StopIcon}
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
