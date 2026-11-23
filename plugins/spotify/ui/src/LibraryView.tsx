// The Library section: the account's playlists, saved albums and liked songs, a chip each with
// its total; each a list that pages as the person scrolls. A chip replaces the place; it adds
// no history entry.
import {
  Choices,
  formatNumber,
  Stack,
  useLocale,
  useMediaBrowse,
  usePageRoute,
  type MediaList,
} from "@shelter/sdk";
import { useT } from "./i18n";
import { FOLDERS, type Folder } from "./play";
import { Listed, type ItemHandlers } from "./Sections";

export function LibraryView({ source, folder, ...on }: { source: string; folder: string } & ItemHandlers) {
  const t = useT();
  const route = usePageRoute();
  const locale = useLocale();
  const lists: Record<Folder, MediaList> = {
    playlists: useMediaBrowse(source, `${source}:folder:playlists`),
    albums: useMediaBrowse(source, `${source}:folder:albums`),
    liked: useMediaBrowse(source, `${source}:folder:liked`),
  };
  const shown = FOLDERS.find((f) => f === folder) ?? "playlists";
  const label = (f: Folder) => {
    const name = t(`library.${f}`);
    const total = lists[f].total;
    return total === null ? name : t("chip", { label: name, count: formatNumber(total, locale) });
  };
  return (
    <Stack gap={4}>
      <Choices
        label={t("library.folders")}
        choices={FOLDERS.map((f) => ({ id: f, label: label(f) }))}
        selected={shown}
        onSelect={(id) => route.replace(["library", id])}
      />
      <Listed list={lists[shown]} tracks={shown === "liked"} {...on} />
    </Stack>
  );
}
