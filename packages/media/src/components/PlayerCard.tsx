// A media player's card body (docs/ui.md §10.3): art, title, where its sound goes and
// play/pause; wider, the position; taller, the transport buttons. A player that shows its
// sound (`spectrum`) does so while it plays or is paused, as tall as the card leaves room for,
// in place of the position on a short card. The full controls are in the detail.
import { MusicNotesIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import {
  IconButton,
  Inline,
  isLive,
  Stack,
  Text,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import { usePlayerOutputs } from "../audio";
import { isActive, playerValue } from "../media";
import { useMediaT } from "../messages";
import { media } from "../operations";
import { MediaArt } from "./MediaArt";
import { PlayerControls } from "./PlayerControls";
import { SeekBar } from "./SeekBar";
import { Spectrum } from "./Spectrum";

/** Art from this width; the position from WIDE; the transport row from TALL. */
const ART = 3;
const WIDE = 4;
const TALL = 3;

export function PlayerCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useMediaT();
  const v = playerValue(entity);
  const { active: output } = usePlayerOutputs(entity.id);
  const active = v !== null && isActive(v);
  const item = active ? v.item : null;
  // A camera shown live has no item: its name is the title, and it has no position.
  const title = item?.title ?? (active ? v.title : null);
  const live = active && !!v.stream_source;
  const paused = v?.state === "paused";
  const toggle = () =>
    void media
      .call(
        entity.id,
        "media.player.control",
        { command: "toggle" },
        {
          optimistic: {
            entityId: entity.id,
            patch: { state: paused ? "playing" : "paused" },
          },
        },
      )
      .catch(() => undefined);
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
  // Paused, it rests in place, so the card keeps its layout; it watches only while it plays.
  // Buffering between tracks keeps it watching, so the recording does not restart each track.
  const sound = active && (v.features?.spectrum ?? false);
  return (
    <Stack gap={3} grow>
      <Inline gap={3}>
        {size.w >= ART && item ? (
          <MediaArt item={item} shape="square" size="sm" />
        ) : null}
        {size.w >= ART && !item ? <NoArt /> : null}
        <Stack gap={0} grow>
          <Text role="body" truncate>
            {title ?? status}
          </Text>
          <Text role="meta" truncate>
            {[
              item?.subtitle,
              title && status,
              output && t("media.on", { player: output.name }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Stack>
        {active && !tall ? (
          <IconButton
            icon={paused ? PlayIcon : PauseIcon}
            label={paused ? t("media.resumeShort") : t("media.pause")}
            variant="secondary"
            onClick={toggle}
          />
        ) : null}
      </Inline>
      {sound ? (
        <Spectrum
          channel={`${entity.connection}.spectrum`}
          topic={entity.id}
          label={t("media.spectrum")}
          paused={paused}
          fill
        />
      ) : null}
      {active && !live && size.w >= WIDE && (tall || !sound) ? (
        <SeekBar entity={entity} />
      ) : null}
      {active && tall ? <PlayerControls entity={entity} compact /> : null}
    </Stack>
  );
}

function NoArt() {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
      <MusicNotesIcon className="h-5 w-5" aria-hidden />
    </span>
  );
}
