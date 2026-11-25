// A group's card: its newest headlines, as many as its height holds, and how many are new.
import { stateOf, Stack, Text, type CardSize, type Entity } from "@shelter/sdk";
import { Headlines } from "./Article";
import { useT } from "./i18n";
import { marksOf, useSeen } from "./seen";
import type { FeedState } from "./types.gen";

/** From this width a card's rows show the article's image. */
const IMAGES_FROM_W = 4;

const CELL_REM = 6; // a dashboard row and its gap
const FRAME_REM = 4.25; // the gap the last row lacks, the frame's header and its bottom padding
const ROW_REM = 3.4; // two lines of title and the meta line
const GAP_REM = 0.5; // between rows
const COUNT_REM = 1.375; // the "3 new" line and the gap under it

/** The headlines a card `h` cells tall holds, beside `aboveRem` of other content. */
function rowsFor(h: number, aboveRem = 0): number {
  return Math.max(
    1,
    Math.floor(
      (CELL_REM * h - FRAME_REM - aboveRem + GAP_REM) / (ROW_REM + GAP_REM),
    ),
  );
}

export function Empty() {
  const t = useT();
  return <Text role="muted">{t("news.empty")}</Text>;
}

/** It records no showing: a glance at the dashboard is not reading the group. */
export function FeedCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const t = useT();
  const seen = useSeen();
  const items = stateOf<FeedState>(entity)?.items ?? [];
  if (!items.length) return <Empty />;
  const marks = marksOf([entity], seen.shown, seen);
  const fresh = marks.fresh.size;
  return (
    <Stack gap={1.5}>
      {fresh > 0 && (
        <Text role="meta" className="font-medium text-on">
          {t("news.newCount", { n: fresh })}
        </Text>
      )}
      <Headlines
        items={items}
        rows={rowsFor(size.h, fresh ? COUNT_REM : 0)}
        images={size.w >= IMAGES_FROM_W}
        marks={marks}
      />
    </Stack>
  );
}
