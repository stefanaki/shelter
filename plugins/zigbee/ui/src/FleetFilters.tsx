import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shelter/sdk";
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

// A Select's value for no filter: Radix keeps the empty string for its placeholder.
const ANY = "any";

export function FilterSelect({
  filter,
  view,
  onView,
  labelShown,
}: {
  filter: Filter;
  view: FleetView;
  onView(view: FleetView): void;
  labelShown: boolean;
}) {
  const t = useT();
  const id = useId();
  return (
    <div
      className={
        labelShown ? "flex flex-col gap-1.5" : "flex w-44 min-w-0 flex-col"
      }
    >
      <Label htmlFor={id} className={labelShown ? undefined : "sr-only"}>
        {t(filter.label)}
      </Label>
      <Select
        value={view[filter.id] ?? ANY}
        onValueChange={(to) => onView(filter.set(view, to))}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{t(filter.any)}</SelectItem>
          {filter.choices.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function FilterBar({
  view,
  onView,
}: {
  view: FleetView;
  onView(view: FleetView): void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t("devices.filters")}
      className="flex min-w-0 flex-wrap items-center gap-2"
    >
      {filtersOf(t).map((filter) => (
        <FilterSelect
          key={filter.id}
          filter={filter}
          view={view}
          onView={onView}
          labelShown={false}
        />
      ))}
    </div>
  );
}
