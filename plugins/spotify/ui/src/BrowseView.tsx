// All of a shelf: a folder (Your playlists, Liked songs) or an artist's albums, a page at a
// time through `media.browse`.
import { ErrorState, IconButton, Inline, LoadingState, MediaGrid, PageHeader, Stack, useMediaBrowse } from "@shelter/sdk";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { sectionTitle, useT } from "./i18n";
import { isTracks, Tracks, type ItemHandlers } from "./Sections";

export function BrowseView({ source, node, onBack, ...on }: { source: string; node: string; onBack(): void } & ItemHandlers) {
  const t = useT();
  const list = useMediaBrowse(source, node);
  const folder = /:folder:([a-z]+)$/.exec(node)?.[1];
  const title = folder && list.title ? sectionTitle({ id: folder, title: list.title }, "home", t) : list.title;
  const shown = list.items.length > 0;
  const more = list.more ?? undefined;
  return (
    <Stack gap={4}>
      <Inline>
        <IconButton icon={ArrowLeftIcon} label={t("back")} onClick={onBack} />
      </Inline>
      {title ? <PageHeader title={title} /> : null}
      {list.error !== null ? <ErrorState title={t("failed")} message={list.error} onRetry={list.reload} /> : null}
      {list.loading && !shown ? <LoadingState /> : null}
      {shown && isTracks(list.items) ? <Tracks items={list.items} more={more} {...on} /> : null}
      {shown && !isTracks(list.items) ? <MediaGrid items={list.items} onSelect={on.onOpen} onMore={more} /> : null}
    </Stack>
  );
}
