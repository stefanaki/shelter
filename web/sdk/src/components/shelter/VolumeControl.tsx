// A media_player's volume (docs/ui.md §6).
import { SpeakerHighIcon, SpeakerXIcon } from "@phosphor-icons/react";
import type { EntityOut } from "../../api.gen";
import { useAction } from "../../hooks";
import { playerValue } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { IconButton } from "./IconButton";
import { RangeSlider } from "./RangeSlider";

export function VolumeControl({ entity }: { entity: EntityOut }) {
  const t = useMediaT();
  const call = useAction();
  const v = playerValue(entity);
  if (!v || !entity.capabilities.includes("volume") || v.volume == null) return null;
  const muted = v.muted ?? false;
  const send = (args: { level?: number; muted?: boolean }) =>
    void call(
      "media.volume",
      { player: entity.id, ...args },
      { entityId: entity.id, patch: { volume: args.level ?? v.volume, muted: args.muted ?? muted } },
    ).catch(() => undefined);
  return (
    <div className="flex min-w-0 items-end gap-2">
      {entity.capabilities.includes("mute") ? (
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
          value={v.volume}
          onCommit={(level) => send({ level })}
        />
      </div>
    </div>
  );
}
