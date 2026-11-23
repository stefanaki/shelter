import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PageOut, SeriesData, TableData } from "./api.gen";
import { useDataSource, usePage } from "./hooks";
import { fakeHost } from "./testing";

const CLUSTER: PageOut = {
  id: "k8s.cluster",
  connection: "k8s",
  title: "Cluster",
  icon: null,
  entities: [],
  queries: ["k8s.cpu", "k8s.pods"],
};
const series = (value: number): SeriesData => ({
  kind: "series",
  times: [1, 2],
  unit: "cores",
  series: [{ name: "kube-system", values: [value, null] }],
});
const table: TableData = { kind: "table", columns: [], rows: [] };

/** A page that draws its first query's chart as text. */
function Cpu({ page, hours = 6 }: { page: string; hours?: number }) {
  const p = usePage(page);
  const { data, error, loading } = useDataSource({
    connection: p?.connection,
    query: p?.queries[0],
    args: { hours },
    refresh: 60,
    kind: "series",
  });
  if (loading) return <p>loading</p>;
  return (
    <p>
      {data ? `cpu ${data.series[0]?.values[0]}` : "no data"}
      {error ? ` (${error})` : ""}
    </p>
  );
}

let host: ReturnType<typeof fakeHost>;
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers();
  host = fakeHost([], { pages: [CLUSTER] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a page's query is a call with its connection and args, made again on refresh", async () => {
  render(<Cpu page="k8s.cluster" />);
  expect(screen.getByText("loading")).toBeTruthy();
  expect(host.calls.map((c) => [c.action, c.args])).toEqual([["k8s.cpu", { hours: 6, connection: "k8s" }]]);

  host.calls[0]!.resolve(series(2));
  await flush();
  expect(screen.getByText("cpu 2")).toBeTruthy();

  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(host.calls).toHaveLength(2);
  host.calls[1]!.resolve(series(3));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();
});

test("a failed call keeps the last data, shows why, and tells nobody else", async () => {
  render(<Cpu page="k8s.cluster" />);
  host.calls[0]!.resolve(series(2));
  await flush();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  host.calls[1]!.reject("connection 'k8s' is not running");
  await flush();
  expect(screen.getByText("cpu 2 (connection 'k8s' is not running)")).toBeTruthy();
  expect(host.notices).toEqual([]);
});

test("data of another kind is an error", async () => {
  render(<Cpu page="k8s.cluster" />);
  host.calls[0]!.resolve(table);
  await flush();
  expect(screen.getByText("no data (expected series data, got table)")).toBeTruthy();
});

test("new args start over; equal ones do not", async () => {
  const { rerender } = render(<Cpu page="k8s.cluster" hours={6} />);
  host.calls[0]!.resolve(series(2));
  await flush();
  rerender(<Cpu page="k8s.cluster" hours={6} />);
  await flush();
  expect(host.calls).toHaveLength(1);

  rerender(<Cpu page="k8s.cluster" hours={24} />);
  expect(screen.getByText("loading")).toBeTruthy();
  expect(host.calls[1]?.args).toEqual({ hours: 24, connection: "k8s" });
});

test("no calls while the page is hidden; one when it shows again", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  render(<Cpu page="k8s.cluster" />);
  expect(host.calls).toHaveLength(0);

  visibility.mockReturnValue("visible");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(host.calls).toHaveLength(1);
});

test("no call until the page arrives", async () => {
  host.setPages([]);
  render(<Cpu page="k8s.cluster" />);
  await flush();
  expect(host.calls).toHaveLength(0);
  expect(screen.getByText("loading")).toBeTruthy();

  act(() => host.setPages([CLUSTER]));
  expect(host.calls.map((c) => c.action)).toEqual(["k8s.cpu"]);
});

test("an older reply never replaces a newer one", async () => {
  render(<Cpu page="k8s.cluster" />);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(host.calls).toHaveLength(2);
  host.calls[1]!.resolve(series(3));
  await flush();
  host.calls[0]!.resolve(series(2));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();

  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(host.calls).toHaveLength(3); // one refresh timer, not two
});

test("a reply that is not data is an error", async () => {
  render(<Cpu page="k8s.cluster" />);
  host.calls[0]!.resolve(null);
  await flush();
  expect(screen.getByText("no data (expected series data, got null)")).toBeTruthy();
});
