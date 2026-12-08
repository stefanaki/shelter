import {
  ArrowCircleUpIcon,
  ArrowsClockwiseIcon,
  CaretRightIcon,
  ClockIcon,
  CpuIcon,
  CrosshairIcon,
  TrashIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import {
  Button,
  type CardSize,
  ConfirmDialog,
  type Entity,
  Field,
  FieldContent,
  FieldDescription,
  type IconType,
  Inline,
  Label,
  List,
  ListRow,
  Section,
  Stack,
  Switch,
  Text,
  stateOf,
  useHost,
  useOpenPage,
  useRole,
} from "@shelter/sdk";
import { type ReactNode, useId, useMemo, useState } from "react";
import { isOffline, useOutcome, zigbee } from "./calls";
import {
  AboutSection,
  IdentityHeader,
  KindTile,
  identityLine,
  identityMarks,
  modelOf,
  vendorOf,
} from "./DeviceIdentity";
import { DeviceSettings } from "./DeviceSettings";
import {
  FirmwareProgress,
  FirmwareSection,
  type FirmwareStatus,
  firmwareLine,
  firmwareOf,
} from "./FirmwareSection";
import { type MessageKey, type Translate, useT } from "./i18n";
import { useKindIcon } from "./kinds";
import { OutcomeNote, Pill, Pills } from "./parts";
import {
  DeviceFacts,
  DeviceLine,
  type Presence,
  isBatteryPowered,
  usePresence,
} from "./presence";
import type { DeviceState } from "./types.gen";
import {
  BINDINGS,
  bindingEndpoints,
  bindingSummary,
  devicesByAddress,
  groupsById,
} from "./bindings";
import { GROUPS_PAGE, useConnectionGroups } from "./groups";
import { useConnectionDevices } from "./pairing";

// From this width the device's glyph leads.
const GLYPH_FROM_W = 3;
// From this height what the device is, its update and its marks have rows of their own.
const ROWS_FROM_H = 3;

export function DeviceCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const presence = usePresence(entity);
  const v = stateOf<DeviceState>(entity);
  const icon = useKindIcon(entity, v?.info ?? null);
  if (!v)
    return (
      <Stack gap={3} grow>
        <Inline gap={3} className="min-w-0">
          {size.w >= GLYPH_FROM_W && <KindTile icon={icon} size="md" />}
          <Stack gap={0} className="min-w-0">
            <Text role="value" truncate className="text-warning">
              {t("device.unavailable")}
            </Text>
            <Text role="meta" className="line-clamp-2">
              {t("device.waiting")}
            </Text>
          </Stack>
        </Inline>
      </Stack>
    );
  const rows = size.h >= ROWS_FROM_H;
  const firmware = firmwareOf(v.info);
  const line = rows
    ? tallLine(v, presence, t)
    : shortLine(v, firmware, presence, t);
  return (
    <Stack gap={3} grow>
      <Inline gap={3} className="min-w-0">
        {size.w >= GLYPH_FROM_W && <KindTile icon={icon} size="md" />}
        <Stack gap={0} className="min-w-0">
          <Text role="value" truncate>
            {modelOf(v.info, t)}
          </Text>
          <Text role="meta" truncate className={LINE_TONE[line.tone]}>
            {line.text}
          </Text>
        </Stack>
      </Inline>
      {rows && v.info.description != null && (
        <Text role="muted" className="line-clamp-2">
          {v.info.description}
        </Text>
      )}
      {rows && firmware.kind === "updating" && (
        <FirmwareProgress status={firmware} />
      )}
      {rows && (
        <Pills label={t("climate.marks")}>
          {[...identityMarks(v.info, t), ...firmwareMarks(firmware, t)]}
        </Pills>
      )}
      <DeviceLine presence={presence} />
    </Stack>
  );
}

interface Line {
  text: string;
  tone: "quiet" | "info" | "warning";
}

const LINE_TONE: Record<Line["tone"], string> = {
  quiet: "",
  info: "text-info",
  warning: "text-warning",
};

function away(t: Translate): Line {
  return { text: t("device.unavailable"), tone: "warning" };
}

function shortLine(
  v: DeviceState,
  firmware: FirmwareStatus,
  presence: Presence,
  t: Translate,
): Line {
  if (presence.away !== null) return away(t);
  const identity = identityLine(v.info, t);
  if (identity !== null) return { text: identity, tone: "warning" };
  const update = firmwareLine(firmware, t);
  if (update !== null) return { text: update, tone: "info" };
  return { text: vendorOf(v.info) ?? t("device.unknownVendor"), tone: "quiet" };
}

