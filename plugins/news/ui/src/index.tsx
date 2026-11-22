// The news plugin's UI: a card per group of feeds, its detail, and the News page.
import { stateOf, Text, type PluginUi } from "@shelter/sdk";
import { Newspaper } from "@phosphor-icons/react";
import { ArticleList, Headlines } from "./Article";
import { useT } from "./i18n";
import { NewsPage } from "./NewsPage";
import type { Feed } from "./types.gen";

/** From this width a card's rows show the article's image. */
const IMAGES_FROM_W = 4;

const CELL_REM = 6; // a dashboard row and its gap
const FRAME_REM = 4.25; // the gap the last row lacks, the frame's header and its bottom padding
const ROW_REM = 3.4; // two lines of title and the meta line
const GAP_REM = 0.5; // between rows

/** The headlines a card `h` cells tall holds. */
function rowsFor(h: number): number {
  return Math.max(1, Math.floor((CELL_REM * h - FRAME_REM + GAP_REM) / (ROW_REM + GAP_REM)));
}

function Empty() {
  const t = useT();
  return <Text role="muted">{t("news.empty")}</Text>;
}

export default {
  sizes: { "news.feed": { min: [2, 2], default: [4, 4], max: [8, 8] } },
  icon: () => Newspaper,
  card: ({ entity, size }) => {
    const items = stateOf<Feed>(entity)?.items ?? [];
    if (!items.length) return <Empty />;
    return <Headlines items={items.slice(0, rowsFor(size.h))} images={size.w >= IMAGES_FROM_W} />;
  },
  detail: ({ entity }) => {
    const items = stateOf<Feed>(entity)?.items ?? [];
    return items.length ? <ArticleList items={items} /> : <Empty />;
  },
  page: ({ page }) => (page.endsWith(".news") ? <NewsPage page={page} /> : null),
} satisfies PluginUi;
