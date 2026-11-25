// The library's card (docs/ui.md §10.3): its home's first shelf, small. A tile opens the item
// in the library's page, and the shelf's More opens the whole shelf there.
import { MediaRow, useMediaHome } from "@shelter/media";
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  useOpenPage,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { LIBRARY_PAGE, placeOf } from "./nav";
import { marks } from "./WatchedMarks";

export function LibraryCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const home = useMediaHome(entity.id);
  const openPage = useOpenPage();
  const open = (path: string[] = []) => openPage(LIBRARY_PAGE, path);
  if (!home.data)
    return home.error ? (
      <ErrorState message={home.error} onRetry={home.reload} />
    ) : (
      <LoadingState lines={2} />
    );
  const first = home.data[0];
  if (!first) {
    return (
      <EmptyState
        icon={FilmStripIcon}
        title={t("jf.empty")}
        action={
          <Button variant="secondary" size="sm" onClick={() => open()}>
            {t("jf.open")}
          </Button>
        }
      />
    );
  }
  return (
    <MediaRow
      title={first.title}
      items={first.items}
      size={size.h >= 4 ? "md" : "sm"}
      onSelect={(item) => open(placeOf(item))}
      overlay={marks}
      onMore={() => open(first.node ? ["browse", first.node] : [])}
    />
  );
}
