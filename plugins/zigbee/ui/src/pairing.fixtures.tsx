import { act, render } from "@testing-library/react";
import {
  DetailRouteContext,
  usePageRoute,
  type DetailPlace,
} from "@shelter/sdk";
import { entity, fakeHost, MemoryRoute } from "@shelter/sdk/testing";
import { vi } from "vitest";
import { PairingPage } from "./PairingPage";
import type { Join, Pairing, Status } from "./types.gen";

export const NOW_S = 1_800_000_000;
export const DOOR = "0x00158d000100000a";
export const LAMP = "0x0017880108a1b2c3";
export const PLUG = "0xa4c1380b6c5e9d01";

export function device(
  ieee: string,
  name: string,
  deviceType: string,
  status: "live" | "offline" = "live",
) {
  const found = entity(
    `zigbee.${ieee}`,
    "zigbee.device",
    {
      writable: [],
      info: {
        ieee_address: ieee,
        device_type: deviceType,
        interview_state: "SUCCESSFUL",
        supported: true,
        model: "MCCGQ11LM",
        vendor: "Aqara",
      },
      config: [],
      values: [],
      options: [],
      restart_required: false,
      endpoints: [],
    },
    { name },
  );
  return { ...found, state: { ...found.state!, status } };
}

export const ROUTERS = [
  device(LAMP, "Ceiling lamp", "Router"),
  device(PLUG, "Washer plug", "Router", "offline"),
];

export const CLOSED: Pairing = {
  open: false,
  ends_at: null,
  router: null,
  joins: [],
};
export const OPEN: Pairing = {
  open: true,
  ends_at: NOW_S + 200,
  router: null,
  joins: [],
};
export const ONLINE: Status = {
  online: true,
  problem: null,
  restart_required: false,
  restarting: false,
  coordinator: null,
};

export function join(extra: Partial<Join> = {}): Join {
  return {
    ieee_address: DOOR,
    name: DOOR,
    entity: null,
    joined_at: NOW_S - 40,
    interview: "waiting",
    ...extra,
  };
}

export interface Hub {
  pairing: Pairing | Error;
  status: Status | Promise<Status>;
  log: { op: string; target: string; args: object; confirmed: boolean }[];
  then(op: string, args: object): unknown;
}

export let hub: Hub;
export let navigate: (path: string[]) => void;
export let host: ReturnType<typeof fakeHost>;
export let opened: DetailPlace[];

export function show(
  pairing: Pairing | Error,
  {
    devices = ROUTERS,
    status = ONLINE,
    role = "owner",
    path = [],
  }: {
    devices?: ReturnType<typeof entity>[];
    status?: Status;
    role?: "owner" | "guest";
    path?: string[];
  } = {},
) {
  hub = { pairing, status, log: [], then: () => null };
  opened = [];
  host = fakeHost(devices, {
    role,
    answer: (target, op, args, confirmed) => {
      hub.log.push({ op, target, args, confirmed });
      if (op === "zigbee.pairing") {
        if (hub.pairing instanceof Error) throw hub.pairing;
        return hub.pairing;
      }
      if (op === "zigbee.status") return hub.status;
      return hub.then(op, args) ?? null;
    },
  });
  return render(
    <MemoryRoute start={path}>
      <DetailRouteContext
        value={{
          open: (place) => void opened.push(place),
          returnedFrom: null,
          arrive: () => false,
        }}
      >
        <RouteHandle />
        <PairingPage connection="zigbee" />
      </DetailRouteContext>
    </MemoryRoute>,
  );
}

function RouteHandle() {
  navigate = usePageRoute().navigate;
  return null;
}

export const route = () => document.querySelector<HTMLElement>("[data-path]")!;

export const reads = () =>
  hub.log.filter((c) => c.op === "zigbee.pairing").length;
export const calls = () =>
  hub.log
    .filter((c) => c.op !== "zigbee.pairing" && c.op !== "zigbee.status")
    .map((c) => [c.target, c.op, c.args]);
export const settle = () => act(async () => undefined);

export function atNow() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_S * 1000);
}
