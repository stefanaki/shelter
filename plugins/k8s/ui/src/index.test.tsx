import type { PluginUi } from "@shelter/sdk";
import { render, screen, within } from "@testing-library/react";
import type { PageOut, SeriesData, TableData } from "@shelter/sdk";
import { SurfaceContext } from "@shelter/sdk";
import { entity, fakeHost, type FakeHostOptions } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import K8sUi from "./index";
import type { Alerts } from "./types.gen";

const page = (connection: string): PageOut => ({
  id: `${connection}.cluster`,
  connection,
  title: { en: "Cluster", el: "Cluster" },
  icon: "server",
  entities: ["cpu", "memory", "pods", "pods_unhealthy", "nodes", "alerts"].map((l) => `${connection}.${l}`),
  queries: ["k8s.cpu_by_namespace", "k8s.memory_by_namespace", "k8s.unhealthy_pods"],
});
const sensor = (id: string, value: number | null, unit: string | null = null) =>
  entity(id, "k8s.sensor", { value, unit }, { capabilities: ["numeric"], guests: true });
const ALERTS: Alerts = {
  alerts: [{ id: "a", name: "KubeProxyDown", severity: "critical", summary: "Gone.", namespace: null, since: 0 }],
  latest: null,
};
const alerts = (id: string) => entity(id, "k8s.alerts", { ...ALERTS }, { name: "Cluster alerts", guests: true });

const SERIES: SeriesData = {
  kind: "series",
  unit: "cores",
  times: [0, 60],
  series: [
    { name: "kube-system", values: [1.25, 1.5] },
    { name: "other", values: [0.5, null] },
  ],
};
const TABLE: TableData = {
  kind: "table",
  columns: [
    { key: "name", label: { en: "Pod", el: "Pod" }, align: "start" },
    { key: "restarts", label: { en: "Restarts", el: "Επανεκκινήσεις" }, align: "end" },
  ],
  rows: [{ name: "crashy-7d9f", restarts: 12 }],
};

/** A host whose queries answer with `table` for unhealthy pods and SERIES otherwise. */
function host(connection: string, table: TableData, opts: FakeHostOptions = {}) {
  const asked: [string, Record<string, unknown>][] = [];
  const h = fakeHost([sensor(`${connection}.cpu`, 4.83, "%"), sensor(`${connection}.nodes`, 3), alerts(`${connection}.alerts`)], {
    pages: [page(connection)],
    answer(op, args) {
      asked.push([op, args]);
      return op.endsWith(".unhealthy_pods") ? table : SERIES;
    },
    ...opts,
  });
  return { ...h, asked };
}

