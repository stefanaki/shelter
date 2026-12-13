import { act, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatNumber } from "../../i18n";
import { useQuery, type QueryState } from "../../query";
import { fakeHost } from "../../testing";
import type { SeriesData, TableData } from "../../wire.gen";
import { DataTable } from "./DataTable";
import { TimeSeriesChart } from "./TimeSeriesChart";

const TABLE: TableData = {
  kind: "table",
  columns: [
    { key: "name", label: { en: "Pod", el: "Pod" }, align: "start" },
    {
      key: "restarts",
      label: { en: "Restarts", el: "Επανεκκινήσεις" },
      align: "end",
    },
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
const ok = <T,>(data: T): QueryState<T> => ({
  data,
  error: null,
  loading: false,
});
const LOADING = { data: null, error: null, loading: true };
const FAILED = {
  data: null,
  error: "Prometheus did not answer",
  loading: false,
};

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
    render(<DataTable title="Pods" query={ok(TABLE)} />);
    const heading = screen.getByRole("columnheader", {
      name: "Επανεκκινήσεις",
    });
    expect(heading.className).toContain("text-right");
    const cell = screen.getByRole("cell", { name: "1.235" });
    expect(cell.className).toContain("text-right");
    expect(screen.getByRole("cell", { name: "fine" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("scrolls inside its own area", () => {
    fakeHost();
    render(<DataTable title="Pods" query={ok(TABLE)} />);
    expect(
      screen.getByRole("table").closest("[data-radix-scroll-area-viewport]"),
    ).not.toBeNull();
  });

  it("says when it has no rows, is loading, or failed", () => {
    fakeHost();
    render(
      <>
        <DataTable
          title="Empty"
          query={ok({ ...TABLE, rows: [] })}
          empty="All pods healthy"
        />
        <DataTable title="Default" query={ok({ ...TABLE, rows: [] })} />
        <DataTable title="Loading" query={LOADING} />
        <DataTable title="Failed" query={FAILED} />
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
    render(
      <DataTable
        title="Pods"
        query={{ data: TABLE, error: "timed out", loading: false }}
      />,
    );
    expect(screen.getByRole("cell", { name: "crashy-7d9f" })).toBeTruthy();
    expect(screen.getByText("Can't load right now")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("TimeSeriesChart", () => {
  it("names each series in its legend with its latest value", () => {
    fakeHost();
    render(
      <TimeSeriesChart title="CPU by namespace" query={ok(SERIES)} stacked />,
    );
    expect(screen.getByText("CPU by namespace")).toBeTruthy();
    const legend = screen.getByRole("list");
    const items = within(legend).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "kube-system1.5 cores",
      "Other—",
    ]);
    expect(items.map((li) => li.dataset.colour)).toEqual([
      "var(--chart-1)",
      "var(--muted-foreground)",
    ]);
  });

  it("names the summed rest in the person's words", () => {
    fakeHost([], { locale: "el" });
    render(<TimeSeriesChart title="CPU" query={ok(SERIES)} stacked />);
    expect(
      within(screen.getByRole("list"))
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["kube-system1,5 cores", "Άλλα—"]);
  });

  it("says when it has no series, is loading, or failed", () => {
    fakeHost();
    render(
      <>
        <TimeSeriesChart title="Empty" query={ok({ ...SERIES, series: [] })} />
        <TimeSeriesChart title="Loading" query={LOADING} />
        <TimeSeriesChart title="Failed" query={FAILED} />
      </>,
    );
    expect(screen.getByText("No data")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(screen.getByText("Prometheus did not answer")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("a query's data", () => {
  afterEach(() => vi.restoreAllMocks());

  function Pods() {
    return <DataTable title="Pods" query={useQuery("k8s", "k8s.pods", {})} />;
  }
  function Cpu() {
    return (
      <TimeSeriesChart title="CPU" query={useQuery("k8s", "k8s.cpu", {})} />
    );
  }

  it("draws what the operation returns", async () => {
    const host = fakeHost();
    render(<Pods />);
    await act(async () => host.calls[0]!.resolve(TABLE));
    expect(screen.getByRole("cell", { name: "crashy-7d9f" })).toBeTruthy();
  });

  it("of another kind is an error in words, and what came goes to the console", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = fakeHost();
    const { rerender } = render(<Cpu />);
    await act(async () => host.calls[0]!.resolve(TABLE));
    expect(
      within(screen.getByRole("alert")).getByText("It got data it can't show"),
    ).toBeTruthy();
    expect(screen.queryByText(/expected/)).toBeNull();
    // Headed a level under where it sits: here, a page's own level.
    expect(screen.getByRole("heading", { name: "CPU" }).tagName).toBe("H2");
    rerender(<Cpu />);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "CPU: expected series data, got table",
    );
  });

  it("is an error when the reply is not data", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = fakeHost();
    render(
      <>
        <Cpu />
        <Pods />
      </>,
    );
    await act(async () => {
      host.calls[0]!.resolve(null);
      host.calls[1]!.resolve("ok");
    });
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    expect(alerts).toEqual([
      expect.stringContaining("It got data it can't show"),
      expect.stringContaining("It got data it can't show"),
    ]);
    expect(logged.mock.calls).toEqual([
      ["CPU: expected series data, got null"],
      ["Pods: expected table data, got string"],
    ]);
  });
});
