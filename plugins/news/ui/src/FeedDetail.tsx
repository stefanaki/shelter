import { stateOf, type Entity } from "@shelter/sdk";
import { ArticleList } from "./Article";
import { Empty } from "./FeedCard";
import { marksOf, useSeen, useShowing } from "./seen";
import type { FeedState } from "./types.gen";

/** Every item of the group; showing it records the showing. */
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
