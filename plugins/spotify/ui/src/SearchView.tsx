// Search the account's Spotify: one query finds songs, albums, artists and playlists; the
// choices pick which of them show.
import {
  Choices,
  EmptyState,
  ErrorState,
  IconButton,
  Inline,
  Input,
  LoadingState,
  MediaGrid,
  Stack,
  Text,
  useHubQuery,
  type MediaItem,
  type MediaPage,
} from "@shelter/sdk";
import { Search } from "lucide-react";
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
  const [draft, setDraft] = useState(text);
  const found = useHubQuery<MediaPage>("media.search", text ? { source, query: text } : null);
  return (
    <Stack gap={4}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const asked = draft.trim();
          if (asked) onSearch(asked);
        }}
      >
        <Inline gap={2}>
          <Input
            type="search"
            aria-label={t("search.label")}
            placeholder={t("search.placeholder")}
            value={draft}
            maxLength={200}
            onChange={(e) => setDraft(e.target.value)}
          />
          <IconButton icon={Search} label={t("search.go")} type="submit" variant="secondary" />
        </Inline>
      </form>
      {!text ? <Text role="muted">{t("search.hint")}</Text> : null}
      {text && found.error !== null ? <ErrorState title={t("failed")} message={found.error} onRetry={found.reload} /> : null}
      {text && found.loading ? <LoadingState /> : null}
      {text && found.data ? <Results text={text} items={found.data.items} {...on} /> : null}
    </Stack>
  );
}

function Results({ text, items, ...on }: { text: string; items: readonly MediaItem[] } & ItemHandlers) {
  const t = useT();
  const kinds = KINDS.filter((k) => items.some((i) => i.kind === k));
  const [picked, setPicked] = useState<Kind | null>(null);
  const kind = picked && kinds.includes(picked) ? picked : kinds[0];
  if (!kind) return <EmptyState icon={Search} title={t("search.none", { text })} />;
  const shown = items.filter((i) => i.kind === kind);
  return (
    <Stack gap={4}>
      <Choices
        label={t("search.kinds")}
        choices={kinds.map((k) => ({ id: k, label: t(KIND_LABEL[k]) }))}
        selected={kind}
        onSelect={(id) => setPicked(id as Kind)}
      />
      {kind === "track" ? <Tracks items={shown} {...on} /> : <MediaGrid items={shown} onSelect={on.onOpen} />}
    </Stack>
  );
}
