// Where playback is in what a media_player plays, ticking while it plays. A player that can
// seek gets a slider (on the TV, left and right jump 10 s); one that cannot, a progress bar.
import { useState } from "react";
import type { EntityOut } from "../../api.gen";
import { useAction } from "../../hooks";
import { clock, livePosition, playerValue } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { useNow } from "../../time";
import { cn } from "../../lib/utils";
import { Progress } from "../ui/progress";
import { Slider } from "../ui/slider";
import { FOCUS_RING, useTvFocus } from "./focus";

export const SKIP_S = 10;

/** Seek a player to `position` seconds, showing it there at once. */
export function useSeek(player: string) {
  const call = useAction();
  return (position: number) => {
    const to = Math.max(0, Math.round(position));
    void call(
      "media.seek",
      { player, position: to },
      { entityId: player, patch: { position: to, position_at: Date.now() / 1000 } },
    ).catch(() => undefined);
  };
}

export function SeekBar({ entity }: { entity: EntityOut }) {
  const t = useMediaT();
  const v = playerValue(entity);
  const now = useNow(1000);
  const seek = useSeek(entity.id);
  const [draft, setDraft] = useState<number | null>(null);
  const seekable = entity.capabilities.includes("seek");
  const duration = v?.duration ?? 0;
  const pos = v ? (draft ?? livePosition(v, now.getTime())) : 0;
  const focus = useTvFocus<HTMLDivElement>({
    disabled: !seekable || !duration,
    onPress: () => undefined,
    onArrowPress: (direction) => {
      if (direction !== "left" && direction !== "right") return true;
      seek(Math.min(duration, pos + (direction === "right" ? SKIP_S : -SKIP_S)));
      return false; // seek, don't move focus
    },
  });
  if (!v || !duration) return null;
  return (
    <div ref={focus.ref} {...focus.focusProps} className={cn("flex min-w-0 flex-col gap-1.5 rounded-md", FOCUS_RING)}>
      {seekable ? (
        <Slider
          aria-label={t("media.position")}
          min={0}
          max={Math.round(duration)}
          step={1}
          value={[Math.round(pos)]}
          onValueChange={([p]) => p !== undefined && setDraft(p)}
          onValueCommit={([p]) => {
            setDraft(null);
            if (p !== undefined) seek(p);
          }}
          // A drag the browser cancels ends with no commit; follow the player again.
          onPointerCancel={() => setDraft(null)}
          onLostPointerCapture={() => setDraft(null)}
        />
      ) : (
        <Progress value={Math.min(100, (pos / duration) * 100)} aria-label={t("media.position")} className="h-1.5" />
      )}
      <div className="flex justify-between gap-2 font-mono text-xs tabular-nums text-muted-foreground">
        <span>{clock(pos)}</span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}
