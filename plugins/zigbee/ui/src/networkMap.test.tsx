import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  type DetailPlace,
  DetailRouteContext,
  type GraphRadius,
  MD_UP,
} from "@shelter/sdk";
import {
  MemoryRoute,
  entity,
  fakeHost,
  fakeScreen,
} from "@shelter/sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { meshGraph, readMesh } from "./mesh";
import { NetworkMapPage } from "./NetworkMapPage";
import type { MapLink, MapNode, NetworkMap } from "./types.gen";
import { MeshNode } from "./MeshNode";

const COORDINATOR = "0x00124b0000000000";
const LAMP = "0x0017880108a1b2c3";
const PLUG = "0xa4c1380b6c5e9d01";
const DOOR = "0x00158d0004b1e7f0";
const LOST = "0x00158d00010000ff";
const NOW_S = 1_800_000_000;

function node(
  ieee: string,
  name: string,
  type: string,
  extra: Partial<MapNode> = {},
): MapNode {
  return {
    ieee_address: ieee,
    entity: type === "Coordinator" ? null : `zigbee.${ieee}`,
    name,
    type,
    network_address: 1,
    failed: [],
    ...extra,
  };
}

function link(source: string, target: string, quality: number): MapLink {
  return {
    source,
    target,
    link_quality: quality,
    depth: 1,
    relationship: "sibling",
  };
}

// The coordinator; a lamp and a plug that route, which hear each other; a door sensor
// behind the lamp; and a device no link reaches.
const MAP: NetworkMap = {
  scanned_at: NOW_S - 180,
  nodes: [
    node(DOOR, "Front door", "EndDevice"),
    node(PLUG, "Plug", "Router", { failed: ["lqi"] }),
    node(COORDINATOR, "Coordinator", "Coordinator"),
    node(LAMP, "Lamp", "Router", { model: "9290022166", vendor: "Philips" }),
    node(LOST, "Lost", "EndDevice", { entity: null }),
  ],
  links: [
    link(LAMP, COORDINATOR, 168),
    link(COORDINATOR, LAMP, 172),
    link(PLUG, COORDINATOR, 34),
    link(PLUG, LAMP, 88),
    link(DOOR, LAMP, 132),
    // A neighbour the scan names but does not list as a node.
    link("0x0000000000000bad", LAMP, 200),
  ],
};

const nameOf = (n: MapNode) => n.name;

describe("readMesh", () => {
  it("orders the nodes by role, and pairs two neighbours at the weaker side's quality", () => {
    const mesh = readMesh(MAP, nameOf);

    expect(mesh.points.map((p) => [p.node.name, p.role, p.hops])).toEqual([
      ["Coordinator", "coordinator", 0],
      ["Lamp", "router", 1],
      ["Plug", "router", 1],
      ["Front door", "end", 2],
      ["Lost", "end", null],
    ]);
    expect(mesh.pairs.map((p) => [p.a, p.b, p.qualities, p.quality])).toEqual([
      [COORDINATOR, LAMP, [168, 172], 168],
      [COORDINATOR, PLUG, [34], 34],
      [LAMP, PLUG, [88], 88],
      [DOOR, LAMP, [132], 132],
    ]);
    expect(mesh.counts).toEqual({ coordinator: 1, router: 2, end: 2 });
  });

  it("gives each node its neighbours, strongest first, and its best link towards the coordinator", () => {
    const points = new Map(
      readMesh(MAP, nameOf).points.map((p) => [p.node.ieee_address, p]),
    );

    expect(points.get(LAMP)?.neighbours).toEqual([
      { ieee: COORDINATOR, quality: 168 },
      { ieee: DOOR, quality: 132 },
      { ieee: PLUG, quality: 88 },
    ]);
    expect(points.get(LAMP)?.uplink).toBe(168);
    expect(points.get(PLUG)?.uplink).toBe(34);
    expect(points.get(DOOR)?.uplink).toBe(132);
    expect(points.get(COORDINATOR)?.uplink).toBeNull();
    expect(points.get(LOST)?.uplink).toBeNull();
  });

  it("makes a lane of each link from fewer hops to more, and a loose link of the rest, toned by quality", () => {
    const graph = meshGraph(readMesh(MAP, nameOf), (p) => p.node.name);

    expect(
      graph.links.map((l) => [l.source, l.target, l.loose, l.tone, l.dashed]),
    ).toEqual([
      [COORDINATOR, LAMP, false, "success", false],
      [COORDINATOR, PLUG, false, "destructive", true],
      [LAMP, PLUG, true, "warning", false],
      [LAMP, DOOR, false, "success", false],
    ]);
    expect(graph.nodes.map((n) => [n.label, n.width, n.height])).toEqual([
      ["Coordinator", 224, 64],
      ["Lamp", 208, 56],
      ["Plug", 208, 56],
      ["Front door", 192, 48],
      ["Lost", 192, 48],
    ]);
  });
});