function tallLine(v: DeviceState, presence: Presence, t: Translate): Line {
  if (presence.away !== null) return away(t);
  return { text: vendorOf(v.info) ?? t("device.unknownVendor"), tone: "quiet" };
}

export function firmwareMarks(
  status: FirmwareStatus,
  t: Translate,
): ReactNode[] {
  if (status.kind === "available")
    return [
      <Pill key="available" icon={ArrowCircleUpIcon} tone="info">
        {t("firmware.available")}
      </Pill>,
    ];
  if (status.kind === "scheduled")
    return [
      <Pill key="scheduled" icon={ClockIcon} tone="info">
        {t("firmware.scheduled")}
      </Pill>,
    ];
  return [];
}

export function DeviceDetail({
  entity,
  close,
  at,
}: {
  entity: Entity;
  close(): void;
  at: string | null;
}) {
  const t = useT();
  const presence = usePresence(entity);
  const owner = useRole() === "owner";
  const v = stateOf<DeviceState>(entity);
  const icon = useKindIcon(entity, v?.info ?? null);
  const removal = owner ? (
    <DeviceRemoval
      id={entity.id}
      name={entity.name}
      offline={!v || isOffline(entity)}
      close={close}
    />
  ) : (
    <Text role="meta">{t("device.ownerOnly")}</Text>
  );
  // Described while unavailable: only its name is known until it reports again.
  if (!v)
    return (
      <Stack gap={6}>
        <Stack gap={1}>
          <Text role="title" className="text-warning">
            {t("device.unavailable")}
          </Text>
          <Text role="muted">{t("device.waiting")}</Text>
        </Stack>
        <AboutSection
          id={entity.id}
          name={entity.name}
          info={null}
          owner={owner}
        />
        {removal}
      </Stack>
    );
  const offline = isOffline(entity);
  return (
    <Stack gap={6}>
      <IdentityHeader icon={icon} info={v.info} />
      <DeviceFacts presence={presence} title={t("device.health")} />
      <AboutSection
        id={entity.id}
        name={entity.name}
        info={v.info}
        owner={owner}
      />
      <DeviceSettings
        id={entity.id}
        v={v}
        owner={owner}
        offline={offline}
        at={at}
      />
      <FirmwareSection
        id={entity.id}
        name={entity.name}
        info={v.info}
        sleepy={isBatteryPowered(v.info)}
        owner={owner}
        offline={offline}
      />
      {owner && <DeviceBindingsLink device={entity} v={v} />}
      {owner && <DeviceActions id={entity.id} v={v} offline={offline} />}
      {removal}
    </Stack>
  );
}

export function deviceIcon(): IconType {
  return CpuIcon;
}

type Op =
  | "zigbee.device.identify"
  | "zigbee.device.interview"
  | "zigbee.device.configure";

interface Action {
  op: Op;
  icon: IconType;
  name: MessageKey;
  help: MessageKey;
  pending: MessageKey;
  done: MessageKey;
  failed: MessageKey;
}

const IDENTIFY: Action = {
  op: "zigbee.device.identify",
  icon: CrosshairIcon,
  name: "actions.identify",
  help: "actions.identifyHelp",
  pending: "actions.identifying",
  done: "actions.identified",
  failed: "actions.identifyFailed",
};
const INTERVIEW: Action = {
  op: "zigbee.device.interview",
  icon: ArrowsClockwiseIcon,
  name: "actions.interview",
  help: "actions.interviewHelp",
  pending: "actions.interviewing",
  done: "actions.interviewed",
  failed: "actions.interviewFailed",
};
const CONFIGURE: Action = {
  op: "zigbee.device.configure",
  icon: WrenchIcon,
  name: "actions.configure",
  help: "actions.configureHelp",
  pending: "actions.configuring",
  done: "actions.configured",
  failed: "actions.configureFailed",
};

function DeviceActions({
  id,
  v,
  offline,
}: {
  id: string;
  v: DeviceState;
  offline: boolean;
}) {
  const t = useT();
  const actions = v.writable.includes("identify")
    ? [IDENTIFY, INTERVIEW, CONFIGURE]
    : [INTERVIEW, CONFIGURE];
  return (
    <Section title={t("actions.title")}>
      <List label={t("actions.title")}>
        {actions.map((action) => (
          <ActionRow
            key={action.op}
            id={id}
            action={action}
            disabled={offline}
          />
        ))}
      </List>
    </Section>
  );
}

