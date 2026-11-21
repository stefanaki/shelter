import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SeriesData, TableData } from "../../api.gen";
import { SurfaceContext } from "../../host";
import { formatNumber } from "../../i18n";
import type { SourceState } from "../../source";
import { fakeHost } from "../../testing";
import { DataTable } from "./DataTable";
import { TimeSeriesChart } from "./TimeSeriesChart";

const TABLE: TableData = {
  kind: "table",
  columns: [
    { key: "name", label: { en: "Pod", el: "Pod" }, align: "start" },
    { key: "restarts", label: { en: "Restarts", el: "Επανεκκινήσεις" }, align: "end" },
  ],
  rows: [
    { name: "crashy-7d9f", restarts: 1234.5 },
    { name: "fine", restarts: null },
  ],
};
const SERIES: SeriesData = {
  kind: "series",
  unit: "cores",
  times: [0, 60],
  series: [
    { name: "kube-system", values: [1.25, 1.5] },
    { name: "other", values: [0.5, null] },
  ],
};
const ok = <T,>(data: T): SourceState<T> => ({ data, error: null, loading: false });
const LOADING = { data: null, error: null, loading: true };
const FAILED = { data: null, error: "Prometheus did not answer", loading: false };

describe("formatNumber", () => {
  it("keeps fewer decimals as a number grows, and marks a missing one", () => {
    expect(formatNumber(0.1234, "en")).toBe("0.12");
    expect(formatNumber(4.83, "en", "%")).toBe("4.8 %");
    expect(formatNumber(1234.5, "el")).toBe("1.235");
    expect(formatNumber(null, "en", "GiB")).toBe("—");
  });
});

describe("DataTable", () => {
  it("draws its columns in the UI's language, numbers formatted and aligned to the end", () => {
    fakeHost([], { locale: "el" });
    render(<DataTable title="Pods" source={ok(TABLE)} />);
    const heading = screen.getByRole("columnheader", { name: "Επανεκκινήσεις" });
    expect(heading.className).toContain("text-right");
    const cell = screen.getByRole("cell", { name: "1.235" });
    expect(cell.className).toContain("text-right");
    expect(screen.getByRole("cell", { name: "fine" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("scrolls inside its own area off the TV, and flows with the page on it", () => {
    fakeHost();
    const { unmount } = render(<DataTable title="Pods" source={ok(TABLE)} />);
    expect(screen.getByRole("table").closest("[data-radix-scroll-area-viewport]")).not.toBeNull();
    unmount();
    render(
      <SurfaceContext.Provider value="tv">
        <DataTable title="Pods" source={ok(TABLE)} />
      </SurfaceContext.Provider>,
    );
    expect(screen.getByRole("table").closest("[data-radix-scroll-area-viewport]")).toBeNull();
  });

  it("says when it has no rows, is loading, or failed", () => {
    fakeHost();
    render(
      <>
        <DataTable title="Empty" source={ok({ ...TABLE, rows: [] })} empty="All pods healthy" />
        <DataTable title="Default" source={ok({ ...TABLE, rows: [] })} />
        <DataTable title="Loading" source={LOADING} />
        <DataTable title="Failed" source={FAILED} />
      </>,
    );
    expect(screen.getByText("All pods healthy")).toBeTruthy();
    expect(screen.getByText("No data")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Can't load right now")).toBeTruthy();
    expect(within(alert).getByText("Prometheus did not answer")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("keeps the last rows when a later call fails, and says so", () => {
    fakeHost();
    render(<DataTable title="Pods" source={{ data: TABLE, error: "timed out", loading: false }} />);
    expect(screen.getByRole("cell", { name: "crashy-7d9f" })).toBeTruthy();
    expect(screen.getByText("Can't load right now")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("TimeSeriesChart", () => {
  it("names each series in its legend with its latest value", () => {
    fakeHost();
    render(<TimeSeriesChart title="CPU by namespace" source={ok(SERIES)} stacked />);
    expect(screen.getByText("CPU by namespace")).toBeTruthy();
    const legend = screen.getByRole("list");
    const items = within(legend).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["kube-system1.5 cores", "other—"]);
    expect(items.map((li) => li.dataset.colour)).toEqual(["rgb(var(--chart-1))", "rgb(var(--muted-foreground))"]);
  });

  it("says when it has no series, is loading, or failed", () => {
    fakeHost();
    render(
      <>
        <TimeSeriesChart title="Empty" source={ok({ ...SERIES, series: [] })} />
        <TimeSeriesChart title="Loading" source={LOADING} />
        <TimeSeriesChart title="Failed" source={FAILED} />
      </>,
    );
    expect(screen.getByText("No data")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(screen.getByText("Prometheus did not answer")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
