import { act, render, screen, within } from "@testing-library/react";
import {
  DetailRouteContext,
  OpenPageContext,
  type DetailPlace,
  type Entity,
  MD_UP,
} from "@shelter/sdk";
import {
  entity,
  fakeHost,
  fakeScreen,
  MemoryRoute,
} from "@shelter/sdk/testing";
import { DevicesPage, TABLE_FROM } from "./DevicesPage";
import type { DeviceInfo, DeviceState, Status } from "./types.gen";

export const NOW_S = 1_800_000_000;

function device(
  ieee: string,
  name: string,
  facts: Partial<DeviceState>,
  info: Partial<DeviceInfo>,
  status: "live" | "offline" = "live",
): Entity {
  const value: DeviceState = {
    writable: [],
    config: [],
    values: [],
    options: [],
    restart_required: false,
    endpoints: [],
    ...facts,
    info: {
      ieee_address: ieee,
      device_type: "EndDevice",
      interview_state: "SUCCESSFUL",
      supported: true,
      ...info,
    },
  };
  const found = entity(
    `zigbee.${ieee}`,
    "zigbee.device",
    { ...value },
    { name },
  );
  return { ...found, state: { ...found.state!, status } };
}

// A bulb on the mains, a newer image waiting for it.
export const LAMP = device(
  "0x0017880108a1b2c3",
  "Ceiling lamp",
  { link_quality: 168, last_seen: NOW_S - 60 },
  {
    device_type: "Router",
    model: "9290022166",
    vendor: "Philips",
    power_source: "Mains (single phase)",
    firmware: "1.122.2",
    supports_ota: true,
    update: { state: "available", installed_version: 1, latest_version: 2 },
  },
);
// A door sensor on a low battery and a weak link, its firmware up to date.
export const DOOR = device(
  "0x00158d000100000a",
  "Door sensor",
  { battery: 12, link_quality: 30, last_seen: NOW_S - 3600 },
  {
    model: "MCCGQ11LM",
    vendor: "Aqara",
    power_source: "Battery",
    supports_ota: true,
    update: { state: "idle", installed_version: 3 },
  },
);
// A plug that updates now, and the hub no longer hears.
export const PLUG = device(
  "0xa4c1380b6c5e9d01",
  "Kitchen plug",
  { link_quality: 90, last_seen: NOW_S - 10 },
  {
    device_type: "Router",
    model: "TS011F_plug_1",
    vendor: "Tuya",
    power_source: "Mains (single phase)",
    supports_ota: true,
    update: { state: "updating", progress: 42, remaining: 754 },
  },
  "offline",
);
// A remote whose interview failed, which takes no update over the air.
export const REMOTE = device(
  "0x000b57fffe3c4d5e",
  "Remote",
  { battery: 80, link_quality: 120, last_seen: NOW_S - 2 * 86_400 },
  {
    interview_state: "FAILED",
    model: "E1524/E1810",
    vendor: "IKEA",
    power_source: "Battery",
    supports_ota: false,
  },
);
// A device described while unavailable: its name alone.
export const HALL: Entity = {
  ...entity(
    "zigbee.0x00124b0029f1e2d3",
    "zigbee.device",
    {},
    {
      name: "Hall sensor",
    },
  ),
  state: { value: null, status: "offline", at: 0 },
};

export const DEVICES = [LAMP, DOOR, PLUG, REMOTE, HALL];

export const ONLINE: Status = {
  online: true,
  problem: null,
  restart_required: false,
  restarting: false,
  coordinator: null,
};

export let log: string[];
export let opened: DetailPlace[];
export let pagesOpened: { page: string; path: string[] }[];

export function show({
  devices = DEVICES,
  status = ONLINE,
  wide = true,
  path = [],
}: {
  devices?: Entity[];
  status?: Status | Promise<Status> | Error;
  wide?: boolean;
  path?: string[];
} = {}) {
  // A screen wide enough for the table is wide enough for a dialog, not a drawer.
  fakeScreen((query) => wide && (query === TABLE_FROM || query === MD_UP));
  opened = [];
  pagesOpened = [];
  log = [];
  fakeHost(devices, {
    answer: (_target, op) => {
      log.push(op);
      if (op !== "zigbee.status") return null;
      if (status instanceof Error) throw status;
      return status;
    },
  });
  return render(
    <OpenPageContext
      value={(page, to = []) => void pagesOpened.push({ page, path: to })}
    >
      <DetailRouteContext
        value={{
          open: (place) => void opened.push(place),
          returnedFrom: null,
          arrive: () => false,
        }}
      >
        <MemoryRoute start={path}>
          <DevicesPage connection="zigbee" />
        </MemoryRoute>
      </DetailRouteContext>
    </OpenPageContext>,
  );
}

export const settle = () => act(async () => undefined);

export const routePath = () =>
  document.querySelector<HTMLElement>("[data-path]")!.dataset.path;

export const table = () =>
  screen.getByRole("table", { name: "Zigbee devices" });

export const rows = () => within(table()).getAllByRole("row").slice(1);

export function shownNames({ hidden = false } = {}): string[] {
  const name = "Zigbee devices";
  const list =
    screen.queryByRole("table", { name, hidden }) ??
    screen.getByRole("list", { name, hidden });
  return within(list)
    .getAllByRole("button", { hidden })
    .filter((button) => button.closest("thead") === null)
    .map((button) => button.textContent);
}
