import type { JsonValue } from "../../../packages/ui/src/wire.gen";
import { NOW } from "./admin";
import { fixture, type Fixture } from "./fixture";

const LAMP_IEEE = "0x00158d0001000001";
const BULB_IEEE = "0x00158d0001000002";
const PLUG_IEEE = "0x00158d0001000003";
const SWITCH_IEEE = "0x00158d0001000004";
const REMOTE_IEEE = "0x00158d000100000c";
const COORDINATOR_IEEE = "0x00124b0000000000";

// What a dimmable light serves, as `colour_bulb.json` records it but its colour.
const DIMMABLE = [
  "genBasic",
  "genIdentify",
  "genGroups",
  "genScenes",
  "genOnOff",
  "genLevelCtrl",
];

function endpoint(
  number: number,
  name: string | null,
  input = ["genBasic", "genOnOff"],
): JsonValue {
  return {
    endpoint: number,
    name,
    input_clusters: input,
    output_clusters: [],
    bindings: [],
  };
}

function device(
  ieee: string,
  name: string,
  model: string,
  vendor: string,
  endpoints: JsonValue[],
  battery = false,
): Fixture {
  return fixture(`zigbee.${ieee}`, name, ["zigbee.device"], {
    writable: [],
    link_quality: 150,
    last_seen: NOW - 30,
    ...(battery ? { battery: 90 } : {}),
    info: {
      ieee_address: ieee,
      device_type: battery ? "EndDevice" : "Router",
      interview_state: "SUCCESSFUL",
      supported: true,
      model,
      vendor,
      power_source: battery ? "Battery" : "Mains (single phase)",
      supports_ota: false,
    },
    config: [],
    values: [],
    options: [],
    restart_required: false,
    endpoints,
  });
}

function light(
  ieee: string,
  name: string,
  value: Record<string, JsonValue>,
): Fixture {
  return fixture(`zigbee.${ieee}-light`, name, ["zigbee.light"], {
    effects: [],
    power_on_behaviors: [],
    endpoint: null,
    ...value,
  });
}

function relay(
  id: string,
  name: string,
  on: boolean,
  endpoint: string | null,
): Fixture {
  return fixture(id, name, ["zigbee.switch"], {
    on,
    measured: [],
    endpoint,
  });
}

const LAMP = light(LAMP_IEEE, "Living room lamp", {
  on: true,
  brightness: 80,
  color_temp: 2700,
  color_temp_range: { min: 2000, max: 6536 },
  features: { brightness: true, color: true },
});
const BULB = light(BULB_IEEE, "Hall bulb", {
  on: true,
  brightness: 62,
  features: { brightness: true, color: false },
});
const PLUG = relay(`zigbee.${PLUG_IEEE}-switch`, "Washing machine", true, null);
const LEFT = relay(
  `zigbee.${SWITCH_IEEE}-switch-left`,
  "Kitchen switch left",
  false,
  "left",
);
const RIGHT = relay(
  `zigbee.${SWITCH_IEEE}-switch-right`,
  "Kitchen switch right",
  true,
  "right",
);
const MEMBERS = [LAMP, BULB, PLUG, LEFT, RIGHT];

const DOWNSTAIRS: Fixture = fixture(
  "zigbee.group-1",
  "Downstairs",
  ["zigbee.group"],
  {
    group_id: 1,
    kind: "light",
    on: true,
    brightness: 71,
    color: null,
    color_temp: 2700,
    color_temp_range: { min: 2000, max: 6536 },
    members: [LAMP.entity.id, BULB.entity.id],
  },
);

function bound(cluster: string, target: JsonValue): JsonValue {
  return { cluster, target };
}

const TO_BULB = {
  type: "endpoint",
  ieee_address: BULB_IEEE,
  endpoint: 1,
  coordinator: false,
};
const TO_DOWNSTAIRS = { type: "group", group_id: 1 };
const TO_COORDINATOR = {
  type: "endpoint",
  ieee_address: COORDINATOR_IEEE,
  endpoint: 1,
  coordinator: true,
};

/** The remote's endpoints as `remote.json` records them, its buttons bound to the bulb and the
 * group, and `bindings` in place of its buttons' when given. */
function remoteEndpoints(bindings?: JsonValue[]): JsonValue[] {
  return [
    {
      endpoint: 1,
      name: "ep1",
      input_clusters: ["genBasic"],
      output_clusters: [
        "genBasic",
        "genIdentify",
        "genGroups",
        "genScenes",
        "genOnOff",
        "genLevelCtrl",
      ],
      bindings: bindings ?? [
        bound("genOnOff", TO_BULB),
        bound("genLevelCtrl", TO_BULB),
        bound("genOnOff", TO_DOWNSTAIRS),
        bound("genLevelCtrl", TO_DOWNSTAIRS),
        bound("genScenes", TO_COORDINATOR),
      ],
    },
    {
      endpoint: 2,
      name: "ep2",
      input_clusters: ["genBasic", "genPowerCfg", "genIdentify"],
      output_clusters: ["genOta"],
      bindings: [bound("genPowerCfg", TO_COORDINATOR)],
    },
  ];
}

