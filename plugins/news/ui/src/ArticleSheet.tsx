// A headline's sheet: the gist from the feed, and the way to the article. Previous and Next,
// and the arrow keys, step through the list it was opened from.
import {
  Button,
  IconButton,
  ResponsiveDialog,
  Stack,
  Text,
  useNow,
} from "@shelter/sdk";
import {
  ArrowSquareOutIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "./i18n";
import { age, Thumb } from "./parts";
import { markRead } from "./seen";
import type { Article } from "./types.gen";

/** The sheet of the article whose link is `open`, closed while it is null. It follows the
 * article, not its place, as a poll changes `items`; one that left them stays shown.
 * `onOpen` moves it, or closes it with null. */
export function ArticleSheet({
  items,
  open,
  onOpen,
}: {
  items: Article[];
  open: string | null;
  onOpen(link: string | null): void;
}) {
  const t = useT();
  const index = open === null ? -1 : items.findIndex((a) => a.link === open);
  // The last article shown: it stays in the sheet while the sheet closes, and after it left the list.
  const [last, setLast] = useState<Article | undefined>(undefined);
  if (index >= 0 && items[index] !== last) setLast(items[index]);
  const shown = open !== null && last?.link === open;
  // The link takes the focus, not Previous, whose tooltip would cover the summary.
  const read = useRef<HTMLAnchorElement>(null);

  const step = (by: number) => {
    const to = items[index + by];
    if (index < 0 || !to) return;
    markRead(to.link);
    onOpen(to.link);
    // At an end the pressed button turns disabled; the focus must stay in the sheet.
    if (!items[index + 2 * by]) read.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!shown) return;
    const keys = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Only while the sheet has the focus: a layer above it (the palette) keeps its keys.
      const sheet = read.current?.closest('[role="dialog"]');
      if (!sheet || !(e.target instanceof Node) || !sheet.contains(e.target))
        return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [shown, index, items, onOpen]); // what `step` reads

  const content = last;
  if (!content) return null;
  return (
    <ResponsiveDialog
      open={shown}
      onOpenChange={(to) => !to && onOpen(null)}
      title={content.title}
      description={<Byline article={content} />}
      size="fixed"
      initialFocus={read}
      scrollKey={content.link} // the next article opens at its top
      footer={
        <div className="flex w-full items-center gap-2">
          <IconButton
            icon={CaretLeftIcon}
            label={t("news.previous")}
            variant="outline"
            disabled={index <= 0}
            onClick={() => step(-1)}
          />
          <IconButton
            icon={CaretRightIcon}
            label={t("news.next")}
            variant="outline"
            disabled={index < 0 || index === items.length - 1}
            onClick={() => step(1)}
          />
          <Button asChild className="flex-1 md:ml-auto md:flex-none">
            <a
              ref={read}
              href={content.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("news.read")}
              <ArrowSquareOutIcon aria-hidden />
            </a>
          </Button>
        </div>
      }
    >
      <Stack gap={3}>
        <Thumb
          key={content.link}
          article={content}
          className="aspect-video w-full text-xl"
        />
        {content.summary ? (
          <Stack gap={2}>
            {content.summary.split("\n").map((paragraph, i) => (
              <p key={i} className="text-sm leading-relaxed">
                {paragraph}
              </p>
            ))}
          </Stack>
        ) : (
          <Text role="muted">{t("news.noSummary")}</Text>
        )}
      </Stack>
    </ResponsiveDialog>
  );
}

/** Its source and age, kept current while the sheet shows. */
function Byline({ article }: { article: Article }) {
  const t = useT();
  const when = age(article.published, useNow(60_000).getTime(), t);
  return when ? `${article.source} · ${when}` : article.source;
}
