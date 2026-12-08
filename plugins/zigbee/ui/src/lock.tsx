import {
  BroadcastIcon,
  CalendarIcon,
  DoorIcon,
  DoorOpenIcon,
  DotsNineIcon,
  HandIcon,
  IdentificationCardIcon,
  KeyIcon,
  LockKeyIcon,
  LockKeyOpenIcon,
  ShieldWarningIcon,
  TimerIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import {
  Button,
  type CardSize,
  ConfirmDialog,
  DetailLink,
  type Entity,
  IconButton,
  type IconType,
  Inline,
  List,
  ListRow,
  type Locale,
  Section,
  Stack,
  Text,
  type Tone,
  cn,
  formatAgo,
  intlTag,
  signalTone,
  stateOf,
  useLocale,
  useRole,
} from "@shelter/sdk";
import { type ReactNode, useState } from "react";
import { isOffline, usePending, zigbee } from "./calls";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  type Presence,
  deviceIdOf,
  usePresence,
} from "./presence";
import { KIND_ICON } from "./kinds";
import { type Translate, isMessageKey, useT } from "./i18n";
import type { LockAction, LockState } from "./types.gen";
import { StateLine } from "./parts";

// From this width the lock's glyph sits before its state and the button beside them, and the
// last action has a line of its own.
const BESIDE_FROM_W = 3;
// From this width the button beside the state has room to name what it does.
const LABEL_FROM_W = 4;
// From this height the door and the last actions have rows of their own, and the device's
// facts sit at the foot.
const ROWS_FROM_H = 3;
// Under the door, as many as three rows hold above the facts.
const ACTION_ROWS = 2;
// A warning wants a look, not help: its wash is fainter than an alarm's.
const WARNING_LEVEL = 0.6;
// Zigbee2MQTT keeps a lock's codes and their users in one composite value, which
// `set_value` sets.
const CODES = "pin_code";

export function LockCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const t = useT();
  const presence = usePresence(entity);
  const locale = useLocale();
  const control = useLockControl(entity);
  const v = stateOf<LockState>(entity);
  if (!v) return null;
  const beside = size.w >= BESIDE_FROM_W;
  const rows = beside && size.h >= ROWS_FROM_H;
  const state = lockLine(v, t);
  const last = lastLine(v.recent[0], t, locale, presence.now);
  // A narrow card names the last action only where the door leaves its line free.
  const line = rows ? "" : state === "" ? last : state;
  const second = rows || !beside || state === "" ? "" : last;
  return (
    <Stack gap={3} grow>
      <Inline justify="between" align="start" gap={2}>
        <LockHeadline
          v={v}
          glyph={beside}
          line={presence.away ?? line}
          second={second}
          pending={control.pending}
          presence={rows ? null : presence}
        />
        {beside && (
          <LockButton
            control={control}
            v={v}
            labelled={size.w >= LABEL_FROM_W}
          />
        )}
      </Inline>
      {!beside && <LockButton control={control} v={v} labelled={false} />}
      {rows && (
        <Stack gap={2}>
          <DoorRow door={v.door_state} />
          {v.recent.length === 0 ? (
            <Text role="meta">{t("lock.noRecent")}</Text>
          ) : (
            v.recent
              .slice(0, ACTION_ROWS)
              .map((action) => (
                <ActionRow
                  key={`${action.at}-${action.action}`}
                  action={action}
                  presence={presence}
                />
              ))
          )}
        </Stack>
      )}
      {rows && <DeviceLine presence={presence} />}
      {control.dialog}
    </Stack>
  );
}

export function LockDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const control = useLockControl(entity);
  const v = stateOf<LockState>(entity);
  if (!v) return null;
  const locked = lockStatusOf(v) === "locked";
  const codes = (presence.device?.writable ?? []).includes(CODES);
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        <LockHeadline
          v={v}
          glyph
          line={presence.away ?? lockLine(v, t)}
          pending={control.pending}
          presence={null}
        />
        <Inline gap={2} wrap>
          <Button
            variant={locked ? "outline" : "default"}
            disabled={control.disabled}
            onClick={control.lock}
          >
            <LockKeyIcon aria-hidden />
            {t("lock.lock")}
          </Button>
          {control.owner && (
            <Button
              variant={locked ? "default" : "outline"}
              disabled={control.disabled}
              onClick={control.askUnlock}
            >
              <LockKeyOpenIcon aria-hidden />
              {t("lock.unlock")}
            </Button>
          )}
        </Inline>
        {!control.owner && <Text role="meta">{t("lock.ownerOnly")}</Text>}
      </Stack>
      <Section title={t("lock.recent")}>
        {v.recent.length === 0 ? (
          <Text role="muted">{t("lock.noRecent")}</Text>
        ) : (
          <List label={t("lock.recent")}>
            {v.recent.map((action) => (
              <RecentRow
                key={`${action.at}-${action.action}`}
                action={action}
                presence={presence}
              />
            ))}
          </List>
        )}
      </Section>
      {codes && (
        <Section title={t("lock.codes")}>
          <Stack gap={3} align="start">
            <Text role="muted">
              {t(control.owner ? "lock.codesNote" : "lock.codesGuest")}
            </Text>
            {control.owner && (
              <DetailLink entity={deviceIdOf(entity)} at={CODES}>
                {t("lock.openCodes")}
              </DetailLink>
            )}
          </Stack>
        </Section>
      )}
      <DeviceFacts presence={presence} />
      {control.dialog}
    </Stack>
  );
}

