import { Choices, Input, Switch, useDialogEscape } from "@shelter/sdk";
import { useState, type KeyboardEvent } from "react";
import { useT } from "./i18n";
import { describedBy } from "./FieldFrame";
import { SettingFrame, useSave, useSettingFrame } from "./SettingField";
import { choiceText, isOption, pickedText, type Setting } from "./settings";

export interface SettingProps {
  id: string;
  setting: Setting;
  disabled: boolean;
  placed: boolean;
}

// Words a switch says itself.
export const SWITCH_WORDS = new Set<unknown>([true, false, "ON", "OFF"]);

export function BinarySetting(props: SettingProps) {
  if (isOption(props.setting)) return <PickSetting {...props} />;
  return <SwitchSetting {...props} />;
}

function SwitchSetting({ id, setting, disabled, placed }: SettingProps) {
  const t = useT();
  const save = useSave(id, setting);
  const frame = useSettingFrame(setting, save, null);
  const { value_on: on, value_off: off } = setting.expose;
  const word =
    setting.value == null
      ? t("state.unknown")
      : SWITCH_WORDS.has(on) || typeof setting.value !== "string"
        ? null
        : choiceText(setting.value, t);
  return (
    <SettingFrame
      frame={frame}
      save={save}
      placed={placed}
      side={
        <>
          {word !== null && (
            <span className="text-sm text-muted-foreground">{word}</span>
          )}
          <Switch
            id={frame.ids.control}
            checked={setting.value === on}
            disabled={disabled}
            aria-describedby={describedBy(frame)}
            onCheckedChange={(checked) => save.save(checked ? on : off)}
          />
        </>
      }
    />
  );
}

export function EnumSetting(props: SettingProps) {
  return <PickSetting {...props} />;
}

// The id of an option's Default among its choices; the others go by their place.
const DEFAULT = "default";
// The id of a value the device reports that is not among its choices: shown, not pickable.
const REPORTED = "reported";

function PickSetting({ id, setting, disabled, placed }: SettingProps) {
  const t = useT();
  const save = useSave(id, setting);
  const frame = useSettingFrame(setting, save, null);
  const { expose } = setting;
  const values =
    expose.type === "binary"
      ? [expose.value_on, expose.value_off].filter((value) => value != null)
      : (expose.values ?? []);
  const option = isOption(setting);
  const choices: { id: string; label: string; disabled?: boolean }[] = [
    ...(option ? [{ id: DEFAULT, label: t("settings.default") }] : []),
    ...values.map((value, index) => ({
      id: String(index),
      label: pickedText(value, t),
    })),
  ];
  const at = values.findIndex((choice) => choice === setting.value);
  const stray = at < 0 && setting.value != null;
  if (stray)
    choices.push({
      id: REPORTED,
      label: choiceText(String(setting.value), t),
      disabled: true,
    });
  const selected =
    at >= 0
      ? String(at)
      : stray
        ? REPORTED
        : option && setting.value == null
          ? DEFAULT
          : null;
  const pick = (choice: string) => {
    if (choice === selected) return;
    if (choice === DEFAULT) {
      save.save(null);
      return;
    }
    const value = values[Number(choice)];
    if (value !== undefined) save.save(value);
  };
  return (
    <SettingFrame
      frame={frame}
      save={save}
      placed={placed}
      labelsControl={false}
    >
      <Choices
        label={frame.label}
        labelledBy={frame.ids.label}
        describedBy={describedBy(frame)}
        choices={choices}
        selected={selected}
        disabled={disabled}
        onSelect={pick}
      />
    </SettingFrame>
  );
}

export function TextSetting({ id, setting, disabled, placed }: SettingProps) {
  const t = useT();
  const save = useSave(id, setting);
  const frame = useSettingFrame(setting, save, null);
  // Null while the input shows the device's value.
  const [draft, setDraft] = useState<string | null>(null);
  const current = typeof setting.value === "string" ? setting.value : "";
  const option = isOption(setting);
  useDialogEscape(draft !== null ? () => setDraft(null) : null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const value = option && draft === "" ? null : draft;
    if (value !== (setting.value ?? null)) save.save(value);
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") commit();
  };
  return (
    <SettingFrame frame={frame} save={save} placed={placed}>
      <Input
        id={frame.ids.control}
        value={draft ?? current}
        placeholder={
          setting.value != null
            ? undefined
            : t(option ? "settings.default" : "state.unknown")
        }
        disabled={disabled}
        readOnly={save.outcome === "pending"}
        autoComplete="off"
        aria-describedby={describedBy(frame)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={keyDown}
      />
    </SettingFrame>
  );
}
