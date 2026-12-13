import { Choices, Label } from "@shelter/sdk";
import { useId } from "react";
import { deviceTypeWord } from "./DeviceIdentity";
import {
  ATTENTIONS,
  AVAILABILITIES,
  DEVICE_TYPES,
  pick,
  POWERS,
  type Attention,
  type Availability,
  type FleetView,
  type Power,
  type SortKey,
} from "./fleet";
import { useT, type MessageKey, type Translate } from "./i18n";

export const COLUMN_NAME: Record<SortKey, MessageKey> = {
  name: "device.title",
  type: "devices.colType",
  battery: "device.battery",
  link: "devices.colLink",
  seen: "device.lastSeen",
  firmware: "devices.colFirmware",
  availability: "devices.colAvailability",
};

const POWER_NAME: Record<Power, MessageKey> = {
  battery: "device.battery",
  mains: "devices.powerMains",
};

const AVAILABILITY_NAME: Record<Availability, MessageKey> = {
  available: "devices.available",
  unavailable: "device.unavailable",
};

const ATTENTION_NAME: Record<Attention, MessageKey> = {
  battery: "devices.attentionBattery",
  link: "devices.attentionLink",
  update: "devices.attentionUpdate",
  interview: "devices.attentionInterview",
};

type FilterId = "type" | "power" | "availability" | "attention";

interface Filter {
  id: FilterId;
  label: MessageKey;
  any: MessageKey;
  choices: { value: string; name: string }[];
  set(view: FleetView, value: string): FleetView;
}

export function filtersOf(t: Translate): Filter[] {
  return [
    {
      id: "type",
      label: "devices.colType",
      any: "devices.anyType",
      choices: DEVICE_TYPES.map((value) => ({
        value,
        name: deviceTypeWord(value, t),
      })),
      set: (view, value) => ({ ...view, type: pick(DEVICE_TYPES, value) }),
    },
    {
      id: "power",
      label: "device.power",
      any: "devices.anyPower",
      choices: POWERS.map((value) => ({ value, name: t(POWER_NAME[value]) })),
      set: (view, value) => ({ ...view, power: pick(POWERS, value) }),
    },
    {
      id: "availability",
      label: "devices.colAvailability",
      any: "devices.anyAvailability",
      choices: AVAILABILITIES.map((value) => ({
        value,
        name: t(AVAILABILITY_NAME[value]),
      })),
      set: (view, value) => ({
        ...view,
        availability: pick(AVAILABILITIES, value),
      }),
    },
    {
      id: "attention",
      label: "devices.attention",
      any: "devices.anyAttention",
      choices: ATTENTIONS.map((value) => ({
        value,
        name: t(ATTENTION_NAME[value]),
      })),
      set: (view, value) => ({ ...view, attention: pick(ATTENTIONS, value) }),
    },
  ];
}

// The chip for no filter.
const ANY = "any";

export function FilterChoices({
  filter,
  view,
  onView,
}: {
  filter: Filter;
  view: FleetView;
  onView(view: FleetView): void;
}) {
  const t = useT();
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label id={id}>{t(filter.label)}</Label>
      <Choices
        label={t(filter.label)}
        labelledBy={id}
        choices={[
          { id: ANY, label: t(filter.any) },
          ...filter.choices.map((choice) => ({
            id: choice.value,
            label: choice.name,
          })),
        ]}
        selected={view[filter.id] ?? ANY}
        onSelect={(to) => onView(filter.set(view, to))}
      />
    </div>
  );
}
