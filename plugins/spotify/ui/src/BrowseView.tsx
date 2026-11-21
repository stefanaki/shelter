// All of a shelf: a folder (Your playlists, Liked songs) or an artist's albums, a page at a
// time through `media.browse`.
import {
  Button,
  ErrorState,
  IconButton,
  Inline,
  LoadingState,
  MediaGrid,
  PageHeader,
  Stack,
  hostState,
  type MediaItem,
  type MediaPage,
} from "@shelter/sdk";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { sectionTitle, useT } from "./i18n";
import { isTracks, Tracks, type ItemHandlers } from "./Sections";

interface Pages {
  title: string | null;
  items: MediaItem[];
  next: string | null;
}

export function BrowseView({ source, node, onBack, ...on }: { source: string; node: string; onBack(): void } & ItemHandlers) {
  const t = useT();
  const [pages, setPages] = useState<Pages | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    const args: Record<string, string> = { source, node, ...(cursor ? { cursor } : {}) };
    hostState()
      .query("media.browse", args)
      .then((answer) => {
        if (!alive) return;
        const page = answer as MediaPage;
        setError(null);
        setPages((before) => ({
          title: page.title ?? before?.title ?? null,
          items: cursor && before ? [...before.items, ...page.items] : [...page.items],
          next: page.next ?? null,
        }));
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [source, node, cursor, round]);

  const more = pages?.next ? () => setCursor(pages.next) : undefined;
  const folder = /:folder:([a-z]+)$/.exec(node)?.[1];
  const title = folder && pages?.title ? sectionTitle({ id: folder, title: pages.title }, "home", t) : pages?.title;
  return (
    <Stack gap={4}>
      <Inline>
        <IconButton icon={ArrowLeft} label={t("back")} onClick={onBack} />
      </Inline>
      {title ? <PageHeader title={title} /> : null}
      {error !== null ? <ErrorState title={t("failed")} message={error} onRetry={() => setRound((r) => r + 1)} /> : null}
      {!pages && error === null ? <LoadingState /> : null}
      {pages && isTracks(pages.items) ? (
        <Stack gap={4}>
          <Tracks items={pages.items} {...on} />
          {more ? (
            <Inline>
              <Button variant="outline" size="sm" onClick={more}>
                {t("more")}
              </Button>
            </Inline>
          ) : null}
        </Stack>
      ) : null}
      {pages && !isTracks(pages.items) ? <MediaGrid items={pages.items} onSelect={on.onOpen} onMore={more} /> : null}
    </Stack>
  );
}