test("a guest on the TV sees the cluster's numbers, charts, alerts and unhealthy pods", async () => {
  const h = host("k8s", TABLE, { role: "guest" });
  render(<SurfaceContext.Provider value="tv">{K8sUi.page!({ page: "k8s.cluster", surface: "tv" })}</SurfaceContext.Provider>);
  expect(screen.getByText("CPU")).toBeTruthy();
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(screen.getByText("Nodes")).toBeTruthy();
  expect(screen.queryByText("Memory")).toBeNull(); // no entity, no tile
  const alerts = screen.getAllByRole("table")[0]!;
  expect(within(alerts).getByRole("columnheader", { name: "Severity" })).toBeTruthy();
  expect(within(alerts).getByRole("cell", { name: "KubeProxyDown" })).toBeTruthy();
  expect(within(alerts).getByRole("cell", { name: "Critical" })).toBeTruthy(); // in words, not only colour
  expect(await screen.findByRole("cell", { name: "crashy-7d9f" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Restarts" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "12" })).toBeTruthy();
  expect(document.querySelector("[data-radix-scroll-area-viewport]")).toBeNull(); // tables flow with the page
  expect((await screen.findAllByText("kube-system")).length).toBe(2); // CPU and memory charts
  expect(screen.getAllByText("1.5 cores")).toHaveLength(2); // each legend at the last point
  expect(h.asked).toEqual(
    expect.arrayContaining([
      ["k8s.cpu_by_namespace", { range: "6h", connection: "k8s" }],
      ["k8s.memory_by_namespace", { range: "6h", connection: "k8s" }],
      ["k8s.unhealthy_pods", { connection: "k8s" }],
    ]),
  );
});

test("a second cluster's page draws its own entities and calls with its connection", async () => {
  const h = host("lab", { ...TABLE, rows: [] });
  render(<>{K8sUi.page!({ page: "lab.cluster", surface: "mobile" })}</>);
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(await screen.findByText("All pods healthy")).toBeTruthy();
  expect(h.asked.every(([, args]) => args.connection === "lab")).toBe(true);
});

test("empty series and no alerts say so in their cards", async () => {
  fakeHost([entity("k8s.alerts", "k8s.alerts", { alerts: [] })], {
    pages: [page("k8s")],
    answer: (op) => (op.endsWith(".unhealthy_pods") ? TABLE : { ...SERIES, series: [] }),
  });
  render(<>{K8sUi.page!({ page: "k8s.cluster", surface: "mobile" })}</>);
  expect(await screen.findAllByText("No data")).toHaveLength(2);
  expect(screen.getByText("No alerts")).toBeTruthy();
});

test("a failed query shows in its card and raises no notice", async () => {
  const h = fakeHost([], {
    pages: [page("k8s")],
    answer() {
      throw new Error("connection 'k8s' is not running");
    },
  });
  render(<>{K8sUi.page!({ page: "k8s.cluster", surface: "mobile" })}</>);
  expect(await screen.findAllByText("connection 'k8s' is not running")).toHaveLength(3);
  expect(screen.getAllByText("Can't load right now")).toHaveLength(3);
  expect(h.notices).toEqual([]);
});

test("no query is called before the page arrives", () => {
  const h = fakeHost([sensor("k8s.cpu", 1)]);
  render(<>{K8sUi.page!({ page: "k8s.cluster", surface: "tv" })}</>);
  expect(screen.getByText("1")).toBeTruthy(); // the numbers do not wait for it
  expect(h.calls).toEqual([]);
});

test("a sensor's card is its number; other slots are left to the shell", () => {
  const cpu = sensor("k8s.cpu", 4.83, "%");
  fakeHost([cpu]);
  render(<>{K8sUi.card!({ entity: cpu, size: { w: 2, h: 2 }, surface: "tv" })}</>);
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(screen.getByText("%")).toBeTruthy();
  expect(screen.queryByText("k8s.cpu")).toBeNull(); // the frame names it
  expect(K8sUi.page!({ page: "k8s.other", surface: "tv" })).toBeNull();
  expect((K8sUi as PluginUi).idle).toBeUndefined();
  expect((K8sUi as PluginUi).detail).toBeUndefined();
});

test("a number without a live value says why", () => {
  const stale = sensor("k8s.pods", 41);
  const restored = { ...stale, state: { ...stale.state!, status: "restored" as const } };
  const offline = { ...stale, id: "k8s.nodes", state: { value: { value: null }, status: "offline" as const, at: 0 } };
  fakeHost([restored, offline]);
  render(
    <>
      {K8sUi.card!({ entity: restored, size: { w: 2, h: 2 }, surface: "mobile" })}
      {K8sUi.card!({ entity: offline, size: { w: 2, h: 2 }, surface: "mobile" })}
    </>,
  );
  expect(screen.getByText("41")).toBeTruthy();
  expect(screen.getByText("Last known")).toBeTruthy();
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByText("Unavailable")).toBeTruthy();
});

test("the alerts card says how long each alert has fired, or that none fire", () => {
  const now = Date.now() / 1000;
  const firing = entity("k8s.alerts", "k8s.alerts", {
    alerts: [
      { id: "a", name: "NodeDown", severity: "warning", since: now - 3 * 3600, namespace: "kube-system", summary: "A node is gone." },
      { id: "b", name: "Old", severity: "none", since: now - 3 * 86400 },
    ],
  });
  const quiet = entity("k8s.quiet", "k8s.alerts", { alerts: [] });
  fakeHost([firing, quiet]);
  render(
    <>
      {K8sUi.card!({ entity: firing, size: { w: 4, h: 3 }, surface: "mobile" })}
      {K8sUi.card!({ entity: quiet, size: { w: 3, h: 2 }, surface: "mobile" })}
    </>,
  );
  expect(screen.getByText("2 firing")).toBeTruthy();
  expect(screen.getByText("Warning")).toBeTruthy();
  expect(screen.getByText("kube-system")).toBeTruthy();
  expect(screen.getByText("A node is gone.")).toBeTruthy();
  expect(screen.getByText("3 h")).toBeTruthy();
  expect(screen.getByText("Info")).toBeTruthy(); // an unknown severity
  expect(screen.getByText("3 d")).toBeTruthy();
  expect(screen.getByText("No alerts")).toBeTruthy();
});

test("a narrow alerts card leaves the summaries to wider sizes", () => {
  const firing = entity("k8s.alerts", "k8s.alerts", {
    alerts: [{ id: "a", name: "NodeDown", severity: "critical", since: 0, summary: "A node is gone." }],
  });
  fakeHost([firing]);
  render(<>{K8sUi.card!({ entity: firing, size: { w: 3, h: 2 }, surface: "mobile" })}</>);
  expect(screen.getByText("NodeDown")).toBeTruthy();
  expect(screen.getByText("Critical")).toBeTruthy();
  expect(screen.queryByText("A node is gone.")).toBeNull();
});
