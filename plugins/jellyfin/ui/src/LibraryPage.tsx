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
import { useCallback, useEffect, useMemo, useState } from "react";
import { HomeView } from "./HomeView";
import { useT } from "./i18n";
import { ItemView } from "./ItemView";
import { BrowseView, LibraryView } from "./LibraryView";
import { isLibrary, SourceContext } from "./nav";
import { PlayerContext } from "./play";
import { Hits, SearchView } from "./SearchView";

const HOME = "home";

/** The toolbar section a place is in: none for a search or a shelf seen whole, and for an
 * item's detail `undefined`, as its section is the one the person came from. */
function sectionOf(
  where: string | undefined,
  arg: string,
): string | null | undefined {
  if (where === undefined) return HOME;
  if (where === "library") return arg;
  if (where === "item") return undefined;
  return null;
}

export function LibraryPage({ connection }: { connection: string }) {
  const t = useT();
  const source = useEntities(
    useMemo(() => ({ connection, type: "jellyfin.library" }), [connection]),
  )[0]?.id;
  if (!source)
    return <EmptyState icon={FilmStripIcon} title={t("jf.noLibrary")} />;
  return (
    <SourceContext value={source}>
      <Library source={source} />
    </SourceContext>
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
  const here = sectionOf(where, arg);
  // The section of the last place that had one: an item's detail keeps it.
  const [from, setFrom] = useState(here);
  useEffect(() => {
    if (here !== undefined) setFrom(here);
  }, [here]);
  const libraries = top.items.filter((i) => isLibrary(i.id));
  const sections: ToolbarSection[] = [
    { id: HOME, label: t("jf.home"), path: [] },
    ...libraries.map((l) => ({
      id: l.id,
      label: l.title,
      path: ["library", l.id],
    })),
  ];
  let current = here;
  if (current === undefined) current = from;
  // An item linked to straight, with no place before it, is in its library's section.
  if (current === undefined)
    current = shown?.item === arg ? shown.library : null;
  const query = where === "search" ? arg : "";
  return (
    <PlayerContext value={pick.player}>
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
            onLibrary={onLibrary}
          />
        ) : where === "browse" && arg ? (
          <BrowseView key={arg} source={source} node={arg} />
        ) : (
          <HomeView source={source} />
        )}
      </Stack>
    </PlayerContext>
  );
}
