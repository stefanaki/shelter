// A media player's transport buttons, by what the player can do (its `features`). The full
// set adds stop, and shuffle and repeat when the player's state has them.
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  RepeatOnceIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  StopIcon,
} from "@phosphor-icons/react";
import { IconButton, type Entity } from "@shelter/sdk";
import { livePosition, playerValue } from "../media";
import { useMediaT } from "../messages";
import { media } from "../operations";
import type {
  MediaOperations,
  MediaPlayerControlArgs,
  PlayerState,
} from "../types.gen";
import { SKIP_S, useSeek } from "./SeekBar";

type RepeatMode = NonNullable<PlayerState["repeat"]>;
type TransportOp =
  "media.player.control" | "media.player.shuffle" | "media.player.repeat";
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = {
  off: "context",
  context: "track",
  track: "off",
};

export interface PlayerControlsProps {
  entity: Entity;
  /** Only skip, seek and play/pause, for a card. */
  compact?: boolean;
  /** After Stop (a dialog closes). */
  onStop?(): void;
}

export function PlayerControls({
  entity,
  compact,
  onStop,
}: PlayerControlsProps) {
  const t = useMediaT();
  const seek = useSeek(entity.id);
  const v = playerValue(entity);
  if (!v) return null;
  const features = v.features ?? {};
  const skip = features.skip ?? false;
  // A stream source shown live (a camera) has no position to seek in.
  const seekable = (features.seek ?? false) && !v.stream_source;
  const run = <Op extends TransportOp>(
    op: Op,
    args: MediaOperations[Op]["args"],
    patch?: Partial<PlayerState>,
  ) =>
    void media
      .call(
        entity.id,
        op,
        args,
        patch ? { optimistic: { entityId: entity.id, patch } } : undefined,
      )
      .catch(() => undefined);
  const control = (
    command: MediaPlayerControlArgs["command"],
    patch?: Partial<PlayerState>,
  ) => run("media.player.control", { command }, patch);
  const seekBy = (seconds: number) =>
    seek(Math.min(v.duration ?? Infinity, livePosition(v) + seconds));
  const paused = v.state === "paused";
  const repeat = v.repeat ?? null;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-center gap-1">
      {!compact && v.shuffle != null ? (
        <IconButton
          icon={ShuffleIcon}
          label={t("media.shuffle")}
          pressed={v.shuffle}
          onClick={() =>
            run(
              "media.player.shuffle",
              { on: !v.shuffle },
              { shuffle: !v.shuffle },
            )
          }
        />
      ) : null}
      {skip ? (
        <IconButton
          icon={SkipBackIcon}
          label={t("media.previous")}
          onClick={() => control("previous")}
        />
      ) : null}
      {seekable ? (
        <IconButton
          icon={ArrowCounterClockwiseIcon}
          label={t("media.back10")}
          onClick={() => seekBy(-SKIP_S)}
        />
      ) : null}
      <IconButton
        icon={paused ? PlayIcon : PauseIcon}
        label={paused ? t("media.resumeShort") : t("media.pause")}
        variant={compact ? "secondary" : "default"}
        size={compact ? "default" : "lg"}
        onClick={() =>
          control("toggle", { state: paused ? "playing" : "paused" })
        }
      />
      {seekable ? (
        <IconButton
          icon={ArrowClockwiseIcon}
          label={t("media.forward10")}
          onClick={() => seekBy(SKIP_S)}
        />
      ) : null}
      {skip ? (
        <IconButton
          icon={SkipForwardIcon}
          label={t("media.next")}
          onClick={() => control("next")}
        />
      ) : null}
      {!compact && repeat !== null ? (
        <IconButton
          icon={repeat === "track" ? RepeatOnceIcon : RepeatIcon}
          label={t(`media.repeat.${repeat}`)}
          pressed={repeat !== "off"}
          onClick={() =>
            run(
              "media.player.repeat",
              { mode: NEXT_REPEAT[repeat] },
              { repeat: NEXT_REPEAT[repeat] },
            )
          }
        />
      ) : null}
      {!compact && (features.stop ?? false) ? (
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
