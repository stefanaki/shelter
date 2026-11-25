// Search: the toolbar's hits as the person types (songs first), and the results place. Its
// chips pick a kind; All shows a top result, five songs and a shelf of each other kind, and one
// kind is a list that pages through `kinds`.
import {
  MediaArt,
  MediaRow,
  MediaRowSkeleton,
  SearchHits,
  useMediaSearch,
  type MediaItem,
  type MediaList,
} from "@shelter/media";
import {
  Choices,
  cn,
  EmptyState,
  ErrorState,
  FOCUS_RING,
  PageHeader,
  Section,
  Stack,
  Text,
  usePageRoute,
} from "@shelter/sdk";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useT, type MessageKey } from "./i18n";
import { useLibrary } from "./play";
import { Listed, SeeAll, Tracks, type ItemHandlers } from "./Sections";

const KINDS = ["track", "album", "artist", "playlist"] as const;
type Kind = (typeof KINDS)[number];
const KIND_LABEL: Record<Kind, MessageKey> = {
  track: "kind.track",
  album: "kind.album",
  artist: "kind.artist",
  playlist: "kind.playlist",
};
const ONE_LABEL: Record<Kind, MessageKey> = {
  track: "one.track",
  album: "one.album",
  artist: "one.artist",
  playlist: "one.playlist",
};
const ALL = "all";
/** The popover's songs, then this many of each other kind. */
const HIT_SONGS = 4;
const HIT_OTHERS = 2;
const SONGS = 5;

const ofKind = (items: readonly MediaItem[], kind: Kind) =>
  items.filter((i) => i.kind === kind);

/** The popover's rows: up to four songs, then albums, artists and playlists. */
export function Hits({ text }: { text: string }) {
  const { navigate } = usePageRoute();
  const found = useMediaSearch(useLibrary(), text);
  const songs = ofKind(found.items, "track").slice(0, HIT_SONGS);
  const others = KINDS.slice(1).flatMap((k) =>
    ofKind(found.items, k).slice(0, HIT_OTHERS),
  );
  const shown = [...songs, ...others];
  // A hit is a place to go: a song's detail names its album and artist.
  const open = (item: MediaItem) => navigate(["item", item.id]);
  return (
    <SearchHits
      items={shown}
      loading={found.loading}
      limit={shown.length}
      onSelect={open}
    />
  );
}

export function SearchView({
  library,
  text,
  kind,
  ...on
}: { library: string; text: string; kind: string | null } & ItemHandlers) {
  const t = useT();
  const route = usePageRoute();
  const one = KINDS.find((k) => k === kind) ?? null;
  // One kind pages through `kinds`; All is the hits' search, so it shows at once.
  const all = useMediaSearch(library, one ? null : text);
  const only = useMediaSearch(
    library,
    one ? text : null,
    one ? [one] : undefined,
  );
  const pick = (to: Kind | null) =>
    route.replace(["search", text, ...(to ? [to] : [])]);
  return (
    <Stack gap={4}>
      <PageHeader
        title={t("search.results", { text })}
        crumbs={[
          { label: t("nav.home"), path: [] },
          { label: t("search.crumb", { text }), path: ["search", text] },
        ]}
        back={[]}
      />
      <Choices
        label={t("search.kinds")}
        choices={[
          { id: ALL, label: t("search.all") },
          ...KINDS.map((k) => ({ id: k, label: t(KIND_LABEL[k]) })),
        ]}
        selected={one ?? ALL}
        onSelect={(id) => pick(KINDS.find((k) => k === id) ?? null)}
      />
      {one ? (
        <Listed list={only} tracks={one === "track"} {...on} />
      ) : (
        <AllKinds text={text} found={all} onKind={pick} {...on} />
      )}
    </Stack>
  );
}

function AllKinds({
  text,
  found,
  onKind,
  ...on
}: {
  text: string;
  found: MediaList;
  onKind(kind: Kind): void;
} & ItemHandlers) {
  const t = useT();
  if (found.error !== null && found.items.length === 0)
    return (
      <ErrorState
        title={t("failed")}
        message={found.error}
        onRetry={found.reload}
      />
    );
  if (found.loading && found.items.length === 0) {
    return (
      <Stack gap={6}>
        <MediaRowSkeleton shape="square" />
        <MediaRowSkeleton shape="square" />
      </Stack>
    );
  }
  if (found.items.length === 0)
    return (
      <EmptyState
        icon={MagnifyingGlassIcon}
        title={t("search.none", { text })}
      />
    );
  const songs = ofKind(found.items, "track");
  const top = topResult(found.items, text);
  return (
    <Stack gap={6}>
      <div className="grid min-w-0 gap-6 md:grid-cols-3">
        {top ? (
          <Section title={t("search.top")}>
            <TopResult item={top} onOpen={on.onOpen} />
          </Section>
        ) : null}
        {songs.length > 0 ? (
          <div className="min-w-0 md:col-span-2">
            <Section
              title={t("kind.track")}
              actions={<SeeAll onClick={() => onKind("track")} />}
            >
              <Tracks items={songs.slice(0, SONGS)} {...on} />
            </Section>
          </div>
        ) : null}
      </div>
      {KINDS.slice(1).map((k) => {
        const items = ofKind(found.items, k);
        return items.length > 0 ? (
          <MediaRow
            key={k}
            title={t(KIND_LABEL[k])}
            items={items}
            onSelect={on.onOpen}
            onMore={() => onKind(k)}
          />
        ) : null;
      })}
    </Stack>
  );
}

/** What the text names best: an artist, album or playlist of that name, else the first
 * artist, else the first item. */
function topResult(
  items: readonly MediaItem[],
  text: string,
): MediaItem | undefined {
  const named = items.find(
    (i) => i.kind !== "track" && i.title.toLowerCase() === text.toLowerCase(),
  );
  return named ?? items.find((i) => i.kind === "artist") ?? items[0];
}

function TopResult({
  item,
  onOpen,
}: {
  item: MediaItem;
  onOpen(item: MediaItem): void;
}) {
  const t = useT();
  const kind = KINDS.find((k) => k === item.kind);
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={cn(
        "flex w-full min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left hover:bg-accent",
        FOCUS_RING,
      )}
    >
      <MediaArt item={item} size="md" />
      <span className="truncate text-xl font-semibold">{item.title}</span>
      <Text role="muted" truncate>
        {[kind ? t(ONE_LABEL[kind]) : null, item.subtitle]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </button>
  );
}
