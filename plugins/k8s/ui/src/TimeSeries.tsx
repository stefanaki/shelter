// A line or stacked-area chart of a query returning SeriesData (uPlot, on a canvas).
// Colors: the categorical palette's dark steps, in fixed slot order (checked against the
// card surface with the dataviz validator); "other" is neutral gray. Identity never rests on
// color alone: the legend names every series and shows its value at the cursor.
import { useEffect, useMemo, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { intlTag, Panel, useDataSource, useLocale, type Locale, type Series, type SeriesData } from "@shelter/sdk";
import { formatValue } from "./format";
import { useT } from "./i18n";
import css from "./k8s.module.css";

export const SERIES_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c"];
export const OTHER_COLOR = "#8a8f9c";
const SURFACE = "#161c30"; // the card over the page background: the gaps between stacked fills

export const colorOf = (s: Series, i: number): string =>
  s.name === "other" ? OTHER_COLOR : (SERIES_COLORS[i % SERIES_COLORS.length] ?? OTHER_COLOR);

export interface Prepared {
  times: number[];
  /** Per series, in input order: the values to show (null is a gap). */
  values: (number | null)[][];
  /** What uPlot draws, in draw order. Stacked: cumulative sums, the top band first, so the
   * bands below paint over each fill (down to zero). */
  drawn: { index: number; points: (number | null)[] }[];
}

export function prepare(data: SeriesData, stacked: boolean): Prepared {
  const times = data.times;
  const values = data.series.map((s) => s.values);
  if (!stacked) return { times, values, drawn: values.map((points, index) => ({ index, points })) };
  const cumulative: number[][] = [];
  values.forEach((vals, i) => {
    const below = cumulative[i - 1];
    cumulative.push(vals.map((v, j) => (v ?? 0) + (below?.[j] ?? 0)));
  });
  const drawn = cumulative.map((points, index) => ({ index, points: points as (number | null)[] }));
  return { times, values, drawn: drawn.reverse() };
}

export interface TimeSeriesProps {
  title: string;
  connection: string | undefined;
  query: string | undefined; // a query of the page returning SeriesData
  args?: Record<string, unknown>;
  refresh?: number; // seconds
  stacked?: boolean;
}

export function TimeSeries({ title, connection, query, args, refresh = 60, stacked = false }: TimeSeriesProps) {
  const locale = useLocale();
  const t = useT();
  const { data, error, loading } = useDataSource({ connection, query, args, refresh, kind: "series" });
  const aside = error ? t("data.error") : loading ? t("data.loading") : null;
  return (
    <Panel title={title} className={css.timeseries} aside={aside}>
      {data && data.series.length > 0 ? (
        <Chart data={data} stacked={stacked} locale={locale} />
      ) : (
        !loading && <p className="muted">{error ?? t("data.empty")}</p>
      )}
    </Panel>
  );
}

function Chart({ data, stacked, locale }: { data: SeriesData; stacked: boolean; locale: Locale }) {
  const box = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const prepared = useMemo(() => prepare(data, stacked), [data, stacked]);
  const shape = `${stacked}|${data.unit}|${data.series.map((s) => s.name).join(",")}`;

  // Build the chart when the set of series changes; otherwise only swap the data.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const root = getComputedStyle(document.documentElement);
    const rem = parseFloat(root.fontSize) || 16; // 24px on the TV, 16px on phones
    const axis = {
      stroke: root.getPropertyValue("--muted").trim(),
      grid: { stroke: root.getPropertyValue("--line").trim(), width: 1 },
      ticks: { show: false },
      font: `300 ${Math.round(rem * 0.72)}px Outfit, Commissioner, sans-serif`,
    };
    const times = prepared.times;
    const span = times.length > 1 ? (times[times.length - 1] ?? 0) - (times[0] ?? 0) : 0;
    const timeFmt = new Intl.DateTimeFormat(
      intlTag(locale),
      span > 2 * 86400 ? { weekday: "short", hour: "2-digit" } : { hour: "2-digit", minute: "2-digit" },
    );
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: el.clientHeight,
      legend: { show: false },
      cursor: { y: false, points: { show: false }, drag: { x: false, y: false } },
      scales: { y: { range: (_u, _min, max) => [0, max > 0 ? max * 1.08 : 1] } },
      axes: [
        {
          ...axis,
          space: rem * 5,
          values: (_u, ticks) => ticks.map((v) => timeFmt.format(new Date(v * 1000))),
        },
        {
          ...axis,
          size: Math.round(rem * 2.6),
          space: rem * 2,
          values: (_u, ticks) => ticks.map((v) => formatValue(v, null, locale)),
        },
      ],
      series: [
        {},
        ...prepared.drawn.map(({ index }) => {
          const color = colorOf(data.series[index] ?? { name: "", values: [] }, index);
          return stacked
            ? { stroke: SURFACE, width: 2, fill: color, points: { show: false } }
            : { stroke: color, width: 2, points: { show: false } };
        }),
      ],
      hooks: { setCursor: [(u) => setCursor(u.cursor.idx ?? null)] },
    };
    const u = new uPlot(opts, [prepared.times, ...prepared.drawn.map((d) => d.points)], el);
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
    // The effect below applies `prepared`; rebuild only when the shape changes.
  }, [shape, locale]);

  useEffect(() => {
    plot.current?.setData([prepared.times, ...prepared.drawn.map((d) => d.points)]);
  }, [prepared]);

  const last = prepared.times.length - 1;
  const at = Math.min(cursor ?? last, last); // a cursor kept from longer data
  const when = prepared.times[at];
  return (
    <div>
      <div className={css.chartPlot} ref={box} />
      <ul className={css.chartLegend}>
        {data.series.map((s, i) => (
          <li key={s.name}>
            <span className={css.swatch} style={{ background: colorOf(s, i) }} />
            <span className={css.legendName}>{s.name}</span>
            <span className={css.legendValue}>{formatValue(prepared.values[i]?.[at], data.unit, locale)}</span>
          </li>
        ))}
        {cursor != null && when != null && (
          <li className="muted">
            {new Date(when * 1000).toLocaleTimeString(intlTag(locale), { hour: "2-digit", minute: "2-digit" })}
          </li>
        )}
      </ul>
    </div>
  );
}
