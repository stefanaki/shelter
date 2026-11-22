// Search the account's Spotify: one query finds songs, albums, artists and playlists; the
// choices pick which of them show.
import {
  Choices,
  EmptyState,
  ErrorState,
  LoadingState,
  MediaGrid,
  SearchField,
  Stack,
  Text,
  useMediaSearch,
  type MediaList,
} from "@shelter/sdk";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";
import { Tracks, type ItemHandlers } from "./Sections";

const KINDS = ["track", "album", "artist", "playlist"] as const;
type Kind = (typeof KINDS)[number];
const KIND_LABEL: Record<Kind, MessageKey> = {
  track: "kind.track",
  album: "kind.album",
  artist: "kind.artist",
  playlist: "kind.playlist",
};

export function SearchView({
  source,
  text,
  onSearch,
  ...on
}: { source: string; text: string; onSearch(text: string): void } & ItemHandlers) {
  const t = useT();
  const found = useMediaSearch(source, text || null);
  return (
    <Stack gap={4}>
      <SearchField
        label={t("search.label")}
        placeholder={t("search.placeholder")}
        maxLength={200}
        defaultValue={text}
        onSearch={onSearch}
      />
      {!text ? <Text role="muted">{t("search.hint")}</Text> : null}
      {text && found.error !== null ? <ErrorState title={t("failed")} message={found.error} onRetry={found.reload} /> : null}
      {text && found.loading && found.items.length === 0 ? <LoadingState /> : null}
      {text && (found.items.length > 0 || (!found.loading && found.error === null)) ? <Results text={text} found={found} {...on} /> : null}
    </Stack>
  );
}

function Results({ text, found, ...on }: { text: string; found: MediaList } & ItemHandlers) {
  const t = useT();
  const kinds = KINDS.filter((k) => found.items.some((i) => i.kind === k));
  const [picked, setPicked] = useState<Kind | null>(null);
  const kind = picked && kinds.includes(picked) ? picked : kinds[0];
  if (!kind) return <EmptyState icon={MagnifyingGlassIcon} title={t("search.none", { text })} />;
  const shown = found.items.filter((i) => i.kind === kind);
  const more = found.more ?? undefined;
  return (
    <Stack gap={4}>
      <Choices
        label={t("search.kinds")}
        choices={kinds.map((k) => ({ id: k, label: t(KIND_LABEL[k]) }))}
        selected={kind}
        onSelect={(id) => setPicked(id as Kind)}
      />
      {kind === "track" ? <Tracks items={shown} more={more} {...on} /> : <MediaGrid items={shown} onSelect={on.onOpen} onMore={more} />}
    </Stack>
  );
}