let host: ReturnType<typeof fakeHost>;
let opened: DetailPlace[];

const ASLEEP = "0x00158d0001000042";
const DEVICES = [
  entity(`zigbee.${LAMP}`, "zigbee.device", {}, { name: "Ceiling lamp" }),
  entity(`zigbee.${PLUG}`, "zigbee.device", {}, { name: "Plug" }),
  entity(`zigbee.${DOOR}`, "zigbee.device", {}, { name: "Front door" }),
  // Devices the scan did not reach.
  entity(
    `zigbee.${ASLEEP}`,
    "zigbee.device",
    { last_seen: NOW_S - 3600 },
    { name: "Bathroom sensor" },
  ),
  entity(`zigbee.0x00158d0001000043`, "zigbee.device", {}, { name: "Attic" }),
];

function show(path: string[] = []) {
  host = fakeHost(DEVICES);
  opened = [];
  return render(
    <DetailRouteContext
      value={{
        open: (place) => void opened.push(place),
        returnedFrom: null,
        arrive: () => false,
      }}
    >
      <MemoryRoute start={path}>
        <NetworkMapPage connection="zigbee" />
      </MemoryRoute>
    </DetailRouteContext>,
  );
}

async function answer(op: string, result: unknown) {
  const call = host.calls.filter((c) => c.op === op).at(-1);
  if (!call) throw new Error(`no call of ${op}`);
  await act(async () => call.resolve(result));
}

async function fail(op: string, reason: string) {
  const call = host.calls.filter((c) => c.op === op).at(-1);
  if (!call) throw new Error(`no call of ${op}`);
  await act(async () => call.reject(reason));
}

const mesh = () => screen.getByRole("group", { name: "Zigbee mesh" });
const meshNode = (name: string) => within(mesh()).getByRole("group", { name });

