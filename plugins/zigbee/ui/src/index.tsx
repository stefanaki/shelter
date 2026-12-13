import { Page, type PluginUi } from "@shelter/sdk";
import {
  ClimateCard,
  ClimateDetail,
  climateIcon,
  climateTone,
} from "./climate";
import { CoverCard, CoverDetail } from "./cover";
import { DeviceCard, DeviceDetail, deviceIcon } from "./device";
import { DEVICES_PAGE, DevicesPage } from "./DevicesPage";
import { FanCard, FanDetail } from "./fan";
import { GroupCard, GroupDetail, groupTone } from "./group";
import { GROUPS_PAGE } from "./groups";
import { GroupsAndBindingsPage } from "./GroupsAndBindingsPage";
import { LightCard, LightDetail, zigbeeLightTone } from "./light";
import { KIND_ICON } from "./kinds";
import { LockCard, LockDetail, lockIcon, lockTone } from "./lock";
import { NetworkMapPage } from "./NetworkMapPage";
import { PAIRING_PAGE } from "./pairing";
import { PairingPage } from "./PairingPage";
import { RemoteCard, RemoteDetail } from "./remote";
import { SirenCard, SirenDetail, sirenTone } from "./siren";
import { SensorCard, SensorDetail, sensorIcon, sensorTone } from "./sensor";
import { SwitchCard, SwitchDetail, switchTone } from "./switch";
import { ValveCard, ValveDetail, valveIcon, valveTone } from "./valve";

export default {
  entities: {
    "zigbee.light": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => KIND_ICON["zigbee.light"],
      tone: zigbeeLightTone,
      card: LightCard,
      detail: LightDetail,
    },
    "zigbee.switch": {
      // Two rows hold everything: a taller card would only add space.
      sizes: { min: [2, 2], default: [4, 2], max: [4, 2] },
      icon: () => KIND_ICON["zigbee.switch"],
      tone: switchTone,
      card: SwitchCard,
      detail: SwitchDetail,
    },
    "zigbee.group": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => KIND_ICON["zigbee.group"],
      tone: groupTone,
      card: GroupCard,
      detail: GroupDetail,
    },
    "zigbee.cover": {
      // Three rows hold the tilt too: a taller card would only add space.
      sizes: { min: [2, 2], default: [4, 2], max: [4, 3] },
      icon: () => KIND_ICON["zigbee.cover"],
      card: CoverCard,
      detail: CoverDetail,
    },
    "zigbee.lock": {
      // Three rows hold the door, two actions and the facts: a taller card would only add space.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 3] },
      icon: lockIcon,
      tone: lockTone,
      card: LockCard,
      detail: LockDetail,
    },
    "zigbee.sensor": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: sensorIcon,
      tone: sensorTone,
      card: SensorCard,
      detail: SensorDetail,
    },
    "zigbee.siren": {
      // Two rows hold the state, how long it sounds yet and its button: a taller card would
      // only add space.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 2] },
      icon: () => KIND_ICON["zigbee.siren"],
      tone: sirenTone,
      card: SirenCard,
      detail: SirenDetail,
    },
    "zigbee.climate": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: climateIcon,
      tone: climateTone,
      card: ClimateCard,
      detail: ClimateDetail,
    },
    "zigbee.fan": {
      // Three rows hold the modes or the speed and the facts: a taller card would only add
      // space.
      sizes: { min: [2, 2], default: [4, 2], max: [4, 3] },
      icon: () => KIND_ICON["zigbee.fan"],
      card: FanCard,
      detail: FanDetail,
    },
    "zigbee.valve": {
      // Three rows hold the position, the water and the facts: a taller card would only add
      // space.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 3] },
      icon: valveIcon,
      tone: valveTone,
      card: ValveCard,
      detail: ValveDetail,
    },
    "zigbee.device": {
      // Three rows hold the firmware, its update and the facts: a taller card would only add
      // space.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 3] },
      icon: deviceIcon,
      card: DeviceCard,
      detail: DeviceDetail,
    },
    "zigbee.remote": {
      // Two rows hold the press and when it came; a wider card holds a long action's name.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 2] },
      icon: () => KIND_ICON["zigbee.remote"],
      card: RemoteCard,
      detail: RemoteDetail,
    },
  },
  pages: [
    {
      id: DEVICES_PAGE,
      view: ({ connection }) => (
        <Page width="content">
          <DevicesPage connection={connection} />
        </Page>
      ),
    },
    {
      id: PAIRING_PAGE,
      view: ({ connection }) => (
        <Page width="content">
          <PairingPage connection={connection} />
        </Page>
      ),
    },
    {
      id: GROUPS_PAGE,
      view: ({ connection }) => (
        <Page width="content">
          <GroupsAndBindingsPage connection={connection} />
        </Page>
      ),
    },
    {
      id: "network",
      view: ({ connection }) => (
        <Page width="full">
          <NetworkMapPage connection={connection} />
        </Page>
      ),
    },
  ],
} satisfies PluginUi;
