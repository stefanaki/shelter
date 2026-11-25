// The library's page (docs/ui.md §10.2): a toolbar with Home and each library, the search and
// the player, over the place the route names.
import {
  MediaSearch,
  MediaToolbar,
  PlayerPicker,
  useMediaBrowse,
  usePlayerPick,
  type ToolbarSection,
} from "@shelter/media";
import { EmptyState, Stack, useEntities, usePageRoute } from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { useCallback, useMemo, useState } from "react";
import { HomeView } from "./HomeView";
import { useT } from "./i18n";
import { ItemView } from "./ItemView";
import { BrowseView, LibraryView } from "./LibraryView";
import { isLibrary, SourceContext } from "./nav";
import { Hits, SearchView } from "./SearchView";

const HOME = "home";

/** The library of `connection`; none when this device may not see it. */
export function LibraryPage({ connection }: { connection: string }) {
  const t = useT();
  const source = useEntities(
    useMemo(() => ({ connection, type: "jellyfin.library" }), [connection]),
  )[0]?.id;
  if (!source)
    return <EmptyState icon={FilmStripIcon} title={t("jf.noLibrary")} />;
  return (
    <SourceContext.Provider value={source}>
      <Library source={source} />
    </SourceContext.Provider>
  );
}

function Library({ source }: { source: string }) {
  const t = useT();
  const route = usePageRoute();
  const pick = usePlayerPick(source);
  const top = useMediaBrowse(source, null);
  // The library an item's detail is in, once the detail names it.
  const [shown, setShown] = useState<{ item: string; library: string } | null>(
    null,
  );
  const onLibrary = useCallback(
    (item: string, library: string) =>
      setShown((s) =>
        s?.item === item && s.library === library ? s : { item, library },
      ),
    [],
  );
  const [where, arg = ""] = route.path;
  const libraries = top.items.filter((i) => isLibrary(i.id));
  const sections: ToolbarSection[] = [
    { id: HOME, label: t("jf.home"), path: [] },
    ...libraries.map((l) => ({
      id: l.id,
      label: l.title,
      path: ["library", l.id],
    })),
  ];
  const current =
    where === undefined
      ? HOME
      : where === "library"
        ? arg
        : where === "item" && shown?.item === arg
          ? shown.library
          : null;
  const query = where === "search" ? arg : "";
  return (
    <Stack gap={6}>
      <MediaToolbar
        sections={sections}
        current={current}
        search={
          <MediaSearch
            // A new search starts the field again from the text it shows.
            key={query}
            label={t("jf.search")}
            placeholder={t("jf.searchHint")}
            defaultValue={query}
            hits={Hits}
            onSubmit={(text) => route.navigate(["search", text])}
          />
        }
        end={<PlayerPicker {...pick} />}
      />
      {where === "library" && arg ? (
        <LibraryView
          key={arg}
          source={source}
          library={arg}
          order={route.path.slice(2)}
        />
      ) : where === "search" && arg ? (
        <SearchView
          key={arg}
          source={source}
          text={arg}
          kind={route.path[2] ?? null}
        />
      ) : where === "item" && arg ? (
        <ItemView
          key={arg}
          source={source}
          item={arg}
          season={route.path[2] ?? null}
          player={pick.player}
          onLibrary={onLibrary}
        />
      ) : where === "browse" && arg ? (
        <BrowseView key={arg} source={source} node={arg} />
      ) : (
        <HomeView source={source} />
      )}
    </Stack>
  );
}
