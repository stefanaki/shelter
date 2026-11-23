// The news plugin's UI: a card per group of feeds, its detail, and the News page.
import { stateOf, Stack, Text, type CardSize, type EntityOut, type PluginUi } from "@shelter/sdk";
import { NewspaperIcon } from "@phosphor-icons/react";
import { ArticleList, Headlines } from "./Article";
import { useT } from "./i18n";
import { NewsPage } from "./NewsPage";
import { marksOf, useSeen, useShowing } from "./seen";
import type { Feed } from "./types.gen";

/** From this width a card's rows show the article's image. */
const IMAGES_FROM_W = 4;

const CELL_REM = 6; // a dashboard row and its gap
const FRAME_REM = 4.25; // the gap the last row lacks, the frame's header and its bottom padding
const ROW_REM = 3.4; // two lines of title and the meta line
const GAP_REM = 0.5; // between rows
const COUNT_REM = 1.375; // the "3 new" line and the gap under it

/** The headlines a card `h` cells tall holds, beside `aboveRem` of other content. */
function rowsFor(h: number, aboveRem = 0): number {
  return Math.max(1, Math.floor((CELL_REM * h - FRAME_REM - aboveRem + GAP_REM) / (ROW_REM + GAP_REM)));
}

function Empty() {
  const t = useT();
  return <Text role="muted">{t("news.empty")}</Text>;
}

/** Its newest headlines, and how many the device has not seen. It records no showing: a
 * glance at the dashboard is not reading the group. */
function FeedCard({ entity, size }: { entity: EntityOut; size: CardSize }) {
  const t = useT();
  const seen = useSeen();
  const items = stateOf<Feed>(entity)?.items ?? [];
  if (!items.length) return <Empty />;
  const marks = marksOf([entity], seen.shown, seen);
  const fresh = marks.fresh.size;
  return (
    <Stack gap={1.5}>
      {fresh > 0 && <Text role="meta" className="font-medium text-on">{t("news.newCount", { n: fresh })}</Text>}
      <Headlines items={items} rows={rowsFor(size.h, fresh ? COUNT_REM : 0)} images={size.w >= IMAGES_FROM_W} marks={marks} />
    </Stack>
  );
}

/** Every item of the group; showing it records the showing. */
function FeedDetail({ entity }: { entity: EntityOut }) {
  const seen = useSeen();
  const before = useShowing([entity]);
  const items = stateOf<Feed>(entity)?.items ?? [];
  return items.length ? <ArticleList items={items} marks={marksOf([entity], before, seen)} /> : <Empty />;
}

export default {
  sizes: { "news.feed": { min: [2, 2], default: [4, 4], max: [8, 8] } },
  icon: () => NewspaperIcon,
  card: ({ entity, size }) => <FeedCard entity={entity} size={size} />,
  detail: ({ entity }) => <FeedDetail entity={entity} />,
  detailSize: "fixed",
  page: ({ page }) => (page.endsWith(".news") ? <NewsPage page={page} /> : null),
} satisfies PluginUi;
