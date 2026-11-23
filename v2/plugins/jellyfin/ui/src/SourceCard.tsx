// The library's card (docs/ui.md §10.3): its home's first shelf, small. A tile opens the item
// in the library's page, and the shelf's More opens the whole shelf there.
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  MediaRow,
  useHost,
  useMediaHome,
  useOpenPage,
  type CardSize,
  type EntityOut,
} from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { placeOf } from "./nav";
import { marks } from "./WatchedMarks";

export function SourceCard({ entity, size }: { entity: EntityOut; size: CardSize }) {
  const t = useT();
  const home = useMediaHome(entity.id);
  const page = useHost((s) => s.pages.find((p) => p.connection === entity.connection)?.id);
  const navigate = useOpenPage();
  const openPage = (path: string[] = []) => page && navigate(page, path);
  if (!home.data) return home.error ? <ErrorState message={home.error} onRetry={home.reload} /> : <LoadingState lines={2} />;
  const first = home.data[0];
  if (!first) {
    return (
      <EmptyState
        icon={FilmStripIcon}
        title={t("jf.empty")}
        action={
          <Button variant="secondary" size="sm" onClick={() => openPage()}>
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
      onSelect={(item) => openPage(placeOf(item))}
      overlay={marks}
      onMore={() => openPage(first.node ? ["browse", first.node] : [])}
    />
  );
}
