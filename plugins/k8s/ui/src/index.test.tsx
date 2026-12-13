import { signalTone, type SeriesData, type TableData } from "@shelter/sdk";
import { render, screen, within } from "@testing-library/react";
import {
  Card,
  entity,
  fakeHost,
  type FakeHostOptions,
} from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import K8sUi from "./index";
import type { AlertsState } from "./types.gen";

const ClusterPage = K8sUi.pages.find((p) => p.id === "cluster")!.view;

const sensor = (id: string, value: number | null, unit: string | null = null) =>
  entity(id, "k8s.sensor", { value, unit }, { guests: true });
const ALERTS: AlertsState = {
  alerts: [
    {
      id: "a",
      name: "KubeProxyDown",
      severity: "critical",
      summary: "Gone.",
      namespace: null,
      since: 0,
    },
  ],
  latest: null,
};
const alerts = (id: string) =>
  entity(
    id,
    "k8s.alerts",
    { ...ALERTS },
    { name: "Cluster alerts", guests: true },
  );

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
    {
      key: "restarts",
      label: { en: "Restarts", el: "Επανεκκινήσεις" },
      align: "end",
    },
  ],
  rows: [{ name: "crashy-7d9f", restarts: 12 }],
};

function host(
  connection: string,
  table: TableData,
  opts: FakeHostOptions = {},
) {
  const asked: [string, string, object][] = [];
  const h = fakeHost(
    [
      sensor(`${connection}.cpu`, 4.83, "%"),
      sensor(`${connection}.nodes`, 3),
      alerts(`${connection}.alerts`),
    ],
    {
      answer(target, op, args) {
        asked.push([target, op, args]);
        return op === "k8s.unhealthy_pods" ? table : SERIES;
      },
      ...opts,
    },
  );
  return { ...h, asked };
}

