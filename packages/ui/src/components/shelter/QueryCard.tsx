import { useContext, useEffect, useRef, type ReactNode } from "react";
import { useSdkT } from "../../i18n";
import type { QueryState } from "../../query";
import type { SeriesData, TableData } from "../../wire.gen";
import { Card } from "../ui/card";
import { HeadingLevel, headingFor } from "./Page";
import { ErrorState, LoadingState } from "./states";

type QueryData = SeriesData | TableData;
type DataOf<K extends QueryData["kind"]> = Extract<QueryData, { kind: K }>;

interface QueryCardProps<K extends QueryData["kind"]> {
  title: ReactNode;
  /** `useQuery`'s state. A result that is not data of `kind` is an error. */
  query: QueryState<unknown>;
  kind: K;
  /** Shown when the data has nothing to draw; defaults to "No data". */
  empty?: ReactNode;
  isEmpty(data: DataOf<K>): boolean;
  children(data: DataOf<K>): ReactNode;
}

function kindOf(data: unknown): string {
  if (data === null) return "null";
  if (typeof data === "object" && "kind" in data) return String(data.kind);
  return typeof data;
}

function isKind<K extends QueryData["kind"]>(
  data: unknown,
  kind: K,
): data is DataOf<K> {
  return kindOf(data) === kind;
}

/** The query's state with its data checked against `kind`: `useQuery` passes on the result
 * as the hub sent it. A result of another kind is a failure, and `mismatch` says what came
 * for the console: a person reads only that the card can't draw it, not the kinds' ids. */
function ofKind<K extends QueryData["kind"]>(
  query: QueryState<unknown>,
  kind: K,
  wrongKind: string,
): QueryState<DataOf<K>> & { mismatch: string | null } {
  const { data, error, loading } = query;
  if (loading || (data === null && error !== null))
    return { data: null, error, loading, mismatch: null };
  if (isKind(data, kind)) return { data, error, loading, mismatch: null };
  return {
    data: null,
    error: wrongKind,
    loading,
    mismatch: `expected ${kind} data, got ${kindOf(data)}`,
  };
}

export function QueryCard<K extends QueryData["kind"]>({
  title,
  query,
  kind,
  empty,
  isEmpty,
  children,
}: QueryCardProps<K>) {
  const t = useSdkT();
  const { data, error, loading, mismatch } = ofKind(
    query,
    kind,
    t("query.wrongKind"),
  );
  const Heading = headingFor(useContext(HeadingLevel));
  // Named by its title when it is words; logged once for each mismatch, not each render.
  const label = useRef("A query card");
  label.current = typeof title === "string" ? title : "A query card";
  useEffect(() => {
    if (mismatch) console.error(`${label.current}: ${mismatch}`);
  }, [mismatch]);
  let body: ReactNode;
  if (loading) body = <LoadingState />;
  else if (data === null)
    body = <ErrorState title={t("query.failed")} message={error} />;
  else if (isEmpty(data))
    body = (
      <p className="text-sm text-muted-foreground">
        {empty ?? t("query.empty")}
      </p>
    );
  else body = children(data);
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <Heading className="truncate text-sm font-medium">{title}</Heading>
        {/* The last good data stays on screen while a later call fails. */}
        {data !== null && error ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("query.failed")}
          </span>
        ) : null}
      </div>
      {body}
    </Card>
  );
}
