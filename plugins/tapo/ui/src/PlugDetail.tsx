// A plug's detail: the switch, its readings, its power and energy over time, then for an owner
// its settings and its firmware. On a plug kept on, the controls that can cut its power are off.
import {
  Button,
  Choices,
  ConfirmDialog,
  formatNumber,
  Grid,
  List,
  ListRow,
  RangeSlider,
  Section,
  Stack,
  Stat,
  Switch,
  Text,
  TimeSeriesChart,
  useLocale,
  type Entity,
} from "@shelter/sdk";
import { useState, type ReactNode } from "react";
import { useT, type MessageKey } from "./i18n";
import { PlugHeader } from "./PlugCard";
import { tapo, usePlug, type Plug } from "./plug";
import type { AfterPowerCut, EnergyRange, PowerRange } from "./types.gen";

const CHART_REFRESH_S = 60;
const POWER_RANGES: [PowerRange, MessageKey][] = [
  ["1h", "plug.range1h"],
  ["6h", "plug.range6h"],
  ["24h", "plug.range24h"],
  ["7d", "plug.range7d"],
  ["30d", "plug.range30d"],
];
const ENERGY_RANGES: [EnergyRange, MessageKey][] = [
  ["30d", "plug.range30d"],
  ["12m", "plug.range12m"],
];
const AFTER: Record<AfterPowerCut, MessageKey> = {
  on: "plug.afterOn",
  off: "plug.afterOff",
  last: "plug.afterLast",
};
const PROTECTION_STEP = 50;

export function PlugDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const plug = usePlug(entity);
  if (!plug) return null;
  const { v } = plug;
  return (
    <Stack gap={6}>
      <PlugHeader plug={plug} />
      {v.kept_on && <Text role="muted">{t("plug.keptOnNote")}</Text>}
      <Readings plug={plug} />
      <History entity={entity} />
      {!plug.locked && <Settings entity={entity} plug={plug} />}
      {!plug.locked && <Device entity={entity} plug={plug} />}
    </Stack>
  );
}

function Readings({ plug }: { plug: Plug }) {
  const t = useT();
  const locale = useLocale();
  const { v } = plug;
  const readings: [MessageKey, number | null | undefined, string][] = [
    ["plug.today", v.energy_today, "kWh"],
    ["plug.month", v.energy_month, "kWh"],
    ["plug.voltage", v.voltage, "V"],
    ["plug.current", v.current, "A"],
  ];
  return (
    <Grid columns={2} gap={4}>
      {readings.map(([label, value, unit]) => (
        <Stat
          key={label}
          card
          label={t(label)}
          value={formatNumber(value, locale)}
          unit={unit}
        />
      ))}
    </Grid>
  );
}

function History({ entity }: { entity: Entity }) {
  const t = useT();
  const [powerRange, setPowerRange] = useState<PowerRange>("24h");
  const [energyRange, setEnergyRange] = useState<EnergyRange>("30d");
  const power = tapo.useQuery(
    entity.id,
    "tapo.plug.power_history",
    { range: powerRange },
    { refresh: CHART_REFRESH_S },
  );
  const energy = tapo.useQuery(
    entity.id,
    "tapo.plug.energy_history",
    { range: energyRange },
    { refresh: CHART_REFRESH_S },
  );
  return (
    <Section title={t("plug.history")}>
      <Stack gap={6}>
        <Stack gap={2}>
          <Choices
            label={t("plug.power")}
            choices={POWER_RANGES.map(([id, label]) => ({
              id,
              label: t(label),
            }))}
            selected={powerRange}
            onSelect={(id) =>
              setPowerRange(rangeOf(POWER_RANGES, id) ?? powerRange)
            }
          />
          <TimeSeriesChart title={t("plug.power")} query={power} />
        </Stack>
        <Stack gap={2}>
          <Choices
            label={t("plug.energy")}
            choices={ENERGY_RANGES.map(([id, label]) => ({
              id,
              label: t(label),
            }))}
            selected={energyRange}
            onSelect={(id) =>
              setEnergyRange(rangeOf(ENERGY_RANGES, id) ?? energyRange)
            }
          />
          <TimeSeriesChart title={t("plug.energy")} query={energy} />
        </Stack>
      </Stack>
    </Section>
  );
}

