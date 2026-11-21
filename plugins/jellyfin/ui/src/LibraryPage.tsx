// The library's page (docs/ui.md §10.2): Home, Libraries and Search under one row of tabs,
// and the places they open: an item's detail and a browsed node, each with a way back.
import {
  Choices,
  EmptyState,
  ErrorState,
  LoadingState,
  MediaGrid,
  MediaHero,
  MediaRow,
  PageHeader,
  SearchField,
  Stack,
  Tabs,
  TabsList,
  TabsTrigger,
  useMediaBrowse,
  useMediaHome,
  useMediaSearch,
  usePage,
  usePageRoute,
  type MediaList,
} from "@shelter/sdk";
import { Film, SearchX } from "lucide-react";
import { useT } from "./i18n";
import { ItemView } from "./ItemView";
import { BackButton, useOpen } from "./nav";

type Tab = "home" | "libraries" | "search";
const TABS: readonly Tab[] = ["home", "libraries", "search"];

export function LibraryPage({ page }: { page: string }) {
  const t = useT();
  const source = usePage(page)?.entities[0];
  const { path } = usePageRoute();
  if (!source) return <EmptyState icon={Film} title={t("jf.noLibrary")} />;
  const [where, arg = null] = path;
  if (where === "item" && arg) return <ItemView key={arg} source={source} item={arg} />;
  if (where === "browse" && arg) return <BrowseView key={arg} source={source} node={arg} />;
  const tab = TABS.find((x) => x === where) ?? "home";
  return (
    <Stack gap={4}>
      <TabBar tab={tab} />
      {tab === "home" && <HomeView source={source} />}
      {tab === "libraries" && <LibrariesView source={source} library={arg} />}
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
  if (home.data.length === 0) return <EmptyState icon={Film} title={t("jf.empty")} />;
  const hero = home.data.find((s) => s.id === "resume")?.items[0];
  return (
    <Stack gap={6}>
      {hero && <MediaHero item={hero} onSelect={open} />}
      {home.data.map((s) => (
        <MediaRow
          key={s.id}
          title={s.title}
          items={s.items}
          onSelect={open}
          onMore={s.node ? () => route.navigate(["browse", s.node!]) : undefined}
        />
      ))}
    </Stack>
  );
}

function LibrariesView({ source, library }: { source: string; library: string | null }) {
  const t = useT();
  const route = usePageRoute();
  const top = useMediaBrowse(source, null);
  const libraries = top.items.filter((i) => i.id.includes(":view:"));
  const shown = libraries.find((l) => l.id === library) ?? libraries[0];
  if (top.loading) return <LoadingState />;
  if (top.error) return <ErrorState message={top.error} />;
  if (!shown) return <EmptyState icon={Film} title={t("jf.empty")} />;
  return (
    <Stack gap={4}>
      <Choices
        label={t("jf.libraries")}
        choices={libraries.map((l) => ({ id: l.id, label: l.title }))}
        selected={shown.id}
        onSelect={(id) => route.navigate(["libraries", id])}
      />
      <Listed key={shown.id} source={source} node={shown.id} />
    </Stack>
  );
}

function Listed({ source, node }: { source: string; node: string }) {
  return <Items list={useMediaBrowse(source, node)} />;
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
  if (list.error && list.items.length === 0) return <ErrorState message={list.error} />;
  if (list.loading && list.items.length === 0) return <LoadingState />;
  if (list.items.length === 0) return <EmptyState icon={SearchX} title={none ?? t("jf.empty")} />;
  return (
    <Stack gap={4}>
      <MediaGrid items={list.items} onSelect={open} onMore={list.more ?? undefined} />
      {list.error && <ErrorState message={list.error} />}
    </Stack>
  );
}
