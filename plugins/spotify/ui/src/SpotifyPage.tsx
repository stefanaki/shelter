// The Spotify page (docs/ui.md §10.2): Home's shelves, Search, an item's detail, the Queue and
// the Devices, with the player things play on. Its sub-routes:
//
//     []  ["search", text?]  ["item", id]  ["browse", node]  ["queue"]  ["devices"]
import {
  Choices,
  EmptyState,
  ErrorState,
  LoadingState,
  MediaRow,
  NowPlaying,
  PlayerPicker,
  Stack,
  playerValue,
  useBack,
  useEntity,
  useHost,
  useMediaHome,
  usePage,
  usePageRoute,
  usePlayerPick,
  type PageRoute,
} from "@shelter/sdk";
import { useRef, useState } from "react";
import { BrowseView } from "./BrowseView";
import { Devices } from "./Devices";
import { sectionTitle, useT, type MessageKey } from "./i18n";
import { ItemView } from "./ItemView";
import { pathOf, usePlayback } from "./play";
import { Queue } from "./Queue";
import { SearchView } from "./SearchView";
import type { ItemHandlers } from "./Sections";

const VIEWS = ["home", "search", "queue", "devices"] as const;
const ROUTES = new Set<string>([...VIEWS, "item", "browse"]);
const VIEW_LABEL: Record<(typeof VIEWS)[number], MessageKey> = {
  home: "nav.home",
  search: "nav.search",
  queue: "nav.queue",
  devices: "nav.devices",
};

export function SpotifyPage({ page }: { page: string }) {
  const shown = usePage(page);
  const source = useHost((s) => shown?.entities.find((id) => s.entities[id]?.type === "media_source"));
  return shown && source ? <Views source={source} /> : null;
}

function Views({ source }: { source: string }) {
  const t = useT();
  const route = usePageRoute();
  const trail = useTrail(route);
  const pick = usePlayerPick(source);
  const player = useEntity(pick.player ?? "");
  const playback = usePlayback(source, pick.player);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [first = "home", arg = ""] = route.path;
  const view = ROUTES.has(first) ? first : "home";

  const on: ItemHandlers = {
    playback,
    playing: playerValue(player)?.item ?? null,
    onOpen: (item) => (item.kind === "track" ? playback.play(item) : trail.go(pathOf(item))),
    onMore: (node) => trail.go(["browse", node]),
    saved: (item) => saved[item.id] ?? item.saved ?? null,
    onSave: (item) => {
      const next = !(saved[item.id] ?? item.saved);
      setSaved((s) => ({ ...s, [item.id]: next }));
      playback.save(item, next).catch(() => setSaved((s) => ({ ...s, [item.id]: !next })));
    },
  };

  const nav = VIEWS.find((v) => v === view) ?? null;
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        <Choices
          label={t("nav.label")}
          choices={VIEWS.map((v) => ({ id: v, label: t(VIEW_LABEL[v]) }))}
          selected={nav}
          onSelect={(id) => trail.jump(id === "home" ? [] : [id])}
        />
        {view !== "devices" ? <PlayerPicker {...pick} /> : null}
      </Stack>
      {view === "home" ? <Home source={source} {...on} /> : null}
      {view === "search" ? (
        <SearchView key={arg} source={source} text={arg} onSearch={(text) => route.navigate(["search", text])} {...on} />
      ) : null}
      {view === "item" ? <ItemView key={arg} source={source} id={arg} onBack={trail.back} {...on} /> : null}
      {view === "browse" ? <BrowseView key={arg} source={source} node={arg} onBack={trail.back} {...on} /> : null}
      {view === "queue" && player ? (
        <NowPlaying entity={player}>
          <Queue player={player} onPlay={playback.play} />
        </NowPlaying>
      ) : null}
      {view === "queue" && !player ? <EmptyState title={t("devices.none")} /> : null}
      {view === "devices" ? <Devices players={pick.players} onMoved={pick.onSelect} /> : null}
    </Stack>
  );
}

function Home({ source, ...on }: { source: string } & ItemHandlers) {
  const t = useT();
  const home = useMediaHome(source);
  if (home.error !== null && !home.data) return <ErrorState title={t("failed")} message={home.error} onRetry={home.reload} />;
  if (!home.data) return <LoadingState />;
  if (home.data.length === 0) return <EmptyState title={t("empty")} />;
  return (
    <Stack gap={6}>
      {home.data.map(({ node, ...section }) => (
        <MediaRow
          key={section.id}
          title={sectionTitle(section, "home", t)}
          items={section.items}
          onSelect={on.onOpen}
          onMore={node ? () => on.onMore(node) : undefined}
        />
      ))}
    </Stack>
  );
}

/** The way back inside the page: the places it came through. The TV's Back walks it too. */
function useTrail(route: PageRoute) {
  const trail = useRef<string[][]>([]);
  const back = () => route.navigate(trail.current.pop() ?? []);
  useBack(() => {
    if (trail.current.length === 0) return false;
    back();
    return true;
  });
  return {
    go: (path: string[]) => {
      trail.current.push(route.path);
      route.navigate(path);
    },
    /** To one of the page's views: the trail starts again. */
    jump: (path: string[]) => {
      trail.current = [];
      route.navigate(path);
    },
    back,
  };
}
