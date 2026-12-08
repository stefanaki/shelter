import { Progress, Spinner, useNow } from "@shelter/sdk";
import type { ReactNode } from "react";
import { clock } from "./parts";
import { useT } from "./i18n";

const TICK_MS = 1000;

export function Elapsed({
  label,
  since,
  limit,
}: {
  label: string;
  since: number;
  limit: number;
}) {
  const t = useT();
  const now = useNow(TICK_MS).getTime();
  // A run kept past its limit (an answer not read yet) says no more than the limit.
  const elapsed = Math.min(Math.max(0, (now - since) / 1000), limit);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Progress
        value={(elapsed / limit) * 100}
        aria-label={label}
        className="min-w-0 flex-1"
      />
      <span className="shrink-0 font-mono text-sm text-muted-foreground tabular-nums">
        {t("progress.elapsed", {
          elapsed: clock(elapsed),
          limit: clock(limit),
        })}
      </span>
    </div>
  );
}

export function RunProgress({
  title,
  since,
  limit,
  hint,
  action,
}: {
  title: string;
  since: number;
  limit: number;
  hint: string;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Spinner aria-hidden className="motion-reduce:animate-none" />
          <p role="status" className="text-sm font-medium">
            {title}
          </p>
        </div>
        {action}
      </div>
      <Elapsed label={title} since={since} limit={limit} />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </section>
  );
}
