// A media player's volume (docs/ui.md §6): none while its state has no `volume`, and a mute
// button while it has `muted`.
import { SpeakerHighIcon, SpeakerXIcon } from "@phosphor-icons/react";
import { IconButton, RangeSlider, type Entity } from "@shelter/sdk";
import { playerValue } from "../media";
import { useMediaT } from "../messages";
import { media } from "../operations";

export function VolumeControl({ entity }: { entity: Entity }) {
  const t = useMediaT();
  const v = playerValue(entity);
  if (v?.volume == null) return null;
  const volume = v.volume;
  const muted = v.muted ?? false;
  const send = (args: { level?: number; muted?: boolean }) =>
    void media
      .call(entity.id, "media.player.volume", args, {
        optimistic: {
          entityId: entity.id,
          patch: { volume: args.level ?? volume, muted: args.muted ?? v.muted },
        },
      })
      .catch(() => undefined);
  return (
    <div className="flex min-w-0 items-end gap-2">
      {v.muted != null ? (
        <IconButton
          icon={muted ? SpeakerXIcon : SpeakerHighIcon}
          label={muted ? t("media.unmute") : t("media.mute")}
          pressed={muted}
          onClick={() => send({ muted: !muted })}
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <RangeSlider
          entity={entity}
          range="volume"
          label={t("media.volume")}
          value={volume}
          onCommit={(level) => send({ level })}
        />
      </div>
    </div>
  );
}
