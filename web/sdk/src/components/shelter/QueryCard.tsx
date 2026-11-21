// The frame of a query's view (a chart, a table): a Card with its title, and what the query
// has: a placeholder while it loads, its error, an empty note, or its data.
import type { ReactNode } from "react";
import { useSdkT } from "../../i18n";
import type { SourceState } from "../../source";
import { Card } from "../ui/card";
import { ErrorState, LoadingState } from "./states";

export interface QueryCardProps<T> {
  title: ReactNode;
  source: SourceState<T>;
  /** Shown when the data has nothing to draw; defaults to "No data". */
  empty?: ReactNode;
  isEmpty(data: T): boolean;
  children(data: T): ReactNode;
}

export function QueryCard<T>({ title, source, empty, isEmpty, children }: QueryCardProps<T>) {
  const t = useSdkT();
  const { data, error, loading } = source;
  let body: ReactNode;
  if (loading) body = <LoadingState />;
  else if (data === null) body = <ErrorState title={t("query.failed")} message={error} />;
  else if (isEmpty(data)) body = <p className="text-sm text-muted-foreground">{empty ?? t("query.empty")}</p>;
  else body = children(data);
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <h3 className="truncate text-sm font-medium">{title}</h3>
        {/* The last good data stays on screen while a later call fails. */}
        {data !== null && error ? <span className="shrink-0 text-xs text-muted-foreground">{t("query.failed")}</span> : null}
      </div>
      {body}
    </Card>
  );
}
