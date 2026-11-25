import { media, playerValue } from "@shelter/media";
import { IconButton, type Entity } from "@shelter/sdk";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@shelter/sdk/ui/dropdown-menu";
import { SubtitlesIcon } from "@phosphor-icons/react";
import { useHub } from "../core/hub";

const OFF = "__off";

/** Audio and subtitles: the player's own tracks, chosen through the hub, which reloads the
 * stream when only the source can make the change. */
export function Tracks({ entity }: { entity: Entity }) {
  const t = useHub((s) => s.t);
  const v = playerValue(entity);
  const audio = v?.audio_tracks ?? [];
  const subtitles = v?.subtitles ?? [];
  if (audio.length < 2 && subtitles.length === 0) return null;
  const select = (kind: "audio" | "subtitle", track: string | null) =>
    void media
      .call(
        entity.id,
        "media.player.select_track",
        { kind, track },
        {
          optimistic: {
            entityId: entity.id,
            patch:
              kind === "audio" ? { audio_track: track } : { subtitle: track },
          },
        },
      )
      .catch(() => undefined);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          icon={SubtitlesIcon}
          label={t("player.tracks")}
          variant="ghost"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" side="top">
        {audio.length > 1 && (
          <>
            <DropdownMenuLabel>{t("player.audio")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={v?.audio_track ?? ""}
              onValueChange={(id) => select("audio", id)}
            >
              {audio.map((a) => (
                <DropdownMenuRadioItem key={a.id} value={a.id}>
                  {a.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
        {audio.length > 1 && subtitles.length > 0 && <DropdownMenuSeparator />}
        {subtitles.length > 0 && (
          <>
            <DropdownMenuLabel>{t("player.subtitles")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={v?.subtitle ?? OFF}
              onValueChange={(id) => select("subtitle", id === OFF ? null : id)}
            >
              <DropdownMenuRadioItem value={OFF}>
                {t("player.off")}
              </DropdownMenuRadioItem>
              {subtitles.map((s) => (
                <DropdownMenuRadioItem key={s.id} value={s.id}>
                  {s.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