function wideScreen() {
  fakeScreen((query) => query === MD_UP);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("NetworkMapPage", () => {
  it("shows the restart card while a change waits for Zigbee2MQTT to restart", async () => {
    show();
    expect(screen.queryByRole("region", { name: /restart/ })).toBeNull();

    await answer("zigbee.status", {
      online: true,
      problem: null,
      restart_required: true,
      restarting: false,
    });

    expect(
      screen.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
    ).toBeTruthy();
  });

  it("draws the connection's last map, with each device by its name in Shelter", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW_S * 1000);
    show();

    expect(host.calls.map((c) => [c.target, c.op])).toEqual([
      ["zigbee", "zigbee.last_network_map"],
      ["zigbee", "zigbee.status"],
    ]);
    await answer("zigbee.last_network_map", MAP);

    expect(screen.getByText("Routers: 2 · End devices: 2")).toBeTruthy();
    expect(screen.getByText("Scanned 3 minutes ago")).toBeTruthy();
    expect(meshNode("Coordinator").textContent).toContain("Neighbours: 2");
    expect(meshNode("Ceiling lamp, Router").textContent).toContain(
      "Router · LQI 168",
    );
    // A node the hub knows no device of is named as such, not by its address.
    expect(meshNode("Unknown device, End device").textContent).toContain(
      "End device · no route",
    );
    expect(mesh().textContent).not.toContain(LOST);
    expect(screen.getByRole("group", { name: "Legend" }).textContent).toContain(
      "Weak, LQI under 40",
    );
  });

  it("lists beside the map the devices the scan did not reach, which open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW_S * 1000);
    show();
    await answer("zigbee.last_network_map", MAP);

    const missing = screen.getByRole("list", { name: "Not on the map: 2" });
    expect(
      within(missing)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      "AtticNot heard since the hub started",
      "Bathroom sensorLast seen 1 hour ago",
    ]);
    fireEvent.click(
      within(missing).getByRole("button", { name: /^Bathroom sensor/ }),
    );
    expect(opened).toEqual([{ entity: `zigbee.${ASLEEP}`, at: null }]);
  });

  it("puts the legend in the view's frame, under the graph", async () => {
    show();
    await answer("zigbee.last_network_map", MAP);

    const frame = mesh().parentElement!;
    expect(
      within(frame).getByRole("group", { name: "Legend" }).textContent,
    ).toContain("Did not answer the scan");
  });

  it("shapes each node by its role, its focus ring and its body alike", async () => {
    show();
    await answer("zigbee.last_network_map", MAP);

    for (const [name, corners] of [
      ["Coordinator", "rounded-xl"],
      ["Ceiling lamp, Router", "rounded-lg"],
      ["Front door, End device", "rounded-full"],
    ] as const) {
      const ring = meshNode(name);
      const body = ring.querySelector(":scope > div:not(.react-flow__handle)");
      expect(ring.classList).toContain(corners);
      expect(body?.classList).toContain(corners);
    }
  });

  it("shows a node's facts while it is hovered, from md", async () => {
    wideScreen();
    show();
    await answer("zigbee.last_network_map", MAP);

    fireEvent.mouseEnter(meshNode("Ceiling lamp, Router"));

    const facts = screen.getByRole("region", { name: "Ceiling lamp" });
    expect(facts.textContent).toContain("Router · 9290022166 · Philips");
    const neighbours = within(facts).getByRole("list", { name: "Neighbours" });
    expect(
      within(neighbours)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Coordinator168 Good", "Front door132 Good", "Plug88 Fair"]);
    expect(facts.textContent).toContain("Click or press Enter for its details");
  });

  it("opens a device's detail from its node, by a click or Enter; the coordinator has none", async () => {
    show();
    await answer("zigbee.last_network_map", MAP);

    fireEvent.click(
      within(meshNode("Ceiling lamp, Router")).getByText("Ceiling lamp"),
    );
    fireEvent.keyDown(meshNode("Plug, Router"), { key: "Enter" });
    fireEvent.click(within(meshNode("Coordinator")).getByText("Coordinator"));
    fireEvent.click(
      within(meshNode("Unknown device, End device")).getByText(
        "Unknown device",
      ),
    );

    expect(opened).toEqual([
      { entity: `zigbee.${LAMP}`, at: null },
      { entity: `zigbee.${PLUG}`, at: null },
    ]);
  });

  it("offers a scan while there is no map, and draws the scan's map", async () => {
    show();
    await answer("zigbee.last_network_map", null);

    expect(screen.getByText("No map yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Scan the network" }));

    expect(host.calls.at(-1)?.op).toBe("zigbee.network_map");
    expect(screen.getByRole("status").textContent).toBe("Scanning the network");
    expect(screen.getByText("0:00 of up to 2:00")).toBeTruthy();
    await answer("zigbee.network_map", MAP);

    expect(screen.queryByRole("status")).toBeNull();
    expect(meshNode("Ceiling lamp, Router")).toBeTruthy();
  });

  it("counts the time a scan runs", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW_S * 1000);
    show();
    await answer("zigbee.last_network_map", MAP);

    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
    expect(screen.getByRole("button", { name: "Scan again" })).toHaveProperty(
      "disabled",
      true,
    );
    // The clock ticks just after each second.
    act(() => vi.advanceTimersByTime(65_010));

    expect(screen.getByText("1:05 of up to 2:00")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Scanning the network" }),
    ).toBeTruthy();
  });

  it("stops waiting for a scan, and drops its answer when it comes", async () => {
    show();
    await answer("zigbee.last_network_map", null);
    fireEvent.click(screen.getByRole("button", { name: "Scan the network" }));

    fireEvent.click(screen.getByRole("button", { name: "Stop waiting" }));
    expect(screen.queryByText("Scanning the network")).toBeNull();
    await answer("zigbee.network_map", MAP);

    expect(screen.getByText("No map yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Zigbee mesh" })).toBeNull();
  });

  it("says why a scan failed, keeps the map it has, and scans again on Try again", async () => {
    show();
    await answer("zigbee.last_network_map", MAP);
    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));

    await fail("zigbee.network_map", "Failed to execute LQI");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("The scan failed");
    expect(alert.textContent).toContain("Failed to execute LQI");
    expect(meshNode("Ceiling lamp, Router")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(
      host.calls.filter((c) => c.op === "zigbee.network_map"),
    ).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says the last map did not load, apart from a scan, and still offers one", async () => {
    show();

    await fail("zigbee.last_network_map", "Zigbee is not running");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("The map did not load");
    expect(alert.textContent).toContain("Zigbee is not running");
    expect(within(alert).queryByRole("button")).toBeNull();
    expect(screen.queryByText("No map yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Scan the network" }));
    expect(host.calls.at(-1)?.op).toBe("zigbee.network_map");
  });

  it("lists the nodes by role, and a row opens its device", async () => {
    const { container } = show(["list"]);
    await answer("zigbee.last_network_map", MAP);

    const routers = screen.getByRole("list", { name: "Routers: 2" });
    const rows = within(routers).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Ceiling lampHops from the coordinator: 1Coordinator 168 · Front door 132 · Plug 88LQI 168 Link towards the coordinator: Good",
      "PlugHops from the coordinator: 1 · Did not answer the scanCeiling lamp 88 · Coordinator 34LQI 34 Link towards the coordinator: Weak",
    ]);
    expect(
      within(screen.getByRole("list", { name: "End devices: 2" })).getByText(
        "No route to the coordinator",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "Not on the map: 2" }),
    ).toBeTruthy();

    fireEvent.click(within(routers).getByRole("button", { name: /^Plug/ }));
    expect(opened).toEqual([{ entity: `zigbee.${PLUG}`, at: null }]);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Graph" }));
    expect(
      container.querySelector("[data-path]")?.getAttribute("data-path"),
    ).toBe("");
  });
});

const SHAPE_MAP: NetworkMap = {
  scanned_at: 0,
  nodes: [
    {
      ieee_address: "0x00158d0004b1e7f0",
      entity: null,
      name: "Front door",
      type: "EndDevice",
      network_address: 1,
      failed: [],
    },
  ],
  links: [],
};

it.each<[GraphRadius, string]>([
  ["lg", "rounded-lg"],
  ["full", "rounded-full"],
])("draws a node's body with its node's corners: %s", (radius, corners) => {
  fakeHost();
  const point = readMesh(SHAPE_MAP, (node) => node.name).points[0]!;

  const { container } = render(
    <MeshNode
      point={point}
      entity={undefined}
      name="Front door"
      state={{ selected: false, active: false }}
      radius={radius}
    />,
  );

  const body = container.firstElementChild!;
  expect(body.classList).toContain(corners);
  expect([...body.classList].filter((c) => c.startsWith("rounded-"))).toEqual([
    corners,
  ]);
});
