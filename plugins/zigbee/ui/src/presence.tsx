import {
  BatteryFullIcon,
  BatteryHighIcon,
  BatteryLowIcon,
  BatteryMediumIcon,
  BatteryWarningIcon,
  CellSignalFullIcon,
  CellSignalHighIcon,
  CellSignalMediumIcon,
  CellSignalXIcon,
  ClockCounterClockwiseIcon,
} from "@phosphor-icons/react";
import {
  cn,
  formatAgo,
  List,
  ListRow,
  Section,
  stateOf,
  useEntity,
  useLocale,
  useNow,
  type Entity,
  type IconType,
  type Locale,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { isOffline } from "./calls";
import { useT, type Translate } from "./i18n";
import { Pill, Pills } from "./parts";
import type { DeviceInfo, DeviceState } from "./types.gen";

const LOW_BATTERY = 20;
const WEAK_LINK = 40;
const FAIR_LINK = 100;
export const FACTS_FROM_H = 3;
const AGO_EVERY_MS = 30_000;

export function deviceIdOf(entity: Entity): string {
  const local = entity.id.slice(entity.connection.length + 1);
  const ieee = local.split("-")[0] ?? local;
  return `${entity.connection}.${ieee}`;
}

export interface Presence {
  device: DeviceState | null;
  seen: string | null;
  away: string | null;
  now: number;
}

export function usePresence(entity: Entity): Presence {
  const t = useT();
  const locale = useLocale();
  const device = stateOf<DeviceState>(useEntity(deviceIdOf(entity)));
  const now = useNow(AGO_EVERY_MS).getTime();
  return presenceOf(entity, device, now, locale, t);
}

export function presenceOf(
  entity: Entity,
  device: DeviceState | null,
  now: number,
  locale: Locale,
  t: Translate,
): Presence {
  const lastSeen = device?.last_seen;
  const seen = lastSeen == null ? null : formatAgo(lastSeen, locale, now);
  const away = !isOffline(entity)
    ? null
    : seen === null
      ? t("device.unavailable")
      : t("device.unavailableSeen", { when: seen });
  return { device, seen, away, now };
}

// As the hub's `is_sleepy`: Zigbee2MQTT's word for a battery.
const BATTERY_SOURCE = "Battery";

export function isBatteryPowered(info: DeviceInfo): boolean {
  return info.power_source === BATTERY_SOURCE;
}

export function isLowBattery(battery: number | null | undefined): boolean {
  return battery != null && battery < LOW_BATTERY;
}

export function isWeakLink(quality: number | null | undefined): boolean {
  return quality != null && quality < WEAK_LINK;
}

export type LinkRating = "weak" | "fair" | "good";

export function linkRating(quality: number): LinkRating {
  if (quality < WEAK_LINK) return "weak";
  return quality < FAIR_LINK ? "fair" : "good";
}

export function batteryIcon(battery: number): IconType {
  if (battery < LOW_BATTERY) return BatteryWarningIcon;
  if (battery < 40) return BatteryLowIcon;
  if (battery < 70) return BatteryMediumIcon;
  if (battery < 95) return BatteryHighIcon;
  return BatteryFullIcon;
}

export function linkIcon(quality: number): IconType {
  if (quality < WEAK_LINK) return CellSignalXIcon;
  if (quality < FAIR_LINK) return CellSignalMediumIcon;
  if (quality < 180) return CellSignalHighIcon;
  return CellSignalFullIcon;
}

export function DeviceMarks({ presence }: { presence: Presence }) {
  const t = useT();
  const { device } = presence;
  const battery = device?.battery;
  const marks: ReactNode[] = [];
  if (battery != null && isLowBattery(battery))
    marks.push(
      <Pill
        key="battery"
        icon={BatteryWarningIcon}
        tone="warning"
        label={t("device.batteryLow", { percent: battery })}
      >
        {battery}%
      </Pill>,
    );
  if (isWeakLink(device?.link_quality))
    marks.push(
      <Pill
        key="link"
        icon={CellSignalXIcon}
        tone="warning"
        label={t("device.weak")}
      />,
    );
  return (
    <Pills label={t("device.marks")} className="shrink-0">
      {marks}
    </Pills>
  );
}

interface Fact {
  label: string;
  icon: IconType;
  value: string;
  short: string;
  warn: boolean;
}

function factsOf({ device, seen, away }: Presence, t: Translate): Fact[] {
  if (!device) return [];
  const { battery, link_quality: quality } = device;
  const facts: Fact[] = [];
  if (battery != null)
    facts.push({
      label: t("device.battery"),
      icon: batteryIcon(battery),
      value: isLowBattery(battery)
        ? t("device.batteryLowValue", { percent: battery })
        : `${battery}%`,
      short: `${battery}%`,
      warn: isLowBattery(battery),
    });
  if (quality != null) {
    const rating = linkRating(quality);
    facts.push({
      label: t("device.link"),
      icon: linkIcon(quality),
      value: t(LINK_TEXT[rating], { quality }),
      short: t(LINK_WORD[rating]),
      warn: rating === "weak",
    });
  }
  const lastSeen = away ?? seen ?? t("state.unknown");
  facts.push({
    label: t("device.lastSeen"),
    icon: ClockCounterClockwiseIcon,
    value: lastSeen,
    short: lastSeen,
    warn: away !== null,
  });
  return facts;
}

export const LINK_TEXT = {
  weak: "device.linkWeak",
  fair: "device.linkFair",
  good: "device.linkGood",
} as const;
export const LINK_WORD = {
  weak: "device.weakWord",
  fair: "device.fairWord",
  good: "device.goodWord",
} as const;

function factClass(warn: boolean): string {
  return warn ? "text-warning" : "text-muted-foreground";
}

export function DeviceFacts({
  presence,
  title,
}: {
  presence: Presence;
  title?: string;
}) {
  const t = useT();
  const facts = factsOf(presence, t);
  if (facts.length === 0) return null;
  const heading = title ?? t("device.title");
  return (
    <Section title={heading}>
      <List label={heading}>
        {facts.map(({ label, icon: Glyph, value, warn }) => (
          <ListRow
            key={label}
            title={
              <span className="inline-flex items-center gap-2">
                <Glyph
                  aria-hidden
                  className={cn("size-4 shrink-0", factClass(warn))}
                />
                {label}
              </span>
            }
            actions={
              <span className={cn("text-sm tabular-nums", factClass(warn))}>
                {value}
              </span>
            }
          />
        ))}
      </List>
    </Section>
  );
}

export function DeviceLine({ presence }: { presence: Presence }) {
  const t = useT();
  const facts = factsOf(presence, t);
  if (facts.length === 0) return null;
  return (
    <ul
      aria-label={t("device.title")}
      className="mt-auto flex min-w-0 items-center gap-3 border-t pt-2 text-xs"
    >
      {facts.map(({ label, icon: Glyph, short, warn }) => (
        <li
          key={label}
          className={cn(
            "flex min-w-0 items-center gap-1 last:flex-1",
            factClass(warn),
          )}
        >
          <Glyph aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">{label}: </span>
          <span className="truncate tabular-nums">{short}</span>
        </li>
      ))}
    </ul>
  );
}
