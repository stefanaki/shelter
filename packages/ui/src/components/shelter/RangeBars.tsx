import type { Icon as IconType } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

interface RangeRow {
  key: string;
  label: ReactNode;
  icon?: IconType;
  /** What the glyph shows, in words (a day's weather): it names the glyph to a screen
   * reader, which would else hear the row without it. */
  iconLabel?: string;
  low: number;
  high: number;
}

/** A bar this narrow still shows that the range exists. */
const MIN_WIDTH = 3;

export function RangeBars({
  rows,
  format,
}: {
  rows: readonly RangeRow[];
  format(value: number): string;
}) {
  if (rows.length === 0) return null;
  const lo = Math.min(...rows.map((r) => r.low));
  const span = Math.max(1, Math.max(...rows.map((r) => r.high)) - lo);
  const percent = (n: number) => (n / span) * 100;
  const width = (r: RangeRow) => Math.max(percent(r.high - r.low), MIN_WIDTH);
  return (
    <table className="w-full border-collapse text-sm">
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th
              scope="row"
              className="whitespace-nowrap py-1 pr-3 text-left font-normal text-muted-foreground"
            >
              {r.label}
            </th>
            <td className="py-1 pr-3">
              {r.icon ? (
                <Icon icon={r.icon} size="sm" label={r.iconLabel} />
              ) : null}
            </td>
            <td className="whitespace-nowrap py-1 pr-3 text-right tabular-nums text-muted-foreground">
              {format(r.low)}
            </td>
            <td className="w-full py-1">
              <div className="relative h-1.5 rounded-full bg-muted">
                <div
                  className="absolute inset-y-0 rounded-full bg-linear-to-r from-info to-warning"
                  // Where the range sits on the shared scale is data, not a style choice.
                  style={{
                    left: `${Math.min(percent(r.low - lo), 100 - width(r))}%`,
                    width: `${width(r)}%`,
                  }}
                />
              </div>
            </td>
            <td className="whitespace-nowrap py-1 pl-3 text-right tabular-nums">
              {format(r.high)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
