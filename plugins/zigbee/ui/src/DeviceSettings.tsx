import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretRightIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FOCUS_RING,
  FieldGroup,
  List,
  type Locale,
  Text,
  cn,
  useDialogEscape,
  useLocale,
  useOpenPage,
} from "@shelter/sdk";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type MessageKey, type Translate, useT } from "./i18n";
import { DraftSetting } from "./DraftSetting";
import { FactRow } from "./parts";
import { Notice } from "./surfaces";
import { PAIRING_PAGE } from "./pairing";
import { RESTART_PLACE } from "./RestartCard";
import {
  BinarySetting,
  EnumSetting,
  type SettingProps,
  TextSetting,
} from "./SettingControls";
import {
  type Problem,
  SECTIONS,
  type SectionId,
  type Setting,
  checkNumber,
  choiceText,
  formatSetting,
  isObject,
  isOption,
  isSecret,
  nameOf,
  parseNumber,
  partsOf,
  settingsOf,
  stepped,
} from "./settings";
import type { DeviceState, Expose } from "./types.gen";
import { NumberControl } from "./NumberControl";
import { describedBy } from "./FieldFrame";
import { SettingFrame, useSave, useSettingFrame } from "./SettingField";

const TITLE: Record<SectionId, MessageKey> = {
  settings: "settings.title",
  controls: "settings.controls",
  options: "options.title",
  readings: "sensor.readings",
  diagnostics: "settings.diagnostics",
};

function Control(props: SettingProps) {
  switch (props.setting.expose.type) {
    case "composite":
    case "list":
      return <DraftSetting {...props} />;
    case "numeric":
      return <NumberSetting {...props} />;
    case "binary":
      return <BinarySetting {...props} />;
    case "enum":
      return <EnumSetting {...props} />;
    default:
      return <TextSetting {...props} />;
  }
}

export function DeviceSettings({
  id,
  v,
  owner,
  offline,
  at,
}: {
  id: string;
  v: DeviceState;
  owner: boolean;
  offline: boolean;
  at: string | null;
}) {
  const t = useT();
  const sections = settingsOf(v);
  const editable = (setting: Setting) => owner && setting.settable;
  // Said once, in the first section that has a control.
  const noteIn = offline
    ? SECTIONS.find((section) => sections[section].some(editable))
    : undefined;
  return (
    <>
      {SECTIONS.map((section) => {
        const settings = sections[section];
        if (settings.length === 0) return null;
        const fields = settings.filter(editable);
        const values = settings.filter((setting) => !editable(setting));
        return (
          <Fold
            key={section}
            title={t(TITLE[section])}
            count={settings.length}
            open={section !== "diagnostics"}
          >
            {section === "options" && (
              <OptionsIntro
                owner={owner}
                restartRequired={v.restart_required}
              />
            )}
            {noteIn === section && (
              <p className="flex items-center gap-2 text-sm text-warning">
                <WarningCircleIcon aria-hidden className="size-4 shrink-0" />
                {t("settings.unavailable")}
              </p>
            )}
            {fields.length > 0 && (
              <FieldGroup>
                {fields.map((setting) => (
                  <Control
                    key={`${setting.list}-${setting.index}`}
                    id={id}
                    setting={setting}
                    disabled={offline}
                    // A place is a value of the device's own.
                    placed={!isOption(setting) && setting.property === at}
                  />
                ))}
              </FieldGroup>
            )}
            {values.length > 0 && (
              <Values label={t(TITLE[section])} settings={values} />
            )}
          </Fold>
        );
      })}
    </>
  );
}

function OptionsIntro({
  owner,
  restartRequired,
}: {
  owner: boolean;
  restartRequired: boolean;
}) {
  const t = useT();
  const openPage = useOpenPage();
  return (
    <>
      <Text role="muted">
        {owner
          ? `${t("options.about")} ${t("options.defaults")}`
          : t("options.about")}
      </Text>
      {owner && restartRequired && (
        <Notice
          tone="info"
          icon={ArrowsClockwiseIcon}
          title={t("options.restartTitle")}
          action={
            <Button
              variant="outline"
              size="sm"
              className="max-w-full"
              onClick={() => openPage(PAIRING_PAGE, [RESTART_PLACE])}
            >
              <span className="truncate">{t("restart.open")}</span>
              <CaretRightIcon aria-hidden />
            </Button>
          }
        >
          {t("options.restartText")}
        </Notice>
      )}
    </>
  );
}

function Values({ label, settings }: { label: string; settings: Setting[] }) {
  const t = useT();
  const locale = useLocale();
  return (
    <List label={label}>
      {settings.map((setting) => (
        <FactRow
          key={`${setting.list}-${setting.index}`}
          label={nameOf(setting.expose)}
          value={valueText(setting, locale, t)}
        />
      ))}
    </List>
  );
}

