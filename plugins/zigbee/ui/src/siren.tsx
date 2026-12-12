import { SirenIcon, StopIcon } from "@phosphor-icons/react";
import {
  Button,
  type CardSize,
  Choices,
  ConfirmDialog,
  type Entity,
  IconButton,
  Inline,
  Input,
  Label,
  RangeSlider,
  Section,
  Stack,
  Switch,
  Text,
  type Tone,
  cn,
  signalTone,
  stateOf,
  useNow,
} from "@shelter/sdk";
import { type ReactNode, useId, useState } from "react";
import { isOffline, usePending, zigbee } from "./calls";
import {
  DeviceFacts,
  DeviceMarks,
  type Presence,
  usePresence,
} from "./presence";
import { type Translate, useT } from "./i18n";
import type { Range, SirenState, ZigbeeSirenAlarmArgs } from "./types.gen";
import { StateLine, choiceName, useChoiceName } from "./parts";

// From this width the siren's glyph sits before its state and the button beside them.
const BESIDE_FROM_W = 3;
// From this width the button beside the state has room to name what it does.
const LABEL_FROM_W = 4;
// The countdown moves on each second.
const TICK_MS = 1000;

export function SirenCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const presence = usePresence(entity);
  const nowS = useNow(TICK_MS).getTime() / 1000;
  const control = useSirenControl(entity, nowS);
  const v = stateOf<SirenState>(entity);
  if (!v) return null;
  const beside = size.w >= BESIDE_FROM_W;
  const sounding = isSounding(v, nowS);
  const alarm = defaultAlarm(v);
  const button = (
    <SirenButton
      control={control}
      sounding={sounding}
      alarm={alarm}
      labelled={size.w >= LABEL_FROM_W}
    />
  );
  return (
    <Stack gap={3} grow>
      <Inline justify="between" align="start" gap={2}>
        <SirenHeadline
          sounding={sounding}
          glyph={beside}
          line={presence.away ?? sirenLine(v, alarm, nowS, t)}
          pending={control.pending}
          presence={presence}
        />
        {beside && button}
      </Inline>
      {!beside && button}
      {control.dialog}
    </Stack>
  );
}

export function SirenDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const nowS = useNow(TICK_MS).getTime() / 1000;
  const control = useSirenControl(entity, nowS);
  const v = stateOf<SirenState>(entity);
  const [draft, setDraft] = useState<AlarmDraft | null>(null);
  if (!v) return null;
  const sounding = isSounding(v, nowS);
  const chosen = draft ?? startOf(v);
  const ready = parsedSeconds(chosen.secondsText, v) !== null;
  return (
    <Stack gap={6}>
      <Inline justify="between" align="start" gap={3}>
        <SirenHeadline
          sounding={sounding}
          glyph
          line={presence.away ?? (sounding ? endsText(v, nowS, t) : "")}
          pending={control.pending}
          presence={null}
        />
        {/* Offered while quiet too: the time it sounds until is not kept over a restart,
            nor known for an alarm sounded outside Shelter. */}
        <Button
          variant={sounding ? "default" : "outline"}
          disabled={control.disabled}
          onClick={control.stop}
        >
          <StopIcon aria-hidden />
          {t("firmware.abort")}
        </Button>
      </Inline>
      <Section title={t("siren.alarm")}>
        <AlarmForm
          entity={entity}
          v={v}
          draft={chosen}
          disabled={control.disabled}
          onChange={setDraft}
        />
        <Inline>
          <Button
            variant="destructive"
            disabled={control.disabled || !ready}
            onClick={() => control.ask(chosen.alarm)}
          >
            <SirenIcon aria-hidden />
            {t("siren.soundAlarm")}
          </Button>
        </Inline>
      </Section>
      <DeviceFacts presence={presence} />
      {control.dialog}
    </Stack>
  );
}

export function sirenTone(entity: Entity): Tone | null {
  const v = stateOf<SirenState>(entity);
  if (!v || isOffline(entity) || !isSounding(v, Date.now() / 1000)) return null;
  return signalTone("alarm");
}

