// The Library section: the account's playlists, saved albums and liked songs, a chip each with
// its total; each a list that pages as the person scrolls. A chip replaces the place; it adds
// no history entry.
import { useMediaBrowse, type MediaList } from "@shelter/media";
import {
  Choices,
  formatNumber,
  Stack,
  useLocale,
  usePageRoute,
} from "@shelter/sdk";
import { useT } from "./i18n";
import { FOLDERS, type Folder } from "./play";
import { Listed, type ItemHandlers } from "./Sections";

export function LibraryView({
  library,
  folder,
  ...on
}: { library: string; folder: string } & ItemHandlers) {
  const t = useT();
  const route = usePageRoute();
  const locale = useLocale();
  const lists: Record<Folder, MediaList> = {
    playlists: useMediaBrowse(library, `${library}:folder:playlists`),
    albums: useMediaBrowse(library, `${library}:folder:albums`),
    liked: useMediaBrowse(library, `${library}:folder:liked`),
  };
  const shown = FOLDERS.find((f) => f === folder) ?? "playlists";
  const label = (f: Folder) => {
    const name = t(`library.${f}`);
    const total = lists[f].total;
    return total === null
      ? name
      : t("chip", { label: name, count: formatNumber(total, locale) });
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