function Fold({
  title,
  count,
  open: openAtFirst,
  children,
}: {
  title: string;
  count: number;
  open: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(openAtFirst);
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section aria-label={title} className="flex min-w-0 flex-col gap-4">
        <h2 className="text-base font-medium">
          <CollapsibleTrigger
            className={cn(
              "flex w-full min-w-0 items-center gap-2 rounded-sm text-left",
              FOCUS_RING,
            )}
          >
            <span className="min-w-0 flex-1 truncate">{title}</span>
            {!open && (
              <span className="text-sm font-normal text-muted-foreground">
                {t("settings.count", { count })}
              </span>
            )}
            <CaretDownIcon
              aria-hidden
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="flex min-w-0 flex-col gap-6">
          {children}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

function valueText(setting: Setting, locale: Locale, t: Translate): string {
  if (isOption(setting) && setting.value == null) return t("settings.default");
  return exposedText(setting.expose, setting.value, locale, t);
}

// A PIN shows as this many dots, whatever its length.
const MASK = "••••";

function exposedText(
  expose: Expose,
  value: unknown,
  locale: Locale,
  t: Translate,
): string {
  if (value == null || value === "") return "—";
  if (isSecret(expose)) return MASK;
  if (expose.type === "composite" && isObject(value)) {
    const parts = partsOf(expose)
      .filter((part) => value[part.property ?? ""] != null)
      .map(
        (part) =>
          `${nameOf(part)}: ${exposedText(part, value[part.property ?? ""], locale, t)}`,
      );
    return parts.length > 0 ? parts.join(" · ") : "—";
  }
  if (expose.type === "list" && Array.isArray(value)) {
    const item = expose.item_type;
    if (value.length === 0) return t("settings.noItems");
    if (item == null || item.type === "composite" || item.type === "list")
      return t("settings.itemCount", { count: value.length });
    return value.map((each) => exposedText(item, each, locale, t)).join(", ");
  }
  if (typeof value === "number") {
    const preset = (expose.presets ?? []).find((p) => p.value === value);
    if (preset) return choiceText(preset.name, t);
    const n = formatSetting(value, expose, locale);
    return expose.unit ? `${n} ${expose.unit}` : n;
  }
  if (typeof value === "boolean")
    return t(value ? "settings.yes" : "settings.no");
  if (typeof value === "string")
    return expose.type === "text" ? value : choiceText(value, t);
  return JSON.stringify(value);
}

export const SAVE_AFTER_MS = 800;

function NumberSetting({ id, setting, disabled, placed }: SettingProps) {
  const t = useT();
  const save = useSave(id, setting);
  const { expose } = setting;
  // Null while the input shows the device's value.
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What the steps wait to save, also when the view closes first.
  const queued = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      queued.current?.();
    },
    [],
  );
  const locale = useLocale();
  const format = (value: number) => formatSetting(value, expose, locale);
  const current = typeof setting.value === "number" ? setting.value : null;
  const typed = draft === null ? null : parseNumber(draft);
  // An option's empty input puts back Zigbee2MQTT's default.
  const cleared = isOption(setting) && draft !== null && draft.trim() === "";
  const problem: Problem | null =
    draft === null || cleared
      ? null
      : typed === null
        ? { key: "settings.number" }
        : checkNumber(expose, typed);
  const frame = useSettingFrame(setting, save, problem);

  const cancelSteps = () => {
    clearTimeout(timer.current);
    queued.current = null;
  };
  const send = (value: number | null) => {
    cancelSteps();
    setDraft(null);
    if (value !== current) save.save(value);
  };
  const commit = () => {
    if (cleared) {
      send(null);
      return;
    }
    if (draft === null || typed === null || problem !== null) return;
    send(typed);
  };
  const step = (by: 1 | -1) => {
    const from = typed ?? current ?? expose.value_min ?? 0;
    const next = stepped(expose, from, by);
    setDraft(format(next));
    clearTimeout(timer.current);
    queued.current = () => {
      queued.current = null;
      if (next !== current) save.save(next);
    };
    timer.current = setTimeout(() => {
      setDraft(null);
      queued.current?.();
    }, SAVE_AFTER_MS);
  };
  useDialogEscape(
    draft !== null
      ? () => {
          cancelSteps();
          setDraft(null);
        }
      : null,
  );

  const shown = typed ?? current;
  const presets = setting.expose.presets ?? [];
  return (
    <SettingFrame frame={frame} save={save} placed={placed}>
      <NumberControl
        expose={expose}
        label={frame.label}
        ids={frame.ids}
        describedBy={describedBy(frame)}
        text={draft ?? (current === null ? "" : format(current))}
        placeholder={
          current !== null
            ? undefined
            : isOption(setting)
              ? t("settings.default")
              : "—"
        }
        shown={shown}
        // A value the device would refuse leaves the slider where it was.
        slid={problem === null ? shown : current}
        invalid={problem !== null}
        disabled={disabled}
        saving={save.outcome === "pending"}
        presets={presets}
        preset={
          presets.find((preset) => preset.value === setting.value)?.name ?? null
        }
        onText={(text) => {
          cancelSteps();
          setDraft(text);
        }}
        onStep={step}
        onSlide={(value) => setDraft(format(value))}
        onSlid={send}
        onPreset={(value) => {
          if (value === setting.value) return;
          cancelSteps();
          setDraft(null);
          save.save(value);
        }}
        onBlur={commit}
        onEnter={commit}
      />
    </SettingFrame>
  );
}
