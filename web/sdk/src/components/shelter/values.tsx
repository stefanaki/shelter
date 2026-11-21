// Labelled values: a stat (a card's hero) and a label-value row (a detail view).
import type { ReactNode } from "react";
import { Card } from "../ui/card";

export interface StatProps {
  /** Left out on a card, whose frame names it. */
  label?: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
  /** In a Card of its own: one of a page's headline numbers. */
  card?: boolean;
}

/** A labelled value, large. */
export function Stat({ card, ...props }: StatProps) {
  return card ? <StatCard {...props} /> : <StatBody {...props} />;
}

function StatCard(props: Omit<StatProps, "card">) {
  return (
    <Card className="min-w-0 p-4">
      <StatBody {...props} />
    </Card>
  );
}

function StatBody({ label, value, unit, hint }: Omit<StatProps, "card">) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label ? <span className="truncate text-xs text-muted-foreground">{label}</span> : null}
      <span className="flex items-baseline gap-1">
        <span className="truncate text-3xl font-semibold tabular-nums leading-none">{value}</span>
        {unit ? <span className="text-sm text-muted-foreground">{unit}</span> : null}
      </span>
      {hint ? <span className="truncate text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** A label on the left, its value on the right. */
export function ValueRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 border-b py-2 text-sm last:border-b-0">
      <span className="truncate text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right font-medium tabular-nums">{value}</span>
    </div>
  );
}
