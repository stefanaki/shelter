// One album, playlist, artist or track: its art and facts, play and shuffle-play, save, and
// its sections (an album's tracks, an artist's popular tracks and albums).
import {
  ErrorState,
  IconButton,
  Inline,
  LoadingState,
  MediaArt,
  PageHeader,
  Stack,
  Text,
  useMediaDetail,
  type MediaItem,
} from "@shelter/sdk";
import { ArrowLeftIcon, PlayIcon, ShuffleIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { ItemSection, SaveButton, type ItemHandlers } from "./Sections";

export function ItemView({ source, id, onBack, ...on }: { source: string; id: string; onBack(): void } & ItemHandlers) {
  const t = useT();
  const detail = useMediaDetail(source, id);
  const back = <IconButton icon={ArrowLeftIcon} label={t("back")} onClick={onBack} />;
  if (detail.error !== null && !detail.data) {
    return (
      <Stack gap={4}>
        <Inline>{back}</Inline>
        <ErrorState title={t("failed")} message={detail.error} onRetry={detail.reload} />
      </Stack>
    );
  }
  if (!detail.data) return <LoadingState />;
  const { item, year, genres = [], overview, sections = [] } = detail.data;
  const facts = [item.subtitle, year, ...genres.slice(0, 3)].filter(Boolean).join(" · ");
  return (
    <Stack gap={6}>
      <Stack gap={3}>
        <Inline>{back}</Inline>
        <Inline gap={4} align="end" wrap>
          <MediaArt item={item} size="lg" marks={false} />
          <Stack gap={3} grow>
            <PageHeader title={item.title} description={facts || undefined} />
            <Actions item={item} {...on} />
          </Stack>
        </Inline>
        {overview ? <Text role="muted">{overview}</Text> : null}
      </Stack>
      {sections.map((section) => (
        <ItemSection key={section.id} section={section} {...on} />
      ))}
    </Stack>
  );
}

function Actions({ item, playback, saved: savedOf, onSave }: { item: MediaItem } & ItemHandlers) {
  const t = useT();
  const saved = savedOf(item);
  if (!item.playable) return null;
  return (
    <Inline gap={2}>
      <IconButton icon={PlayIcon} label={t("item.play")} variant="default" size="lg" onClick={() => playback.play(item)} />
      {item.kind !== "track" ? (
        <IconButton icon={ShuffleIcon} label={t("item.shuffle")} variant="secondary" size="lg" onClick={() => playback.shufflePlay(item)} />
      ) : null}
      {saved !== null ? <SaveButton saved={saved} onClick={() => onSave(item)} /> : null}
    </Inline>
  );
}
