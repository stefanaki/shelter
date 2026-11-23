// The library's card (docs/ui.md §10.3): the home's first shelf, small; its detail has every
// shelf. A tile opens it on the Spotify page; "more" opens the page.
import {
  EmptyState,
  ErrorState,
  LoadingState,
  MediaRow,
  Stack,
  useHost,
  useMediaHome,
  useOpenPage,
  type CardSize,
  type EntityOut,
} from "@shelter/sdk";
import { sectionTitle, useT } from "./i18n";
import { morePlace, pathOf } from "./play";

/** Tiles at their middle size from this many rows. */
const TALL = 3;

/** With no `size`, every shelf (the detail). */
export function SourceCard({ entity, size }: { entity: EntityOut; size?: CardSize }) {
  const t = useT();
  const home = useMediaHome(entity.id);
  const page = useHost((s) => s.pages.find((p) => p.entities.includes(entity.id))?.id);
  const openPage = useOpenPage();
  if (home.error !== null && !home.data) return <ErrorState title={t("failed")} message={home.error} onRetry={home.reload} />;
  if (!home.data) return <LoadingState lines={2} />;
  const shown = size ? home.data.slice(0, 1) : home.data;
  if (shown.length === 0) return <EmptyState title={t("empty")} />;
  return (
    <Stack gap={4}>
      {shown.map((section) => (
        <MediaRow
          key={section.id}
          title={sectionTitle(section, "home", t)}
          items={section.items}
          size={size && size.h < TALL ? "sm" : "md"}
          onSelect={(item) => page && openPage(page, pathOf(item))}
          onMore={page ? () => openPage(page, !size && section.node ? morePlace(section.node) : []) : undefined}
        />
      ))}
    </Stack>
  );
}