test("a guest sees the cluster's numbers, charts, alerts and unhealthy pods", async () => {
  const h = host("k8s", TABLE, { role: "guest" });
  render(<ClusterPage connection="k8s" />);
  expect(screen.getByText("CPU")).toBeTruthy();
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(screen.getByText("Nodes")).toBeTruthy();
  expect(screen.queryByText("Memory")).toBeNull(); // no entity, no tile
  const alerts = screen.getAllByRole("table")[0]!;
  expect(
    within(alerts).getByRole("columnheader", { name: "Severity" }),
  ).toBeTruthy();
  expect(
    within(alerts).getByRole("cell", { name: "KubeProxyDown" }),
  ).toBeTruthy();
  expect(within(alerts).getByRole("cell", { name: "Critical" })).toBeTruthy(); // in words, not only colour
  expect(await screen.findByRole("cell", { name: "crashy-7d9f" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Restarts" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "12" })).toBeTruthy();
  expect((await screen.findAllByText("kube-system")).length).toBe(2); // CPU and memory charts
  expect(screen.getAllByText("1.5 cores")).toHaveLength(2); // each legend at the last point
  expect(h.asked).toEqual(
    expect.arrayContaining([
      ["k8s", "k8s.cpu_by_namespace", { range: "6h" }],
      ["k8s", "k8s.memory_by_namespace", { range: "6h" }],
      ["k8s", "k8s.unhealthy_pods", {}],
    ]),
  );
});

test("a second cluster's page draws its own entities and calls its own connection", async () => {
  const h = host("lab", { ...TABLE, rows: [] });
  render(<ClusterPage connection="lab" />);
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(await screen.findByText("All pods healthy")).toBeTruthy();
  expect(h.asked.length).toBe(3);
  expect(h.asked.every(([target]) => target === "lab")).toBe(true);
});

test("empty series and no alerts say so in their cards", async () => {
  fakeHost([entity("k8s.alerts", "k8s.alerts", { alerts: [] })], {
    answer: (_target, op) =>
      op === "k8s.unhealthy_pods" ? TABLE : { ...SERIES, series: [] },
  });
  render(<ClusterPage connection="k8s" />);
  expect(await screen.findAllByText("No data")).toHaveLength(2);
  expect(screen.getByText("No alerts")).toBeTruthy();
});

test("a failed query shows in its card and raises no notice", async () => {
  const h = fakeHost([], {
    answer() {
      throw new Error("connection 'k8s' is not running");
    },
  });
  render(<ClusterPage connection="k8s" />);
  expect(
    await screen.findAllByText("connection 'k8s' is not running"),
  ).toHaveLength(3);
  expect(screen.getAllByText("Can't load right now")).toHaveLength(3);
  expect(h.notices).toEqual([]);
});

test("a sensor's card is its number, and no type has a detail", () => {
  fakeHost([sensor("k8s.cpu", 4.83, "%")]);
  render(<Card ui={K8sUi} id="k8s.cpu" />);
  expect(screen.getByText("4.8")).toBeTruthy();
  expect(screen.getByText("%")).toBeTruthy();
  expect(screen.queryByText("k8s.cpu")).toBeNull(); // the frame names it
  expect(Object.values(K8sUi.entities).every((e) => !("detail" in e))).toBe(
    true,
  );
});

test("a number without a live value says why", () => {
  const stale = sensor("k8s.pods", 41);
  const restored = {
    ...stale,
    state: { ...stale.state!, status: "restored" as const },
  };
  const offline = {
    ...stale,
    id: "k8s.nodes",
    state: { value: { value: null }, status: "offline" as const, at: 0 },
  };
  fakeHost([restored, offline]);
  render(
    <>
      <Card ui={K8sUi} id="k8s.pods" />
      <Card ui={K8sUi} id="k8s.nodes" />
    </>,
  );
  expect(screen.getByText("41")).toBeTruthy();
  expect(screen.getByText("Last known")).toBeTruthy();
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByText("Unavailable")).toBeTruthy();
});

test("the alerts card says how long each alert has fired, or that none fire", () => {
  const now = Date.now() / 1000;
  fakeHost([
    entity("k8s.alerts", "k8s.alerts", {
      alerts: [
        {
          id: "a",
          name: "NodeDown",
          severity: "warning",
          since: now - 3 * 3600,
          namespace: "kube-system",
          summary: "A node is gone.",
        },
        { id: "b", name: "Old", severity: "none", since: now - 3 * 86400 },
      ],
    }),
    entity("k8s.quiet", "k8s.alerts", { alerts: [] }),
  ]);
  render(
    <>
      <Card ui={K8sUi} id="k8s.alerts" />
      <Card ui={K8sUi} id="k8s.quiet" size="min" />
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
  fakeHost([
    entity("k8s.alerts", "k8s.alerts", {
      alerts: [
        {
          id: "a",
          name: "NodeDown",
          severity: "critical",
          since: 0,
          summary: "A node is gone.",
        },
      ],
    }),
  ]);
  render(<Card ui={K8sUi} id="k8s.alerts" size="min" />);
  expect(screen.getByText("NodeDown")).toBeTruthy();
  expect(screen.getByText("Critical")).toBeTruthy();
  expect(screen.queryByText("A node is gone.")).toBeNull();
});

test("the alerts card signals an alarm on a critical alert, a warning on a warning only", () => {
  const tone = K8sUi.entities["k8s.alerts"].tone;
  const firing = (...severities: string[]) =>
    entity("k8s.alerts", "k8s.alerts", {
      alerts: severities.map((severity, i) => ({
        ...ALERTS.alerts[0]!,
        id: `a${i}`,
        severity,
      })),
    });
  expect(tone(alerts("k8s.alerts"))).toEqual(signalTone("alarm"));
  expect(tone(firing("warning", "error"))).toEqual(signalTone("alarm"));
  expect(tone(firing("warning", "info"))).toEqual(signalTone("warning"));
  expect(tone(firing("info"))).toBeNull();
  expect(tone(firing())).toBeNull();
});
