// The Spotify page (docs/ui.md §10.2): a toolbar with Home, Library and Queue, the search and
// the player things play on, whose rows move playback ("Play here"). Its places:
//
//     []  ["library", folder?]  ["queue"]  ["search", text, kind?]  ["item", id]  ["browse", node]
//
// Any other place, an old ["devices"] link too, opens Home: the picker lists the devices.
import {
  MediaRow,
  MediaRowSkeleton,
  MediaSearch,
  MediaToolbar,
  NowPlaying,
  PlayerPicker,
  playerValue,
  useMediaHome,
  usePlayerPick,
  type ToolbarSection,
} from "@shelter/media";
import {
  Button,
  EmptyState,
  ErrorState,
  Stack,
  useEntities,
  useEntity,
  usePageRoute,
  type Entity,
} from "@shelter/sdk";
import { useState } from "react";
import { BrowseView } from "./BrowseView";
import { sectionTitle, useT } from "./i18n";
import { ItemView } from "./ItemView";
import { LibraryView } from "./LibraryView";
import {
  LibraryContext,
  morePlace,
  pathOf,
  spotify,
  usePlayback,
} from "./play";
import { Queue } from "./Queue";
import { Hits, SearchView } from "./SearchView";
import type { ItemHandlers } from "./Sections";

/** The page of the connection `connection`: its library, played on its players. */
export function SpotifyPage({ connection }: { connection: string }) {
  const [library] = useEntities({ connection, type: "spotify.library" });
  return library ? (
    <LibraryContext.Provider value={library.id}>
      <Views library={library.id} />
    </LibraryContext.Provider>
  ) : null;
}

function Views({ library }: { library: string }) {
  const t = useT();
  const route = usePageRoute();
  const pick = usePlayerPick(library);
  const player = useEntity(pick.player ?? "");
  const playback = usePlayback(library, pick.player);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [where, arg = ""] = route.path;

  const on: ItemHandlers = {
    playback,
    playing: playerValue(player)?.item ?? null,
    onOpen: (item) =>
      item.kind === "track"
        ? playback.play(item)
        : route.navigate(pathOf(item)),
    onMore: (node) => route.navigate(morePlace(node)),
    saved: (item) => saved[item.id] ?? item.saved ?? null,
    onSave: (item) => {
      const next = !(saved[item.id] ?? item.saved);
      setSaved((s) => ({ ...s, [item.id]: next }));
      playback
        .save(item, next)
        .catch(() => setSaved((s) => ({ ...s, [item.id]: !next })));
    },
  };

  const sections: ToolbarSection[] = [
    { id: "home", label: t("nav.home"), path: [] },
    { id: "library", label: t("nav.library"), path: ["library"] },
    { id: "queue", label: t("nav.queue"), path: ["queue"] },
  ];
  const view = viewOf(where, arg);
  const current =
    view === "library" || view === "queue" || view === "home" ? view : null;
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
        end={
          <PlayerPicker
            {...pick}
            rowAction={(p) => <PlayHere player={p} onMoved={pick.onSelect} />}
          />
        }
      />
      {view === "library" ? (
        <LibraryView library={library} folder={arg} {...on} />
      ) : view === "search" ? (
        <SearchView
          key={arg}
          library={library}
          text={arg}
          kind={route.path[2] ?? null}
          {...on}
        />
      ) : view === "item" ? (
        <ItemView key={arg} library={library} id={arg} {...on} />
      ) : view === "browse" ? (
        <BrowseView key={arg} library={library} node={arg} {...on} />
      ) : view === "queue" ? (
        player ? (
          <NowPlaying entity={player}>
            <Queue player={player} onPlay={playback.play} />
          </NowPlaying>
        ) : (
          <EmptyState title={t("devices.none")} />
        )
      ) : (
        <Home library={library} {...on} />
      )}
    </Stack>
  );
}

type View = "home" | "library" | "queue" | "search" | "item" | "browse";

/** The view of a place: the ones with an argument need it, and any other place is Home. */
function viewOf(where: string | undefined, arg: string): View {
  if (where === "library" || where === "queue") return where;
  if ((where === "search" || where === "item" || where === "browse") && arg)
    return where;
  return "home";
}

/** Moves playback to a player that plays nothing, which becomes the chosen one. */
function PlayHere({
  player,
  onMoved,
}: {
  player: Entity;
  onMoved(id: string): void;
}) {
  const t = useT();
  if (playerValue(player)?.state === "playing") return null;
  const move = () =>
    void spotify
      .call(player.id, "spotify.player.activate", {})
      .then(() => onMoved(player.id))
      .catch(() => undefined);
  return (
    <Button variant="outline" size="sm" onClick={move}>
      {t("devices.move")}
    </Button>
  );
}

function Home({ library, ...on }: { library: string } & ItemHandlers) {
  const t = useT();
  const home = useMediaHome(library);
  if (home.error !== null && !home.data)
    return (
      <ErrorState
        title={t("failed")}
        message={home.error}
        onRetry={home.reload}
      />
    );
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
