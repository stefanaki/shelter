// The library's page (docs/ui.md §10.2): Home, Libraries and Search under one row of tabs,
// and the places they open: an item's detail and a browsed node, each with a way back.
import {
  Choices,
  EmptyState,
  ErrorState,
  Inline,
  Label,
  LoadingState,
  MediaGrid,
  MediaHero,
  MediaRow,
  PageHeader,
  SearchField,
  Stack,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  useMediaBrowse,
  useMediaHome,
  useMediaSearch,
  usePage,
  usePageRoute,
  type BrowseOrder,
  type MediaList,
  type MediaSort,
} from "@shelter/sdk";
import { FilmStripIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { useT } from "./i18n";
import { ItemView } from "./ItemView";
import { BackButton, useOpen } from "./nav";
import { marks, WatchedMarks } from "./WatchedMarks";

type Tab = "home" | "libraries" | "search";
const TABS: readonly Tab[] = ["home", "libraries", "search"];
const SORTS: readonly MediaSort[] = ["title", "added", "released", "rating"];
const UNWATCHED = "unwatched";

export function LibraryPage({ page }: { page: string }) {
  const t = useT();
  const source = usePage(page)?.entities[0];
  const { path } = usePageRoute();
  if (!source) return <EmptyState icon={FilmStripIcon} title={t("jf.noLibrary")} />;
  const [where, arg = null] = path;
  if (where === "item" && arg) return <ItemView key={arg} source={source} item={arg} />;
  if (where === "browse" && arg) return <BrowseView key={arg} source={source} node={arg} />;
  const tab = TABS.find((x) => x === where) ?? "home";
  return (
    <Stack gap={4}>
      <TabBar tab={tab} />
      {tab === "home" && <HomeView source={source} />}
      {tab === "libraries" && <LibrariesView source={source} place={path.slice(1)} />}
      {tab === "search" && <SearchView key={arg} source={source} query={arg} />}
    </Stack>
  );
}

function TabBar({ tab }: { tab: Tab }) {
  const t = useT();
  const route = usePageRoute();
  return (
    <Tabs value={tab} onValueChange={(to) => route.navigate(to === "home" ? [] : [to])}>
      <TabsList>
        {TABS.map((x) => (
          <TabsTrigger key={x} value={x}>
            {t(`jf.${x}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

function HomeView({ source }: { source: string }) {
  const t = useT();
  const home = useMediaHome(source);
  const open = useOpen();
  const route = usePageRoute();
  if (!home.data) return home.error ? <ErrorState message={home.error} onRetry={home.reload} /> : <LoadingState />;
  if (home.data.length === 0) return <EmptyState icon={FilmStripIcon} title={t("jf.empty")} />;
  const hero = home.data.find((s) => s.id === "resume")?.items[0];
  return (
    <Stack gap={6}>
      {hero && (
        <MediaHero item={hero} onSelect={open}>
          <WatchedMarks item={hero} place="hero" />
        </MediaHero>
      )}
      {home.data.map((s) => (
        <MediaRow
          key={s.id}
          title={s.title}
          items={s.items}
          onSelect={open}
          overlay={marks}
          onMore={s.node ? () => route.navigate(["browse", s.node!]) : undefined}
        />
      ))}
    </Stack>
  );
}

/** `place` is [library, sort, "unwatched"], each part optional from the end. */
function LibrariesView({ source, place }: { source: string; place: string[] }) {
  const t = useT();
  const route = usePageRoute();
  const switchId = useId();
  const top = useMediaBrowse(source, null);
  const [library, sortPart, filter] = place;
  const sort = SORTS.find((s) => s === sortPart) ?? "title";
  const unwatched = filter === UNWATCHED;
  const libraries = top.items.filter((i) => i.id.includes(":view:"));
  const shown = libraries.find((l) => l.id === library) ?? libraries[0];
  if (top.loading) return <LoadingState />;
  if (top.error) return <ErrorState message={top.error} onRetry={top.reload} />;
  if (!shown) return <EmptyState icon={FilmStripIcon} title={t("jf.empty")} />;
  const go = (to: { library?: string; sort?: MediaSort; unwatched?: boolean }) => {
    const next = { library: shown.id, sort, unwatched, ...to };
    if (next.library === shown.id && next.sort === sort && next.unwatched === unwatched) return;
    route.navigate(["libraries", next.library, next.sort, ...(next.unwatched ? [UNWATCHED] : [])]);
  };
  return (
    <Stack gap={4}>
      <Choices
        label={t("jf.libraries")}
        choices={libraries.map((l) => ({ id: l.id, label: l.title }))}
        selected={shown.id}
        onSelect={(id) => go({ library: id })}
      />
      <Inline gap={4} wrap>
        <Choices
          label={t("jf.sort")}
          choices={SORTS.map((s) => ({ id: s, label: t(`jf.sort.${s}`) }))}
          selected={sort}
          onSelect={(id) => {
            const picked = SORTS.find((s) => s === id);
            if (picked) go({ sort: picked });
          }}
        />
        <Inline gap={2}>
          <Switch id={switchId} checked={unwatched} onCheckedChange={(on) => go({ unwatched: on })} />
          <Label htmlFor={switchId}>{t("jf.unwatched")}</Label>
        </Inline>
      </Inline>
      <Listed key={shown.id} source={source} node={shown.id} order={{ sort, unwatched }} />
    </Stack>
  );
}

function Listed({ source, node, order }: { source: string; node: string; order: BrowseOrder }) {
  return <Items list={useMediaBrowse(source, node, order)} />;
}

function SearchView({ source, query }: { source: string; query: string | null }) {
  const t = useT();
  const route = usePageRoute();
  const found = useMediaSearch(source, query);
  return (
    <Stack gap={4}>
      <SearchField label={t("jf.search")} defaultValue={query ?? undefined} onSearch={(q) => route.navigate(["search", q])} />
      {query && <Items list={found} none={t("jf.noResults")} />}
    </Stack>
  );
}

function BrowseView({ source, node }: { source: string; node: string }) {
  const list = useMediaBrowse(source, node);
  return (
    <Stack gap={4}>
      <BackButton />
      {list.title && <PageHeader title={list.title} />}
      <Items list={list} />
    </Stack>
  );
}

function Items({ list, none }: { list: MediaList; none?: string }) {
  const t = useT();
  const open = useOpen();
  if (list.error && list.items.length === 0) return <ErrorState message={list.error} onRetry={list.reload} />;
  if (list.loading && list.items.length === 0) return <LoadingState />;
  if (list.items.length === 0) return <EmptyState icon={MagnifyingGlassIcon} title={none ?? t("jf.empty")} />;
  return (
    <Stack gap={4}>
      <MediaGrid items={list.items} onSelect={open} overlay={marks} more={list.more} loading={list.loading} />
      {list.error && <ErrorState message={list.error} onRetry={list.reload} />}
    </Stack>
  );
}
