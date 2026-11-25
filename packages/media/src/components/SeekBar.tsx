// Where playback is in what a media player plays, ticking while it plays. A player that can
// seek gets a slider; one that cannot, a progress bar.
import { useNow, type Entity } from "@shelter/sdk";
import { Progress } from "@shelter/sdk/ui/progress";
import { Slider } from "@shelter/sdk/ui/slider";
import { useState } from "react";
import { clock, livePosition, playerValue } from "../media";
import { useMediaT } from "../messages";
import { media } from "../operations";

export const SKIP_S = 10;

/** Seek a player to `position` seconds, showing it there at once. */
export function useSeek(player: string) {
  return (position: number) => {
    const to = Math.max(0, Math.round(position));
    void media
      .call(
        player,
        "media.player.seek",
        { position: to },
        {
          optimistic: {
            entityId: player,
            patch: { position: to, position_at: Date.now() / 1000 },
          },
        },
      )
      .catch(() => undefined);
  };
}

export function SeekBar({ entity }: { entity: Entity }) {
  const t = useMediaT();
  const v = playerValue(entity);
  const now = useNow(1000);
  const seek = useSeek(entity.id);
  const [draft, setDraft] = useState<number | null>(null);
  const seekable = v?.features?.seek ?? false;
  const duration = v?.duration ?? 0;
  const pos = v ? (draft ?? livePosition(v, now.getTime())) : 0;
  if (!v || !duration) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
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
        <Progress
          value={Math.min(100, (pos / duration) * 100)}
          aria-label={t("media.position")}
          className="h-1.5"
        />
      )}
      <div className="flex justify-between gap-2 font-mono text-xs tabular-nums text-muted-foreground">
        <span>{clock(pos)}</span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}