function Settings({ entity, plug }: { entity: Entity; plug: Plug }) {
  const t = useT();
  const { v, set } = plug;
  const config = v.config;
  const kept = v.kept_on;
  const range = v.protection_range;
  const protection = config.protection ?? 0;
  return (
    <Section title={t("plug.settings")}>
      <List label={t("plug.settings")}>
        {config.led != null && (
          <SwitchRow
            title={t("plug.led")}
            checked={config.led}
            onChange={(led) => set({ led })}
          />
        )}
        {config.auto_off != null && (
          <SwitchRow
            title={t("plug.autoOff")}
            meta={
              config.auto_off
                ? t("plug.autoOffAfter", {
                    minutes: config.auto_off_minutes ?? 0,
                  })
                : undefined
            }
            checked={config.auto_off}
            // Kept on: it may only turn auto-off off.
            disabled={kept && !config.auto_off}
            onChange={(auto_off) => set({ auto_off })}
          >
            <RangeSlider
              entity={entity}
              range="auto_off_range"
              label={t("plug.autoOff")}
              value={config.auto_off_minutes ?? null}
              format={(m) => `${m} min`}
              disabled={kept && config.auto_off}
              onCommit={(auto_off_minutes) => set({ auto_off_minutes })}
            />
          </SwitchRow>
        )}
        {config.protection != null && range && (
          <SwitchRow
            title={t("plug.protection")}
            meta={
              protection > 0
                ? t("plug.protectionAbove", { watts: protection })
                : undefined
            }
            checked={protection > 0}
            disabled={kept && protection === 0}
            onChange={(on) => set({ protection: on ? halfOf(range.max) : 0 })}
          >
            {protection > 0 && (
              <RangeSlider
                entity={entity}
                range="protection_range"
                label={t("plug.protection")}
                value={protection}
                min={PROTECTION_STEP}
                step={PROTECTION_STEP}
                format={(w) => `${w} W`}
                disabled={kept}
                onCommit={(watts) => set({ protection: watts })}
              />
            )}
          </SwitchRow>
        )}
        {config.auto_update != null && (
          <SwitchRow
            title={t("plug.autoUpdate")}
            checked={config.auto_update}
            disabled={kept && !config.auto_update}
            onChange={(auto_update) => set({ auto_update })}
          />
        )}
        {config.after_power_cut && (
          <ListRow
            title={t("plug.afterPowerCut")}
            meta={t(AFTER[config.after_power_cut])}
          />
        )}
      </List>
    </Section>
  );
}

function SwitchRow({
  title,
  meta,
  checked,
  disabled = false,
  onChange,
  children,
}: {
  title: string;
  meta?: string;
  checked: boolean;
  disabled?: boolean;
  onChange(value: boolean): void;
  children?: ReactNode;
}) {
  return (
    <ListRow
      title={title}
      meta={meta}
      actions={
        <Switch
          checked={checked}
          disabled={disabled}
          aria-label={title}
          onCheckedChange={onChange}
        />
      }
    >
      {children}
    </ListRow>
  );
}

type Confirming = "install" | "restart" | null;

function Device({ entity, plug }: { entity: Entity; plug: Plug }) {
  const t = useT();
  const [confirming, setConfirming] = useState<Confirming>(null);
  const { v } = plug;
  const info = v.info;
  const firmware = info.update_available
    ? t("plug.available", { version: info.latest_firmware ?? "" })
    : info.update_available === false
      ? t("plug.upToDate")
      : undefined;
  const check = () =>
    void tapo
      .call(entity.id, "tapo.plug.check_firmware", {})
      .catch(() => undefined);
  const dialog = (open: Confirming) => ({
    open: confirming === open,
    onOpenChange: (o: boolean) => setConfirming(o ? open : null),
    target: entity.id,
    args: {},
  });
  return (
    <Section title={t("plug.device")}>
      <List label={t("plug.device")}>
        <ListRow
          title={t("plug.firmware")}
          meta={[info.firmware, firmware].filter(Boolean).join(" · ")}
          actions={
            <>
              <Button variant="outline" size="sm" onClick={check}>
                {t("plug.check")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={v.kept_on || !info.update_available}
                onClick={() => setConfirming("install")}
              >
                {t("plug.install")}
              </Button>
            </>
          }
        />
        <ListRow
          title={t("plug.restart")}
          actions={
            <Button
              variant="outline"
              size="sm"
              disabled={v.kept_on}
              onClick={() => setConfirming("restart")}
            >
              {t("plug.restart")}
            </Button>
          }
        />
        {info.signal_level != null && (
          <ListRow
            title={t("plug.wifi")}
            meta={t("plug.signal", {
              level: info.signal_level,
              rssi: info.rssi ?? "—",
            })}
          />
        )}
        {info.cloud != null && (
          <ListRow
            title={t("plug.cloud")}
            meta={info.cloud ? t("plug.connected") : t("plug.notConnected")}
          />
        )}
      </List>
      <ConfirmDialog
        {...dialog("install")}
        op="tapo.plug.update_firmware"
        title={t("plug.installTitle", { version: info.latest_firmware ?? "" })}
        description={t("plug.installText")}
        confirmText={t("plug.install")}
        destructive
      />
      <ConfirmDialog
        {...dialog("restart")}
        op="tapo.plug.reboot"
        title={t("plug.restartTitle", { name: entity.name })}
        description={t("plug.restartText")}
        confirmText={t("plug.restart")}
        destructive
      />
    </Section>
  );
}

function rangeOf<R extends string>(
  ranges: [R, MessageKey][],
  id: string,
): R | undefined {
  return ranges.find(([range]) => range === id)?.[0];
}

/** Half the plug's maximum, on the slider's step: python-kasa's first threshold. */
function halfOf(max: number): number {
  return Math.round(max / 2 / PROTECTION_STEP) * PROTECTION_STEP;
}
