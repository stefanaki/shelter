// Labelled values: a stat (a card's hero) and a label-value row (a detail view).
import type { ReactNode } from "react";

/** A labelled value, large. */
export function Stat({ label, value, unit, hint }: { label: ReactNode; value: ReactNode; unit?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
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
