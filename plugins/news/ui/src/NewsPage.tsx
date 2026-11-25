// The News page: a tab per group and "All", the groups' items merged newest first. The
// shell's header holds its title; the tab is the page route's first segment.
import {
  EmptyState,
  ScrollArea,
  ScrollBar,
  stateOf,
  Stack,
  Tabs,
  TabsList,
  TabsTrigger,
  useEntities,
  usePageRoute,
  type Entity,
} from "@shelter/sdk";
import { NewspaperIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { ArticleList } from "./Article";
import { useT } from "./i18n";
import { marksOf, useSeen, useShowing } from "./seen";
import type { Article, FeedState } from "./types.gen";

const ALL = "all";

/** A link as the hub compares it: no fragment, no tracking parameters, a lower-case host. */
function normalised(link: string): string {
  try {
    const url = new URL(link);
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (/^utm_/i.test(key) || ["fbclid", "gclid"].includes(key.toLowerCase()))
        url.searchParams.delete(key);
    return url.href; // the host comes back in lower case
  } catch {
    return link;
  }
}

/** Every group's items, one per link, newest first. */
function merged(groups: Entity[]): Article[] {
  const byLink = new Map<string, Article>();
  for (const g of groups)
    for (const a of stateOf<FeedState>(g)?.items ?? []) {
      const key = normalised(a.link);
      if (!byLink.has(key)) byLink.set(key, a);
    }
  return [...byLink.values()].sort(
    (a, b) => (b.published ?? 0) - (a.published ?? 0),
  );
}

/** The groups of `connection`, in the hub's order. */
export function NewsPage({ connection }: { connection: string }) {
  const t = useT();
  const route = usePageRoute();
  const groups = useEntities(
    useMemo(() => ({ connection, type: "news.feed" }), [connection]),
  );
  const tab = route.path[0];
  const chosen =
    tab === undefined
      ? undefined
      : groups.find((g) => g.id === `${connection}.${tab}`);
  const shown = chosen ? [chosen] : groups;
  const items = chosen
    ? (stateOf<FeedState>(chosen)?.items ?? [])
    : merged(groups);
  const seen = useSeen();
  const before = useShowing(shown);
  return (
    <Stack gap={2}>
      {/* Groups are the owner's: many of them scroll sideways on a phone. */}
      <ScrollArea className="min-w-0">
        <Tabs
          value={chosen?.id ?? ALL}
          onValueChange={(to) =>
            route.navigate(to === ALL ? [] : [to.slice(connection.length + 1)])
          }
        >
          <TabsList aria-label={t("news.groups")} className="mb-2.5">
            <TabsTrigger value={ALL}>{t("news.all")}</TabsTrigger>
            {groups.map((g) => (
              <TabsTrigger key={g.id} value={g.id}>
                {g.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
      {items.length ? (
        <ArticleList items={items} marks={marksOf(shown, before, seen)} />
      ) : (
        <EmptyState icon={NewspaperIcon} title={t("news.empty")} />
      )}
    </Stack>
  );
}