export function lockTone(entity: Entity): Tone | null {
  const v = stateOf<LockState>(entity);
  if (!v || isOffline(entity)) return null;
  const door = doorTroubleOf(v.door_state);
  if (door === "alarm") return signalTone("alarm");
  if (door === "warning" || lockStatusOf(v) === "jammed")
    return signalTone("warning", WARNING_LEVEL);
  return null;
}

export function lockIcon(entity: Entity): IconType {
  const v = stateOf<LockState>(entity);
  const status = v ? lockStatusOf(v) : null;
  return status === null ? KIND_ICON["zigbee.lock"] : LOCK_LOOK[status].icon;
}

interface LockControl {
  pending: boolean;
  disabled: boolean;
  owner: boolean;
  lock(): void;
  askUnlock(): void;
  dialog: ReactNode;
}

function useLockControl(entity: Entity): LockControl {
  const t = useT();
  const { pending, run } = usePending();
  const owner = useRole() === "owner";
  const [asking, setAsking] = useState(false);
  const v = stateOf<LockState>(entity);
  const optimistic = (locked: boolean) => ({
    entityId: entity.id,
    patch: v ? patchFor(v, locked) : { locked },
  });
  const lock = () =>
    run(
      zigbee.call(
        entity.id,
        "zigbee.lock.lock",
        {},
        { optimistic: optimistic(true) },
      ),
    );
  const dialog = (
    <ConfirmDialog
      open={asking}
      onOpenChange={setAsking}
      title={t("lock.confirmTitle", { name: entity.name })}
      description={t("lock.confirmText")}
      operations={zigbee}
      target={entity.id}
      op="zigbee.lock.unlock"
      args={{}}
      optimistic={optimistic(false)}
      confirmText={t("lock.unlock")}
    />
  );
  return {
    pending,
    disabled: isOffline(entity),
    owner,
    lock,
    askUnlock: () => setAsking(true),
    dialog,
  };
}

function LockButton({
  control,
  v,
  labelled,
}: {
  control: LockControl;
  v: LockState;
  labelled: boolean;
}) {
  const t = useT();
  const unlock = lockStatusOf(v) === "locked";
  if (unlock && !control.owner) return null;
  const icon = unlock ? LockKeyOpenIcon : LockKeyIcon;
  const label = t(unlock ? "lock.unlock" : "lock.lock");
  const onClick = unlock ? control.askUnlock : control.lock;
  if (!labelled)
    return (
      <IconButton
        icon={icon}
        label={label}
        variant="outline"
        disabled={control.disabled}
        onClick={onClick}
      />
    );
  const Glyph = icon;
  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0"
      disabled={control.disabled}
      onClick={onClick}
    >
      <Glyph aria-hidden />
      {label}
    </Button>
  );
}

type LockStatus = "locked" | "unlocked" | "jammed";

function lockStatusOf(v: LockState): LockStatus | null {
  switch (v.lock_state) {
    case "locked":
      return "locked";
    case "unlocked":
      return "unlocked";
    case "not_fully_locked":
      return "jammed";
  }
  if (v.locked == null) return null;
  return v.locked ? "locked" : "unlocked";
}

export function patchFor(v: LockState, locked: boolean): Partial<LockState> {
  const lockState = locked ? "locked" : "unlocked";
  return v.lock_state == null ? { locked } : { locked, lock_state: lockState };
}

type DoorTrouble = "alarm" | "warning" | null;

function doorTroubleOf(door: string | null | undefined): DoorTrouble {
  if (door === "error_forced_open") return "alarm";
  if (door != null && door.startsWith("error_")) return "warning";
  return null;
}

function doorText(
  door: string | null | undefined,
  t: Translate,
): string | null {
  if (door == null || door === "undefined") return null;
  const key = `door.${door}`;
  return isMessageKey(key) ? t(key) : t("door.other", { state: door });
}

function doorIcon(door: string): IconType {
  if (door === "open") return DoorOpenIcon;
  if (door === "error_forced_open") return ShieldWarningIcon;
  if (door.startsWith("error_")) return WarningIcon;
  return DoorIcon;
}

function isRefused(action: string): boolean {
  return action.includes("_failure_");
}

