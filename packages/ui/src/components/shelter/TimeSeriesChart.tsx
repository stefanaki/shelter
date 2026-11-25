// A query's `SeriesData` in a titled card: lines, or stacked areas, over time (shadcn Chart,
// U14). Series take the five chart tokens in order (a sixth named series repeats the first)
// and "other" the muted colour; a legend names each one with its latest value, so identity
// never rests on colour alone.
import { useMemo, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { formatNumber, intlTag, useLocale, type Locale } from "../../i18n";
import type { QueryState } from "../../query";
import type { Series, SeriesData } from "../../wire.gen";
import { ChartContainer, ChartTooltip, type ChartConfig } from "../ui/chart";
import { QueryCard } from "./QueryCard";

interface TimeSeriesChartProps {
  title: string;
  /** `useQuery`'s state for an operation that returns `SeriesData`. */
  query: QueryState<unknown>;
  /** Stack the series as areas, so the top is their sum. */
  stacked?: boolean;
}

/** The name of the series that sums the rest. */
const OTHER = "other";
const TOKENS = 5;
const TWO_DAYS_S = 2 * 86400;

export function TimeSeriesChart({
  title,
  query,
  stacked = false,
}: TimeSeriesChartProps) {
  return (
    <QueryCard
      title={title}
      query={query}
      kind="series"
      isEmpty={(d) => d.series.length === 0 || d.times.length === 0}
    >
      {(data) => <Chart data={data} stacked={stacked} />}
    </QueryCard>
  );
}

const colourOf = (s: Series, i: number) =>
  s.name === OTHER
    ? "var(--muted-foreground)"
    : `var(--chart-${(i % TOKENS) + 1})`;

/** Series are keyed `s0`, `s1`…: a name may hold characters a CSS variable cannot. */
const keyOf = (i: number) => `s${i}`;

type Row = Record<string, number | null>;

function Chart({ data, stacked }: { data: SeriesData; stacked: boolean }) {
  const locale = useLocale();
  const config: ChartConfig = Object.fromEntries(
    data.series.map((s, i) => [
      keyOf(i),
      { label: s.name, color: colourOf(s, i) },
    ]),
  );
  const rows: Row[] = data.times.map((t, j) => ({
    t,
    ...Object.fromEntries(
      data.series.map((s, i) => [keyOf(i), s.values[j] ?? null]),
    ),
  }));
  const first = data.times[0] ?? 0;
  const span = (data.times[data.times.length - 1] ?? first) - first;
  const tick = timeFormat(
    locale,
    span > TWO_DAYS_S
      ? { weekday: "short", hour: "2-digit" }
      : { hour: "2-digit", minute: "2-digit" },
  );
  const when = timeFormat(locale, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  // Recharts sizes the axis in pixels; the labels follow the root size.
  const rem = useMemo(
    () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
    [],
  );
  const axes = [
    <CartesianGrid key="grid" vertical={false} />,
    <XAxis
      key="x"
      dataKey="t"
      type="number"
      scale="time"
      domain={["dataMin", "dataMax"]}
      tickFormatter={tick}
      tickLine={false}
      axisLine={false}
      minTickGap={rem * 2}
    />,
    <YAxis
      key="y"
      domain={[0, "auto"]}
      tickFormatter={(v: number) => formatNumber(v, locale)}
      tickLine={false}
      axisLine={false}
      width={rem * 2.5}
    />,
    <ChartTooltip
      key="tooltip"
      isAnimationActive={false}
      content={<Tip data={data} locale={locale} when={when} />}
    />,
  ];
  const last = data.times.length - 1;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ChartContainer config={config} className="h-48 w-full">
        {stacked ? (
          <AreaChart data={rows}>
            {axes}
            {data.series.map((s, i) => (
              <Area
                key={keyOf(i)}
                dataKey={keyOf(i)}
                name={s.name}
                type="monotone"
                stackId="stack"
                stroke={`var(--color-${keyOf(i)})`}
                fill={`var(--color-${keyOf(i)})`}
                fillOpacity={0.4}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        ) : (
          <LineChart data={rows}>
            {axes}
            {data.series.map((s, i) => (
              <Line
                key={keyOf(i)}
                dataKey={keyOf(i)}
                name={s.name}
                type="monotone"
                stroke={`var(--color-${keyOf(i)})`}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </ChartContainer>
      <ul className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs">
        {data.series.map((s, i) => (
          <li
            key={keyOf(i)}
            className="flex min-w-0 items-center gap-1.5"
            data-colour={colourOf(s, i)}
          >
            <Swatch colour={colourOf(s, i)} />
            <span className="truncate text-muted-foreground">{s.name}</span>
            <span className="font-mono tabular-nums">
              {formatNumber(s.values[last], locale, data.unit)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Swatch({ colour }: { colour: string }) {
  // The series' colour is data, not a style choice.
  return (
    <span
      className="h-2 w-2 shrink-0 rounded-sm"
      style={{ backgroundColor: colour }}
      aria-hidden
    />
  );
}

function timeFormat(
  locale: Locale,
  options: Intl.DateTimeFormatOptions,
): (seconds: number) => string {
  const format = new Intl.DateTimeFormat(intlTag(locale), options);
  return (seconds) => format.format(new Date(seconds * 1000));
}

/** The values at the pointer, in the legend's order. */
function Tip({
  active,
  label,
  data,
  locale,
  when,
}: Partial<Pick<TooltipContentProps<number, string>, "active" | "label">> & {
  data: SeriesData;
  locale: Locale;
  when(s: number): string;
}): ReactNode {
  if (!active || typeof label !== "number") return null;
  const at = data.times.indexOf(label);
  return (
    <div className="grid min-w-32 gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{when(label)}</span>
      {data.series.map((s, i) => (
        <div key={keyOf(i)} className="flex items-center gap-2">
          <Swatch colour={colourOf(s, i)} />
          <span className="flex-1 text-muted-foreground">{s.name}</span>
          <span className="font-mono tabular-nums">
            {formatNumber(s.values[at], locale, data.unit)}
          </span>
        </div>
      ))}
    </div>
  );
}
