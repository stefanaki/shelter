import { stateOf, type Entity } from "@shelter/sdk";
import { ArticleList } from "./Article";
import { Empty } from "./FeedCard";
import { marksOf, useSeen, useShowing } from "./seen";
import type { FeedState } from "./types.gen";

export function FeedDetail({ entity }: { entity: Entity }) {
  const seen = useSeen();
  const before = useShowing([entity]);
  const items = stateOf<FeedState>(entity)?.items ?? [];
  return items.length ? (
    <ArticleList items={items} marks={marksOf([entity], before, seen)} />
  ) : (
    <Empty />
  );
}