function startOf(v: SirenState): AlarmDraft {
  const alarm = defaultAlarm(v);
  return { alarm, secondsText: String(alarm.seconds) };
}

function endsText(v: SirenState, nowS: number, t: Translate): string {
  return t("siren.endsIn", { time: clockText((v.alarm_until ?? nowS) - nowS) });
}

function sirenLine(
  v: SirenState,
  alarm: Alarm,
  nowS: number,
  t: Translate,
): string {
  return isSounding(v, nowS) ? endsText(v, nowS, t) : alarmSummary(alarm, t);
}

interface SirenControl {
  pending: boolean;
  disabled: boolean;
  ask(alarm: Alarm): void;
  stop(): void;
  dialog: ReactNode;
}

function useSirenControl(entity: Entity, nowS: number): SirenControl {
  const t = useT();
  const { pending, run } = usePending();
  const [asking, setAsking] = useState(false);
  // The last alarm asked for stays while the dialog closes, so the dialog never lacks one.
  const [alarm, setAlarm] = useState<Alarm | null>(null);
  const ask = (next: Alarm) => {
    setAlarm(next);
    setAsking(true);
  };
  const stop = () =>
    run(
      zigbee.call(
        entity.id,
        "zigbee.siren.stop",
        {},
        { optimistic: { entityId: entity.id, patch: { alarm_until: null } } },
      ),
    );
  const dialog = alarm !== null && (
    <ConfirmDialog
      open={asking}
      onOpenChange={setAsking}
      title={t("siren.confirmTitle", { name: entity.name })}
      description={t("siren.confirmText", { alarm: alarmSummary(alarm, t) })}
      operations={zigbee}
      target={entity.id}
      op="zigbee.siren.alarm"
      args={alarmArgs(alarm)}
      optimistic={{
        entityId: entity.id,
        patch: { alarm_until: nowS + alarm.seconds },
      }}
      confirmText={t("siren.sound")}
      destructive
    />
  );
  return {
    pending,
    disabled: isOffline(entity),
    ask,
    stop,
    dialog,
  };
}

function SirenButton({
  control,
  sounding,
  alarm,
  labelled,
}: {
  control: SirenControl;
  sounding: boolean;
  alarm: Alarm;
  labelled: boolean;
}) {
  const t = useT();
  if (sounding)
    return (
      // Outline in a card: a dialog's main action is the only solid one (U29).
      <Button
        variant="outline"
        size="sm"
        className="shrink-0"
        disabled={control.disabled}
        onClick={control.stop}
      >
        <StopIcon aria-hidden />
        {t("firmware.abort")}
      </Button>
    );
  if (!labelled)
    return (
      <IconButton
        icon={SirenIcon}
        label={t("siren.sound")}
        variant="outline"
        disabled={control.disabled}
        onClick={() => control.ask(alarm)}
      />
    );
  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0"
      disabled={control.disabled}
      onClick={() => control.ask(alarm)}
    >
      <SirenIcon aria-hidden />
      {t("siren.sound")}
    </Button>
  );
}

const PREFERRED_LEVEL = "medium";
const DUTY_CYCLE = 5;
const SECONDS = 60;
const DURATION_PRESETS = [30, 60, 180, 300, 600];

export interface Alarm {
  mode: string | null;
  level: string | null;
  strobe: boolean | null;
  strobeLevel: string | null;
  dutyCycle: number | null;
  seconds: number;
}

function isSounding(v: SirenState, nowS: number): boolean {
  return v.alarm_until != null && v.alarm_until > nowS;
}

function clamp(value: number, range: Range): number {
  return Math.min(range.max, Math.max(range.min, value));
}

function preferred(choices: string[]): string | null {
  return choices.includes(PREFERRED_LEVEL)
    ? PREFERRED_LEVEL
    : (choices[0] ?? null);
}

function defaultAlarm(v: SirenState): Alarm {
  const range = v.strobe_duty_cycle_range;
  return {
    mode: v.modes[0] ?? null,
    level: preferred(v.levels),
    strobe: v.features.strobe ? true : null,
    strobeLevel: preferred(v.strobe_levels),
    dutyCycle: range ? clamp(DUTY_CYCLE, range) : null,
    seconds: clamp(SECONDS, v.seconds_range),
  };
}

