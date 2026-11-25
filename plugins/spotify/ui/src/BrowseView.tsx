// All of a shelf, a page at a time through `media.browse`: Recently played under Home, or an
// album's or a playlist's tracks and an artist's albums under that item, which the detail
// names (the library gives those pages no title).
import { useMediaBrowse, useMediaDetail } from "@shelter/media";
import { PageHeader, Stack, type Crumb } from "@shelter/sdk";
import { sectionTitle, useT } from "./i18n";
import { folderOf } from "./play";
import { isTracks, Listed, type ItemHandlers } from "./Sections";

export function BrowseView({
  library,
  node,
  ...on
}: { library: string; node: string } & ItemHandlers) {
  const t = useT();
  const list = useMediaBrowse(library, node);
  const folder = folderOf(node);
  const owner =
    useMediaDetail(library, folder ? null : node).data?.item ?? null;
  // An album or a playlist lists tracks, so its skeletons are rows from the start.
  const tracks =
    /:spotify:(album|playlist):/.test(node) || isTracks(list.items);
  const title = folder
    ? sectionTitle({ id: folder, title: list.title ?? "" }, "home", t)
    : tracks
      ? t("section.tracks")
      : t("section.discography");
  const top: Crumb = { label: t("nav.home"), path: [] };
  const crumbs: Crumb[] = folder
    ? [top, { label: title, path: ["browse", node] }]
    : [
        top,
        ...(owner ? [{ label: owner.title, path: ["item", node] }] : []),
        { label: title, path: ["browse", node] },
      ];
  return (
    <Stack gap={4}>
      <PageHeader
        title={title}
        crumbs={crumbs}
        back={folder ? [] : ["item", node]}
      />
      <Listed list={list} tracks={tracks} {...on} />
    </Stack>
  );
}