function ActionRow({
  id,
  action,
  disabled,
}: {
  id: string;
  action: Action;
  disabled: boolean;
}) {
  const t = useT();
  const { outcome, run } = useOutcome();
  const Glyph = action.icon;
  const running = outcome === "pending";
  return (
    <ListRow
      title={t(action.name)}
      meta={
        <>
          <span>{t(action.help)}</span>
          <OutcomeNote
            outcome={outcome}
            pending={t(action.pending)}
            done={t(action.done)}
            failed={t(action.failed)}
          />
        </>
      }
      actions={
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || running}
          aria-busy={running}
          onClick={() => run(zigbee.call(id, action.op, {}))}
        >
          <Glyph aria-hidden />
          {t(action.name)}
        </Button>
      }
    />
  );
}

function DeviceBindingsLink({ device, v }: { device: Entity; v: DeviceState }) {
  const t = useT();
  const openPage = useOpenPage();
  const devices = useConnectionDevices(device.connection);
  const groups = useConnectionGroups(device.connection);
  const byAddress = useMemo(() => devicesByAddress(devices), [devices]);
  const byGroupId = useMemo(() => groupsById(groups), [groups]);
  if (bindingEndpoints(v).length === 0) return null;
  return (
    <Section title={t("device.bindings")}>
      <List label={t("device.bindings")}>
        <ListRow
          title={bindingSummary(v, byAddress, byGroupId, t)}
          wrap
          meta={t("device.bindingsHelp")}
          actions={
            <Button
              variant="outline"
              size="sm"
              className="max-w-full"
              onClick={() =>
                openPage(GROUPS_PAGE, [BINDINGS, v.info.ieee_address])
              }
            >
              <span className="truncate">{t("device.bindingsOpen")}</span>
              <CaretRightIcon aria-hidden />
            </Button>
          }
        />
      </List>
    </Section>
  );
}

function DeviceRemoval({
  id,
  name,
  offline,
  close,
}: {
  id: string;
  name: string;
  offline: boolean;
  close(): void;
}) {
  const t = useT();
  const notify = useHost((s) => s.notify);
  const [asking, setAsking] = useState(false);
  // A device that does not answer cannot leave by itself: Zigbee2MQTT then only forgets it.
  const [force, setForce] = useState(offline);
  const [block, setBlock] = useState(false);
  const ask = () => {
    setForce(offline);
    setBlock(false);
    setAsking(true);
  };
  return (
    <Section title={t("remove.zone")}>
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-destructive/40 p-3 sm:flex-row sm:items-center sm:justify-between">
        <Stack gap={1} className="min-w-0">
          <Text role="body" className="font-medium">
            {t("remove.title")}
          </Text>
          <Text role="meta">{t("remove.help")}</Text>
        </Stack>
        <Button
          variant="destructive"
          size="sm"
          className="shrink-0 self-start sm:self-center"
          onClick={ask}
        >
          <TrashIcon aria-hidden />
          {t("remove.remove")}
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("remove.confirmTitle", { name })}
        description={t("remove.confirmText")}
        operations={zigbee}
        target={id}
        op="zigbee.device.remove"
        args={{ force, block }}
        confirmText={t("remove.remove")}
        destructive
        onDone={() => {
          notify(t("remove.done", { name }));
          close();
        }}
      >
        <Stack gap={4}>
          <Option
            name="remove.force"
            help="remove.forceHelp"
            checked={force}
            onChange={setForce}
          />
          <Option
            name="remove.block"
            help="remove.blockHelp"
            checked={block}
            onChange={setBlock}
          />
        </Stack>
      </ConfirmDialog>
    </Section>
  );
}

function Option({
  name,
  help,
  checked,
  onChange,
}: {
  name: MessageKey;
  help: MessageKey;
  checked: boolean;
  onChange(checked: boolean): void;
}) {
  const t = useT();
  const id = useId();
  return (
    <Field orientation="horizontal">
      <FieldContent className="min-w-0">
        <Label htmlFor={id}>{t(name)}</Label>
        <FieldDescription id={`${id}-help`}>{t(help)}</FieldDescription>
      </FieldContent>
      <Switch
        id={id}
        checked={checked}
        aria-describedby={`${id}-help`}
        onCheckedChange={onChange}
      />
    </Field>
  );
}