function lockActionName(action: string, t: Translate): string {
  const key = `lockAction.${action}`;
  if (isMessageKey(key)) return t(key);
  const words = action.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function lockActionHow(a: LockAction, t: Translate): string | null {
  const parts: string[] = [];
  if (a.source != null && !a.action.startsWith(`${a.source}_`)) {
    const key = `lockSource.${a.source}`;
    parts.push(isMessageKey(key) ? t(key) : a.source);
  }
  if (a.user != null) parts.push(t("lock.user", { user: a.user }));
  return parts.length === 0 ? null : parts.join(", ");
}

function lockActionIcon(a: LockAction): IconType {
  if (isRefused(a.action)) return WarningIcon;
  if (a.action.startsWith("key_")) return KeyIcon;
  if (a.action === "auto_lock") return TimerIcon;
  if (a.action.startsWith("schedule_")) return CalendarIcon;
  switch (a.source) {
    case "keypad":
      return DotsNineIcon;
    case "rfid":
      return IdentificationCardIcon;
    case "manual":
      return HandIcon;
    case "rf":
      return BroadcastIcon;
  }
  return a.action.includes("unlock") ? LockKeyOpenIcon : LockKeyIcon;
}

const LOCK_LOOK: Record<
  LockStatus,
  { icon: IconType; glyph: string; word: string }
> = {
  locked: { icon: LockKeyIcon, glyph: "text-success", word: "text-success" },
  unlocked: { icon: LockKeyOpenIcon, glyph: "text-on", word: "" },
  jammed: { icon: WarningIcon, glyph: "text-warning", word: "text-warning" },
};

function LockHeadline({
  v,
  glyph,
  line,
  second = "",
  pending,
  presence,
}: {
  v: LockState;
  glyph: boolean;
  line: string;
  second?: string;
  pending: boolean;
  presence: Presence | null;
}) {
  const t = useT();
  const status = lockStatusOf(v);
  return (
    <Stack gap={1.5} className="min-w-0">
      {status === null ? (
        <Text role="value" className="text-muted-foreground">
          {t("state.unknown")}
        </Text>
      ) : (
        <StatusText status={status} glyph={glyph} />
      )}
      <StateLine
        line={
          line !== "" ? (
            <Text role="meta" truncate>
              {line}
            </Text>
          ) : null
        }
        pending={pending}
        marks={presence && <DeviceMarks presence={presence} />}
        marksAtEnd
      />
      {second !== "" && (
        <Text role="meta" truncate>
          {second}
        </Text>
      )}
    </Stack>
  );
}

function StatusText({ status, glyph }: { status: LockStatus; glyph: boolean }) {
  const t = useT();
  const { icon: Glyph, glyph: glyphColour, word } = LOCK_LOOK[status];
  return (
    <Inline gap={2} className="min-w-0">
      {glyph && (
        <Glyph aria-hidden className={cn("size-7 shrink-0", glyphColour)} />
      )}
      <Text role="hero" truncate className={word}>
        {t(`lock.${status}`)}
      </Text>
    </Inline>
  );
}

function lockLine(v: LockState, t: Translate): string {
  return [
    lockStatusOf(v) === "jammed" ? t("lock.notFully") : null,
    doorText(v.door_state, t),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

function lastLine(
  last: LockAction | undefined,
  t: Translate,
  locale: Locale,
  now: number,
): string {
  if (last === undefined) return "";
  return t("lock.lastAgo", {
    action: lockActionName(last.action, t),
    when: formatAgo(last.at, locale, now),
  });
}

const TROUBLE_TEXT = { alarm: "text-destructive", warning: "text-warning" };

function DoorRow({ door }: { door: string | null | undefined }) {
  const t = useT();
  const text = doorText(door, t);
  if (door == null || text === null) return null;
  const trouble = doorTroubleOf(door);
  const Glyph = doorIcon(door);
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 text-sm",
        trouble && `${TROUBLE_TEXT[trouble]} font-medium`,
      )}
    >
      <Glyph
        aria-hidden
        className={cn("size-4 shrink-0", !trouble && "text-muted-foreground")}
      />
      <span className="truncate">{text}</span>
    </div>
  );
}

function Ago({ at, now }: { at: number; now: number }) {
  const locale = useLocale();
  const moment = new Date(at * 1000);
  return (
    <time
      dateTime={moment.toISOString()}
      title={moment.toLocaleString(intlTag(locale))}
      className="shrink-0 text-xs tabular-nums text-muted-foreground"
    >
      {formatAgo(at, locale, now)}
    </time>
  );
}

function ActionGlyph({ action }: { action: LockAction }) {
  const Glyph = lockActionIcon(action);
  return (
    <Glyph
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        isRefused(action.action) ? "text-warning" : "text-muted-foreground",
      )}
    />
  );
}

export function ActionRow({
  action,
  presence,
}: {
  action: LockAction;
  presence: Presence;
}) {
  const t = useT();
  const how = lockActionHow(action, t);
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <ActionGlyph action={action} />
      {/* One line that loses who and how before what. */}
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">{lockActionName(action.action, t)}</span>
        {how !== null && <span className="text-muted-foreground"> {how}</span>}
      </span>
      <Ago at={action.at} now={presence.now} />
    </div>
  );
}

function RecentRow({
  action,
  presence,
}: {
  action: LockAction;
  presence: Presence;
}) {
  const t = useT();
  return (
    <ListRow
      wrap
      title={
        <span className="inline-flex items-center gap-2">
          <ActionGlyph action={action} />
          {lockActionName(action.action, t)}
        </span>
      }
      meta={lockActionHow(action, t)}
      actions={<Ago at={action.at} now={presence.now} />}
    />
  );
}
