// The Spotify page (docs/ui.md §10.2): a toolbar with Home, Library and Queue, the search and
// the player things play on, whose rows move playback ("Play here"). Its places:
//
//     []  ["library", folder?]  ["queue"]  ["search", text, kind?]  ["item", id]  ["browse", node]
//
// Any other place, an old ["devices"] link too, opens Home: the picker lists the devices.
import {
  Button,
  EmptyState,
  ErrorState,
  MediaRow,
  MediaRowSkeleton,
  MediaSearch,
  MediaToolbar,
  NowPlaying,
  PlayerPicker,
  playerValue,
  Stack,
  useAction,
  useEntity,
  useHost,
  useMediaHome,
  usePage,
  usePageRoute,
  usePlayerPick,
  type EntityOut,
  type ToolbarSection,
} from "@shelter/sdk";
import { useState } from "react";
import { BrowseView } from "./BrowseView";
import { sectionTitle, useT } from "./i18n";
import { ItemView } from "./ItemView";
import { LibraryView } from "./LibraryView";
import { morePlace, pathOf, SourceContext, usePlayback } from "./play";
import { Queue } from "./Queue";
import { Hits, SearchView } from "./SearchView";
import type { ItemHandlers } from "./Sections";

export function SpotifyPage({ page }: { page: string }) {
  const shown = usePage(page);
  const source = useHost((s) => shown?.entities.find((id) => s.entities[id]?.type === "media_source"));
  return shown && source ? (
    <SourceContext.Provider value={source}>
      <Views source={source} />
    </SourceContext.Provider>
  ) : null;
}

function Views({ source }: { source: string }) {
  const t = useT();
  const route = usePageRoute();
  const pick = usePlayerPick(source);
  const player = useEntity(pick.player ?? "");
  const playback = usePlayback(source, pick.player);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [where, arg = ""] = route.path;

  const on: ItemHandlers = {
    playback,
    playing: playerValue(player)?.item ?? null,
    onOpen: (item) => (item.kind === "track" ? playback.play(item) : route.navigate(pathOf(item))),
    onMore: (node) => route.navigate(morePlace(node)),
    saved: (item) => saved[item.id] ?? item.saved ?? null,
    onSave: (item) => {
      const next = !(saved[item.id] ?? item.saved);
      setSaved((s) => ({ ...s, [item.id]: next }));
      playback.save(item, next).catch(() => setSaved((s) => ({ ...s, [item.id]: !next })));
    },
  };

  const sections: ToolbarSection[] = [
    { id: "home", label: t("nav.home"), path: [] },
    { id: "library", label: t("nav.library"), path: ["library"] },
    { id: "queue", label: t("nav.queue"), path: ["queue"] },
  ];
  const view =
    where === "library" || where === "queue" ? where : (where === "search" || where === "item" || where === "browse") && arg ? where : "home";
  const current = view === "library" || view === "queue" || view === "home" ? view : null;
  const query = view === "search" ? arg : "";
  return (
    <Stack gap={6}>
      <MediaToolbar
        sections={sections}
        current={current}
        search={
          <MediaSearch
            // A new search starts the field again from the text it shows.
            key={query}
            label={t("search.label")}
            placeholder={t("search.placeholder")}
            defaultValue={query}
            hits={Hits}
            onSubmit={(text) => route.navigate(["search", text])}
          />
        }
        end={<PlayerPicker {...pick} rowAction={(p) => <PlayHere player={p} onMoved={pick.onSelect} />} />}
      />
      {view === "library" ? (
        <LibraryView source={source} folder={arg} {...on} />
      ) : view === "search" ? (
        <SearchView key={arg} source={source} text={arg} kind={route.path[2] ?? null} {...on} />
      ) : view === "item" ? (
        <ItemView key={arg} source={source} id={arg} {...on} />
      ) : view === "browse" ? (
        <BrowseView key={arg} source={source} node={arg} {...on} />
      ) : view === "queue" ? (
        player ? (
          <NowPlaying entity={player}>
            <Queue player={player} onPlay={playback.play} />
          </NowPlaying>
        ) : (
          <EmptyState title={t("devices.none")} />
        )
      ) : (
        <Home source={source} {...on} />
      )}
    </Stack>
  );
}

/** Moves playback to a player that plays nothing, which becomes the chosen one. */
function PlayHere({ player, onMoved }: { player: EntityOut; onMoved(id: string): void }) {
  const t = useT();
  const call = useAction();
  if (playerValue(player)?.state === "playing") return null;
  const move = () =>
    void call("spotify.activate", { player: player.id })
      .then(() => onMoved(player.id))
      .catch(() => undefined);
  return (
    <Button variant="outline" size="sm" onClick={move}>
      {t("devices.move")}
    </Button>
  );
}

function Home({ source, ...on }: { source: string } & ItemHandlers) {
  const t = useT();
  const home = useMediaHome(source);
  if (home.error !== null && !home.data) return <ErrorState title={t("failed")} message={home.error} onRetry={home.reload} />;
  if (!home.data) {
    return (
      <Stack gap={6}>
        <MediaRowSkeleton shape="square" />
        <MediaRowSkeleton shape="square" />
      </Stack>
    );
  }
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