function alarmArgs(a: Alarm): ZigbeeSirenAlarmArgs {
  const args: ZigbeeSirenAlarmArgs = { seconds: a.seconds };
  if (a.mode !== null) args.mode = a.mode;
  if (a.level !== null) args.level = a.level;
  if (a.strobe !== null) args.strobe = a.strobe;
  if (a.strobe === true && a.strobeLevel !== null)
    args.strobe_level = a.strobeLevel;
  if (a.strobe === true && a.dutyCycle !== null)
    args.strobe_duty_cycle = a.dutyCycle;
  return args;
}

function durationText(seconds: number, t: Translate): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return t("siren.seconds", { n: rest });
  if (rest === 0) return t("siren.minutes", { n: minutes });
  return t("siren.minutesSeconds", { m: minutes, s: rest });
}

function alarmSummary(a: Alarm, t: Translate): string {
  return [
    a.mode === null ? null : choiceName("sirenMode", a.mode, t),
    a.level === null ? null : choiceName("sirenLevel", a.level, t),
    a.strobe === true ? t("siren.strobe") : null,
    durationText(a.seconds, t),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  if (hours === 0) return `${minutes}:${rest}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
}

function SirenHeadline({
  sounding,
  glyph,
  line,
  pending,
  presence,
}: {
  sounding: boolean;
  glyph: boolean;
  line: string;
  pending: boolean;
  presence: Presence | null;
}) {
  const t = useT();
  return (
    <Stack gap={1.5} className="min-w-0">
      <Inline gap={2} className="min-w-0">
        {glyph && <SirenGlyph sounding={sounding} />}
        <Text
          role="hero"
          truncate
          className={sounding ? "text-destructive" : undefined}
        >
          {t(sounding ? "siren.sounding" : "siren.quiet")}
        </Text>
      </Inline>
      <StateLine
        // The row keeps its line's place while it says nothing, so the marks stay at its end.
        line={
          <>
            {sounding && !glyph && <Pulse />}
            {line !== "" && (
              <Text role="meta" truncate className="tabular-nums">
                {line}
              </Text>
            )}
          </>
        }
        pending={pending}
        marks={presence && <DeviceMarks presence={presence} />}
        marksAtEnd
      />
    </Stack>
  );
}

function SirenGlyph({ sounding }: { sounding: boolean }) {
  return (
    <span className="relative inline-flex size-7 shrink-0 items-center justify-center">
      {sounding && (
        <span
          aria-hidden
          className="absolute -inset-1 rounded-full bg-destructive/20 motion-safe:animate-ping"
        />
      )}
      <SirenIcon
        aria-hidden
        weight={sounding ? "fill" : "regular"}
        className={cn(
          "relative size-7",
          sounding ? "text-destructive" : "text-muted-foreground",
        )}
      />
    </span>
  );
}

function Pulse() {
  return (
    <span aria-hidden className="relative flex size-2 shrink-0">
      <span className="absolute inset-0 rounded-full bg-destructive/60 motion-safe:animate-ping" />
      <span className="relative size-2 rounded-full bg-destructive" />
    </span>
  );
}

interface AlarmDraft {
  alarm: Alarm;
  secondsText: string;
}

function parsedSeconds(text: string, v: SirenState): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const seconds = Number(text);
  const { min, max } = v.seconds_range;
  return seconds >= min && seconds <= max ? seconds : null;
}

function AlarmForm({
  entity,
  v,
  draft,
  disabled,
  onChange,
}: {
  entity: Entity;
  v: SirenState;
  draft: AlarmDraft;
  disabled: boolean;
  onChange(draft: AlarmDraft): void;
}) {
  const t = useT();
  const modeName = useChoiceName("sirenMode");
  const levelName = useChoiceName("sirenLevel");
  const strobeId = useId();
  const unitId = useId();
  const rangeId = useId();
  const { alarm, secondsText } = draft;
  const set = (change: Partial<Alarm>) =>
    onChange({ ...draft, alarm: { ...alarm, ...change } });
  const setSeconds = (text: string) => {
    const seconds = parsedSeconds(text, v);
    onChange({
      secondsText: text,
      alarm: seconds === null ? alarm : { ...alarm, seconds },
    });
  };
  const { min, max } = v.seconds_range;
  const invalid = parsedSeconds(secondsText, v) === null;
  const presets = DURATION_PRESETS.filter((s) => s >= min && s <= max);
  const capped = v.max_duration === max;
  const flashes = alarm.strobe === true;
  return (
    <Stack gap={4}>
      {v.modes.length > 1 && (
        <Labelled label={t("devices.colType")}>
          {(id) => (
            <Choices
              label={t("devices.colType")}
              labelledBy={id}
              choices={v.modes.map((mode) => ({
                id: mode,
                label: modeName(mode),
              }))}
              selected={alarm.mode}
              disabled={disabled}
              onSelect={(mode) => set({ mode })}
            />
          )}
        </Labelled>
      )}
      {v.levels.length > 0 && (
        <Labelled label={t("siren.level")}>
          {(id) => (
            <Choices
              label={t("siren.level")}
              labelledBy={id}
              choices={v.levels.map((level) => ({
                id: level,
                label: levelName(level),
              }))}
              selected={alarm.level}
              disabled={disabled}
              onSelect={(level) => set({ level })}
            />
          )}
        </Labelled>
      )}
      {v.features.strobe && (
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={strobeId}>{t("siren.strobe")}</Label>
          <Switch
            id={strobeId}
            checked={flashes}
            disabled={disabled}
            onCheckedChange={(strobe) => set({ strobe })}
          />
        </div>
      )}
      {flashes && v.strobe_levels.length > 0 && (
        <Labelled label={t("siren.strobeLevel")}>
          {(id) => (
            <Choices
              label={t("siren.strobeLevel")}
              labelledBy={id}
              choices={v.strobe_levels.map((level) => ({
                id: level,
                label: levelName(level),
              }))}
              selected={alarm.strobeLevel}
              disabled={disabled}
              onSelect={(strobeLevel) => set({ strobeLevel })}
            />
          )}
        </Labelled>
      )}
      {flashes && v.strobe_duty_cycle_range && (
        <RangeSlider
          entity={entity}
          range="strobe_duty_cycle_range"
          label={t("siren.dutyCycle")}
          value={alarm.dutyCycle}
          // Zigbee counts a flash's share of the cycle in tenths.
          format={(tenths) => `${tenths * 10}%`}
          disabled={disabled}
          onCommit={(dutyCycle) => set({ dutyCycle })}
        />
      )}
      <Labelled label={t("siren.duration")}>
        {(id) => (
          <>
            {presets.length > 0 && (
              <Choices
                label={t("siren.duration")}
                labelledBy={id}
                choices={presets.map((seconds) => ({
                  id: String(seconds),
                  label: durationText(seconds, t),
                }))}
                selected={invalid ? null : String(alarm.seconds)}
                disabled={disabled}
                onSelect={setSeconds}
              />
            )}
            <div className="flex items-center gap-2">
              <Input
                type="text"
                inputMode="numeric"
                value={secondsText}
                disabled={disabled}
                aria-labelledby={`${id} ${unitId}`}
                aria-invalid={invalid}
                aria-describedby={rangeId}
                className="w-28 font-mono tabular-nums"
                onChange={(e) => setSeconds(e.target.value)}
              />
              <span id={unitId} className="text-sm text-muted-foreground">
                {t("siren.secondsUnit")}
              </span>
            </div>
            <p
              id={rangeId}
              className={cn(
                "text-xs",
                invalid ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {t(capped ? "siren.durationCapped" : "siren.durationRange", {
                min,
                max,
              })}
            </p>
          </>
        )}
      </Labelled>
    </Stack>
  );
}

function Labelled({
  label,
  children,
}: {
  label: string;
  children(id: string): ReactNode;
}) {
  const id = useId();
  return (
    <Stack gap={1.5}>
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      {children(id)}
    </Stack>
  );
}
