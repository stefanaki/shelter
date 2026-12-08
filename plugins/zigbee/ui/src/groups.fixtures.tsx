import { act, render } from "@testing-library/react";
import {
  DetailRouteContext,
  OpenPageContext,
  type DetailPlace,
  type Entity,
} from "@shelter/sdk";
import { entity, fakeHost, MemoryRoute } from "@shelter/sdk/testing";
import { GroupsAndBindingsPage } from "./GroupsAndBindingsPage";
import type {
  DeviceEndpoint,
  DeviceInfo,
  DeviceState,
  GroupState,
  LightState,
  Status,
  SwitchState,
} from "./types.gen";

export const BULB_IEEE = "0x0017880108a1b2c3";
export const COORDINATOR_IEEE = "0x00124b0000000000";
const STAIRS_IEEE = "0x54ef44100059c8a2";
const PLUG_IEEE = "0xa4c1380b6c5e9d01";

function endpoint(number: number, name: string | null): DeviceEndpoint {
  return {
    endpoint: number,
    name,
    input_clusters: ["genOnOff"],
    output_clusters: [],
    bindings: [],
  };
}

export function device(
  ieee: string,
  name: string,
  info: Partial<DeviceInfo>,
  endpoints: DeviceEndpoint[],
  status: "live" | "offline" = "live",
): Entity {
  const value: DeviceState = {
    writable: [],
    config: [],
    values: [],
    options: [],
    restart_required: false,
    endpoints,
    info: {
      ieee_address: ieee,
      device_type: "Router",
      interview_state: "SUCCESSFUL",
      supported: true,
      power_source: "Mains (single phase)",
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

function light(id: string, name: string, value: Partial<LightState>): Entity {
  const state: LightState = {
    features: { brightness: true, color: false },
    effects: [],
    power_on_behaviors: [],
    endpoint: null,
    ...value,
  };
  return entity(id, "zigbee.light", { ...state }, { name });
}

function relay(
  id: string,
  name: string,
  value: Partial<SwitchState>,
  status: "live" | "offline" = "live",
): Entity {
  const state: SwitchState = { measured: [], endpoint: null, ...value };
  const found = entity(id, "zigbee.switch", { ...state }, { name });
  return { ...found, state: { ...found.state!, status } };
}

function group(id: string, name: string, value: GroupState): Entity {
  return entity(id, "zigbee.group", { ...value }, { name });
}

export const BULB_DEVICE = device(
  BULB_IEEE,
  "Ceiling",
  { model: "9290022166", vendor: "Philips" },
  [
    {
      ...endpoint(11, null),
      input_clusters: [
        "genBasic",
        "genIdentify",
        "genGroups",
        "genScenes",
        "genOnOff",
        "genLevelCtrl",
        "lightingColorCtrl",
      ],
    },
  ],
);
export const STAIRS_DEVICE = device(
  STAIRS_IEEE,
  "Stairs",
  { model: "TS0012", vendor: "Tuya" },
  [endpoint(1, "left"), endpoint(2, "right")],
);
// A plug the hub no longer hears.
export const PLUG_DEVICE = device(
  PLUG_IEEE,
  "Kitchen plug",
  { model: "TS011F_plug_1", vendor: "Tuya" },
  [endpoint(1, null)],
  "offline",
);

export const CEILING = light(`zigbee.${BULB_IEEE}-light`, "Ceiling", {
  on: true,
  brightness: 64,
  color_temp: 2900,
});
export const STAIRS_LEFT = relay(
  `zigbee.${STAIRS_IEEE}-switch-left`,
  "Stairs left",
  { on: false, endpoint: "left" },
);
export const STAIRS_RIGHT = relay(
  `zigbee.${STAIRS_IEEE}-switch-right`,
  "Stairs right",
  { on: true, endpoint: "right" },
);
export const PLUG = relay(
  `zigbee.${PLUG_IEEE}-switch`,
  "Kitchen plug",
  { on: true },
  "offline",
);

export const DOWNSTAIRS_STATE: GroupState = {
  group_id: 1,
  kind: "light",
  on: true,
  brightness: 64,
  color_temp: 2900,
  members: [CEILING.id],
};
export const DOWNSTAIRS = group(
  "zigbee.group-1",
  "Downstairs",
  DOWNSTAIRS_STATE,
);
export const LANDING_STATE: GroupState = {
  group_id: 2,
  kind: "switch",
  on: false,
  members: [STAIRS_LEFT.id],
};
export const LANDING = group("zigbee.group-2", "Landing", LANDING_STATE);
export const GARDEN = group("zigbee.group-5", "Garden", {
  group_id: 5,
  kind: null,
  members: [],
});

export const GROUPS = [DOWNSTAIRS, LANDING, GARDEN];
export const NETWORK = [
  BULB_DEVICE,
  STAIRS_DEVICE,
  PLUG_DEVICE,
  CEILING,
  STAIRS_LEFT,
  STAIRS_RIGHT,
  PLUG,
];

export const ONLINE: Status = {
  online: true,
  problem: null,
  restart_required: false,
  restarting: false,
  coordinator: COORDINATOR_IEEE,
};

export interface Held {
  op: string;
  args: object;
  confirmed: boolean;
  end(result?: unknown): Promise<void>;
  fail(message: string): Promise<void>;
}

export let held: Held[];
export let opened: DetailPlace[];
export let pagesOpened: string[];
export let host: ReturnType<typeof fakeHost>;
let status: Status | Promise<Status> | Error;

export const settle = () => act(async () => undefined);

export const callsOf = (op: string) =>
  held.filter((call) => call.op === op).map((call) => call.args);

export function show({
  entities = [...GROUPS, ...NETWORK],
  status: first = ONLINE,
  start = [],
}: {
  entities?: Entity[];
  status?: Status | Promise<Status> | Error;
  start?: string[];
} = {}) {
  held = [];
  opened = [];
  pagesOpened = [];
  status = first;
  host = fakeHost(entities, {
    answer: (_target, op, args, confirmed) => {
      if (op === "zigbee.status") {
        if (status instanceof Error) throw status;
        return status;
      }
      return new Promise((resolve, reject) => {
        held.push({
          op,
          args,
          confirmed,
          end: (result = null) => act(async () => resolve(result)),
          fail: (message) => act(async () => reject(new Error(message))),
        });
      });
    },
  });
  return render(
    <OpenPageContext
      value={(page, path = []) =>
        void pagesOpened.push([page, ...path].join("/"))
      }
    >
      <DetailRouteContext
        value={{
          open: (place) => void opened.push(place),
          returnedFrom: null,
          arrive: () => false,
        }}
      >
        <MemoryRoute start={start}>
          <GroupsAndBindingsPage connection="zigbee" />
        </MemoryRoute>
      </DetailRouteContext>
    </OpenPageContext>,
  );
}

export async function statusBecomes(next: Status) {
  status = next;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

export function hubAdds(added: Entity) {
  act(() => {
    const now = host.store.getState();
    host.store.setState({
      entities: { ...now.entities, [added.id]: added },
      order: [...now.order, added.id],
    });
  });
}

export function hubRemoves(id: string) {
  act(() => {
    const now = host.store.getState();
    const entities = { ...now.entities };
    delete entities[id];
    host.store.setState({
      entities,
      order: now.order.filter((each) => each !== id),
    });
  });
}

export { group };
