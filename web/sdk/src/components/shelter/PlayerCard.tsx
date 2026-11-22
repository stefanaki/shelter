// A media player's card body (docs/ui.md §10.3): art, title, where its sound goes and
// play/pause; wider, the position; taller, the transport buttons. A player that shows its
// sound (`spectrum`) does so while it plays or is paused, as tall as the card leaves room for,
// in place of the position on a short card. The full controls are in the detail.
import { MusicNotesIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import type { EntityOut } from "../../api.gen";
import { isLive, useAction } from "../../hooks";
import type { CardSize } from "../../index";
import { usePlayerOutputs } from "../../media/audio";
import { isActive, playerValue } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { IconButton } from "./IconButton";
import { Inline, Stack, Text } from "./layout";
import { MediaArt } from "./MediaArt";
import { PlayerControls } from "./PlayerControls";
import { SeekBar } from "./SeekBar";
import { Spectrum } from "./Spectrum";

/** Art from this width; the position from WIDE; the transport row from TALL. */
const ART = 3;
const WIDE = 4;
const TALL = 3;

export function PlayerCard({ entity, size }: { entity: EntityOut; size: CardSize }) {
  const t = useMediaT();
  const call = useAction();
  const v = playerValue(entity);
  const { active: output } = usePlayerOutputs(entity.id);
  const active = v !== null && isActive(v);
  const item = active ? v.item : null;
  // A camera shown live has no item: its name is the title, and it has no position.
  const title = item?.title ?? (active ? v.title : null);
  const live = active && !!v.video;
  const paused = v?.state === "paused";
  const toggle = () =>
    void call(
      "media.control",
      { player: entity.id, command: "toggle" },
      { entityId: entity.id, patch: { state: paused ? "playing" : "paused" } },
    ).catch(() => undefined);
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
  const sound = active && entity.capabilities.includes("spectrum");
  return (
    <Stack gap={3} grow>
      <Inline gap={3}>
        {size.w >= ART && item ? <MediaArt item={item} shape="square" size="sm" marks={false} /> : null}
        {size.w >= ART && !item ? <NoArt /> : null}
        <Stack gap={0} grow>
          <Text role="body" truncate>
            {title ?? status}
          </Text>
          <Text role="meta" truncate>
            {[item?.subtitle, title && status, output && t("media.on", { player: output.name })].filter(Boolean).join(" · ")}
          </Text>
        </Stack>
        {active && !tall ? (
          <IconButton icon={paused ? PlayIcon : PauseIcon} label={paused ? t("media.resumeShort") : t("media.pause")} variant="secondary" onClick={toggle} />
        ) : null}
      </Inline>
      {sound ? <Spectrum channel={`${entity.connection}.spectrum`} topic={entity.id} label={t("media.spectrum")} paused={paused} fill /> : null}
      {active && !live && size.w >= WIDE && (tall || !sound) ? <SeekBar entity={entity} /> : null}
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
