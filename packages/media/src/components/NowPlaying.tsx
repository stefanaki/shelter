// What a media player plays, with its full controls (docs/ui.md §10.2). `children` is what
// the plugin adds below (its queue).
import { Choices, isLive, type Entity } from "@shelter/sdk";
import type { ReactNode } from "react";
import { usePlayerOutputs, whereItPlays } from "../audio";
import { isActive, playerValue } from "../media";
import { useMediaT } from "../messages";
import { media } from "../operations";
import { MediaArt } from "./MediaArt";
import { PlayerControls } from "./PlayerControls";
import { SeekBar } from "./SeekBar";
import { VolumeControl } from "./VolumeControl";

const OFF = "__off";

export interface NowPlayingProps {
  entity: Entity;
  /** After Stop (the dialog closes). */
  onStop?(): void;
  children?: ReactNode;
}

export function NowPlaying({ entity, onStop, children }: NowPlayingProps) {
  const t = useMediaT();
  const { outputs, active: output } = usePlayerOutputs(entity.id);
  const v = playerValue(entity);
  if (!v || !isActive(v)) {
    const idle = !isLive(entity)
      ? t("entity.unavailable")
      : !v || v.state === "off"
        ? t("media.off")
        : t("media.idle");
    return (
      <div className="flex min-w-0 flex-col gap-4" data-now-playing={entity.id}>
        <p className="text-sm text-muted-foreground">{idle}</p>
        {children}
      </div>
    );
  }
  const item = v.item ?? null; // null: a stream source shown live, named by `title`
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
  const audio = v.audio_tracks ?? [];
  const subtitles = v.subtitles ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-4" data-now-playing={entity.id}>
      <div className="flex min-w-0 flex-col items-center gap-3 text-center">
        {item ? <MediaArt item={item} size="lg" /> : null}
        <div className="flex w-full min-w-0 flex-col gap-1">
          <h2 className="truncate text-lg font-semibold">
            {item?.title ?? v.title}
          </h2>
          <p className="truncate text-sm text-muted-foreground">
            {[
              item?.subtitle,
              t("media.on", { player: whereItPlays(entity, output) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>
      {item ? <SeekBar entity={entity} /> : null}
      <PlayerControls entity={entity} onStop={onStop} />
      <VolumeControl entity={entity} />
      {outputs.length > 1 ? (
        <Labelled label={t("audio.output")}>
          <Choices
            label={t("audio.output")}
            choices={outputs.map((o) => ({ id: o.id, label: o.name }))}
            selected={output?.id ?? null}
            onSelect={(id) =>
              void media
                .call(id, "media.audio_output.set_output", {})
                .catch(() => undefined)
            }
          />
        </Labelled>
      ) : null}
      {audio.length > 1 ? (
        <Labelled label={t("player.audio")}>
          <Choices
            label={t("player.audio")}
            choices={audio.map((a) => ({ id: a.id, label: a.label }))}
            selected={v.audio_track ?? null}
            onSelect={(id) => select("audio", id)}
          />
        </Labelled>
      ) : null}
      {subtitles.length > 0 ? (
        <Labelled label={t("player.subtitles")}>
          <Choices
            label={t("player.subtitles")}
            choices={[
              { id: OFF, label: t("player.off") },
              ...subtitles.map((s) => ({ id: s.id, label: s.label })),
            ]}
            selected={v.subtitle ?? OFF}
            onSelect={(id) => select("subtitle", id === OFF ? null : id)}
          />
        </Labelled>
      ) : null}
      {children}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
      {children}
    </div>
  );
}