const REMOTE_DEVICE = device(
  REMOTE_IEEE,
  "Bedside remote",
  "324131092621",
  "Philips",
  remoteEndpoints(),
  true,
);
const REMOTE = fixture(
  `zigbee.${REMOTE_IEEE}-remote`,
  "Bedside remote",
  ["zigbee.remote"],
  { battery: 90, actions: ["on_press", "off_press"], last: null },
);

export const GROUP_NETWORK: Fixture[] = [
  device(LAMP_IEEE, "Living room lamp", "9290022166", "Philips", [
    endpoint(11, null, [...DIMMABLE, "lightingColorCtrl"]),
  ]),
  device(BULB_IEEE, "Hall bulb", "LED1623G12", "IKEA", [
    endpoint(1, null, DIMMABLE),
  ]),
  device(PLUG_IEEE, "Washing machine", "SP-EUC01", "Aqara", [
    endpoint(1, null),
  ]),
  device(SWITCH_IEEE, "Kitchen switch", "WS-EUK04", "Aqara", [
    endpoint(1, "left"),
    endpoint(2, "right"),
  ]),
  ...MEMBERS,
  DOWNSTAIRS,
  REMOTE_DEVICE,
  REMOTE,
];

interface ZigbeeAnswer {
  result: JsonValue;
  added: Fixture[];
  states: { id: string; value: Record<string, JsonValue> }[];
}

/** The group operations as Zigbee2MQTT answers them: a new group takes the lowest free ID,
 * and a member's join or leave changes the group's state. */
export class SimulatedGroups {
  private readonly groups = new Map<string, Record<string, JsonValue>>([
    [DOWNSTAIRS.entity.id, DOWNSTAIRS.value],
  ]);

  answer(
    op: string,
    args: Record<string, JsonValue>,
  ): ZigbeeAnswer | undefined {
    switch (op) {
      case "zigbee.create_group":
        return this.create(String(args.name), args.group_id);
      case "zigbee.add_to_group":
      case "zigbee.remove_from_group":
        return this.change(
          String(args.group),
          String(args.member),
          op === "zigbee.add_to_group",
        );
      default:
        return undefined;
    }
  }

  private create(name: string, asked: JsonValue | undefined): ZigbeeAnswer {
    const taken = [...this.groups.values()].map((g) => g.group_id);
    let groupId = typeof asked === "number" ? asked : 1;
    while (typeof asked !== "number" && taken.includes(groupId)) groupId += 1;
    const id = `zigbee.group-${groupId}`;
    const value = { group_id: groupId, kind: null, members: [] };
    this.groups.set(id, value);
    return {
      result: { group: id, group_id: groupId },
      added: [fixture(id, name, ["zigbee.group"], value)],
      states: [],
    };
  }

  private change(group: string, member: string, joins: boolean): ZigbeeAnswer {
    const before = this.groups.get(group)!;
    const members = (before.members as string[]).filter((m) => m !== member);
    if (joins) members.push(member);
    const shown = MEMBERS.filter((m) => members.includes(m.entity.id));
    const lights = shown.every((m) => m.entity.types.includes("zigbee.light"));
    const value = {
      group_id: before.group_id!,
      kind: shown.length === 0 ? null : lights ? "light" : "switch",
      on: shown.some((m) => m.value.on === true),
      members,
    };
    this.groups.set(group, value);
    return { result: null, added: [], states: [{ id: group, value }] };
  }
}

/** `bind` and `unbind` as Zigbee2MQTT answers them: the source's endpoint gains or loses a
 * binding of each cluster to the target, and the device's state says so after the answer. */
export class SimulatedBindings {
  private bindings = (remoteEndpoints()[0] as { bindings: JsonValue[] })
    .bindings;

  answer(
    op: string,
    args: Record<string, JsonValue>,
  ): ZigbeeAnswer | undefined {
    const binds = op === "zigbee.bind";
    if (
      (!binds && op !== "zigbee.unbind") ||
      args.source !== REMOTE_DEVICE.entity.id
    )
      return undefined;
    const target =
      args.to === DOWNSTAIRS.entity.id
        ? TO_DOWNSTAIRS
        : {
            type: "endpoint",
            ieee_address: String(args.to).slice("zigbee.".length),
            endpoint: args.to_endpoint,
            coordinator: false,
          };
    const clusters = args.clusters as string[];
    const toTarget = (binding: JsonValue, cluster: string) => {
      const bound = binding as { cluster: string; target: JsonValue };
      return (
        bound.cluster === cluster &&
        JSON.stringify(bound.target) === JSON.stringify(target)
      );
    };
    if (binds)
      for (const cluster of clusters) {
        if (!this.bindings.some((binding) => toTarget(binding, cluster)))
          this.bindings = [...this.bindings, bound(cluster, target)];
      }
    else
      this.bindings = this.bindings.filter(
        (binding) => !clusters.some((cluster) => toTarget(binding, cluster)),
      );
    return {
      result: { clusters, failed: [] },
      added: [],
      states: [
        {
          id: REMOTE_DEVICE.entity.id,
          value: {
            ...REMOTE_DEVICE.value,
            endpoints: remoteEndpoints(this.bindings),
          },
        },
      ],
    };
  }
}
