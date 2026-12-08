import type { Entity } from "@shelter/sdk";
import { BULB_IEEE, COORDINATOR_IEEE, device } from "./groups.fixtures";
import type { BindingTarget, DeviceEndpoint } from "./types.gen";

export const REMOTE_IEEE = "0x0c4314fffe9c7a11";
export const GONE_IEEE = "0x00158d000badf00d";

const BULB: BindingTarget = {
  type: "endpoint",
  ieee_address: BULB_IEEE,
  endpoint: 11,
  coordinator: false,
};
const DOWNSTAIRS: BindingTarget = { type: "group", group_id: 1 };
const COORDINATOR: BindingTarget = {
  type: "endpoint",
  ieee_address: COORDINATOR_IEEE,
  endpoint: 1,
  coordinator: true,
};
const GONE: BindingTarget = {
  type: "endpoint",
  ieee_address: GONE_IEEE,
  endpoint: 1,
  coordinator: false,
};

export const BUTTONS: DeviceEndpoint = {
  endpoint: 1,
  name: "ep1",
  input_clusters: ["genBasic"],
  output_clusters: ["genIdentify", "genOnOff", "genLevelCtrl", "genScenes"],
  bindings: [
    { cluster: "genOnOff", target: BULB },
    { cluster: "genLevelCtrl", target: BULB },
    { cluster: "genOnOff", target: DOWNSTAIRS },
    { cluster: "genScenes", target: COORDINATOR },
    { cluster: "genOnOff", target: GONE },
  ],
};
export const POWER: DeviceEndpoint = {
  endpoint: 2,
  name: "ep2",
  input_clusters: ["genBasic", "genPowerCfg"],
  output_clusters: ["genOta"],
  bindings: [{ cluster: "genPowerCfg", target: COORDINATOR }],
};

export const REMOTE_ID = "zigbee.bedside-remote";

export function remote(
  endpoints: DeviceEndpoint[] = [BUTTONS, POWER],
  status: "live" | "offline" = "live",
): Entity {
  return {
    ...device(
      REMOTE_IEEE,
      "Bedside remote",
      {
        model: "E2001/E2002",
        vendor: "IKEA",
        device_type: "EndDevice",
        power_source: "Battery",
      },
      endpoints,
      status,
    ),
    id: REMOTE_ID,
  };
}

export function remoteWith(
  bindings: DeviceEndpoint["bindings"],
): Record<string, unknown> {
  return {
    ...remote().state!.value,
    endpoints: [{ ...BUTTONS, bindings }, POWER],
  };
}
