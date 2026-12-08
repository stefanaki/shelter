import type { DeviceState } from "./types.gen";

export const IEEE = "0x00158d0001a2b3c4";
export const DEVICE = `zigbee.${IEEE}`;
export const NOW_S = Date.now() / 1000;

// A temperature sensor Zigbee2MQTT knows, with every fact: an update waits for it.
export const FULL: DeviceState = {
  battery: 86,
  link_quality: 142,
  last_seen: NOW_S - 240,
  writable: ["identify"],
  info: {
    ieee_address: IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    model: "WSDCGQ11LM",
    vendor: "Aqara",
    description: "Temperature, humidity and pressure sensor",
    model_id: "lumi.weather",
    manufacturer: "LUMI",
    firmware: "3000-0001",
    date_code: "20191205",
    power_source: "Battery",
    supports_ota: true,
    update: {
      state: "available",
      installed_version: 0x00000017,
      latest_version: 0x00000019,
    },
  },
  config: [],
  values: [],
  options: [],
  restart_required: false,
  endpoints: [],
};

// A device Zigbee2MQTT does not know, with the fewest facts: no battery, link or last seen.
export const BARE: DeviceState = {
  writable: [],
  info: {
    ieee_address: IEEE,
    device_type: "Router",
    interview_state: "FAILED",
    supported: false,
  },
  config: [],
  values: [],
  options: [],
  restart_required: false,
  endpoints: [],
};
