// Search: the toolbar's hits as the person types, and the results place. Its chips pick a
// kind; All shows each kind as a shelf, and one kind is a grid that pages.
import {
  MediaRow,
  MediaRowSkeleton,
  SearchHits,
  shapeOf,
  useMediaSearch,
  type MediaList,
} from "@shelter/media";
import {
  Choices,
  EmptyState,
  formatNumber,
  PageHeader,
  Stack,
  useLocale,
  usePageRoute,
} from "@shelter/sdk";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { Items } from "./LibraryView";
import { useOpen, useSource } from "./nav";
import type { MediaItem } from "./types.gen";
import { marks } from "./WatchedMarks";

const HITS = 6;
const KINDS = ["movie", "series", "episode", "collection"] as const;
type Kind = (typeof KINDS)[number];
const ALL = "all";

/** The popover's rows for the text typed: the first hits of every kind. */
export function Hits({ text }: { text: string }) {
  const found = useMediaSearch(useSource(), text);
  return (
    <SearchHits
      items={found.items}
      loading={found.loading}
      limit={HITS}
      onSelect={useOpen()}
    />
  );
}

export function SearchView({
  source,
  text,
  kind,
}: {
  source: string;
  text: string;
  kind: string | null;
}) {
  const t = useT();
  const route = usePageRoute();
  const locale = useLocale();
  const open = useOpen();
  // Each kind on its own, so each has its total for its chip and its grid.
  const lists: Record<Kind, MediaList> = {
    movie: useMediaSearch(source, text, ["movie"]),
    series: useMediaSearch(source, text, ["series"]),
    episode: useMediaSearch(source, text, ["episode"]),
    collection: useMediaSearch(source, text, ["collection"]),
  };
  const one = KINDS.find((k) => k === kind) ?? null;
  const pick = (to: Kind | null) =>
    route.replace(["search", text, ...(to ? [to] : [])]);
  const label = (k: Kind) => {
    const total = lists[k].loading
      ? null
      : (lists[k].total ?? lists[k].items.length);
    const name = t(`jf.kind.${k}`);
    return total === null
      ? name
      : t("jf.chip", { label: name, count: formatNumber(total, locale) });
  };
  return (
    <Stack gap={4}>
      <PageHeader
        title={t("jf.results", { text })}
        crumbs={[
          { label: t("jf.home"), path: [] },
          { label: t("jf.searched", { text }), path: ["search", text] },
        ]}
        back={[]}
      />
      <Choices
        label={t("jf.kind")}
        choices={[
          { id: ALL, label: t("jf.all") },
          ...KINDS.map((k) => ({ id: k, label: label(k) })),
        ]}
        selected={one ?? ALL}
        onSelect={(id) => pick(KINDS.find((k) => k === id) ?? null)}
      />
      {one ? (
        <Items
          list={lists[one]}
          none={t("jf.noResults")}
          shape={shapeOf(one)}
        />
      ) : (
        <AllKinds lists={lists} onOpen={open} onKind={pick} />
      )}
    </Stack>
  );
}

/** Each kind that found something as a shelf; "See all" picks its chip. */
function AllKinds({
  lists,
  onOpen,
  onKind,
}: {
  lists: Record<Kind, MediaList>;
  onOpen(item: MediaItem): void;
  onKind(kind: Kind): void;
}) {
  const t = useT();
  if (KINDS.every((k) => !lists[k].loading && lists[k].items.length === 0)) {
    return <EmptyState icon={MagnifyingGlassIcon} title={t("jf.noResults")} />;
  }
  return (
    <Stack gap={6}>
      {KINDS.map((k) =>
        lists[k].items.length > 0 ? (
          <MediaRow
            key={k}
            title={t(`jf.kind.${k}`)}
            items={lists[k].items}
            onSelect={onOpen}
            overlay={marks}
            onMore={() => onKind(k)}
          />
        ) : lists[k].loading ? (
          <MediaRowSkeleton key={k} shape={shapeOf(k)} tiles={6} />
        ) : null,
      )}
    </Stack>
  );
}
