import {
  Choices,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
  useLocale,
} from "@shelter/sdk";
import { useId, useState } from "react";
import type { Choice, Item, Part } from "./drafts";
import { ItemList } from "./ItemList";
import { FieldFrame, type PartProps, usePartFrame } from "./FieldFrame";
import {
  CHOICES_UP_TO,
  choiceText,
  formatSetting,
  isSecret,
  nameOf,
  parseNumber,
  pickedText,
  stepped,
} from "./settings";
import { useT } from "./i18n";
import { SWITCH_WORDS } from "./SettingControls";
import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { NumberControl } from "./NumberControl";

export function DraftEditor(props: PartProps) {
  const { expose, draft } = props;
  switch (draft.kind) {
    case "typed":
      if (isSecret(expose)) return <SecretPart {...props} text={draft.text} />;
      if (expose.type === "numeric")
        return <NumberPart {...props} text={draft.text} />;
      return <TextPart {...props} text={draft.text} />;
    case "picked":
      if (expose.type === "binary")
        return <SwitchPart {...props} value={draft.value} />;
      return <ChoicePart {...props} value={draft.value} />;
    case "group":
      return <NestedGroup {...props} parts={draft.parts} />;
    case "items":
      return <NestedList {...props} items={draft.items} />;
  }
}

function NestedGroup(props: PartProps & { parts: Part[] }) {
  const labelId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <NestedLabel id={labelId} label={props.label} hidden={props.item} />
      <div role="group" aria-labelledby={labelId}>
        <GroupParts {...props} />
      </div>
    </div>
  );
}

function NestedList(props: PartProps & { items: Item[] }) {
  const labelId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <NestedLabel id={labelId} label={props.label} hidden={props.item} />
      <ItemList {...props} labelId={labelId} />
    </div>
  );
}

function NestedLabel({
  id,
  label,
  hidden = false,
}: {
  id: string;
  label: string;
  hidden?: boolean;
}) {
  return (
    <span id={id} className={cn("text-sm font-medium", hidden && "sr-only")}>
      {label}
    </span>
  );
}

export function GroupParts({
  parts,
  disabled,
  onChange,
  onEnter,
}: PartProps & { parts: Part[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {parts.map((part) => (
        <DraftEditor
          key={part.property}
          expose={part.expose}
          draft={part.draft}
          label={nameOf(part.expose)}
          optional
          disabled={disabled}
          onChange={(draft) =>
            onChange({
              kind: "group",
              parts: parts.map((other) =>
                other.property === part.property ? { ...other, draft } : other,
              ),
            })
          }
          onEnter={onEnter}
        />
      ))}
    </div>
  );
}

function SwitchPart(props: PartProps & { value: Choice | null }) {
  const { expose, value, optional, disabled, onChange } = props;
  const t = useT();
  const { frame, describedBy } = usePartFrame(props);
  const { value_on: on, value_off: off } = expose;
  if (optional || on == null || off == null)
    return (
      <PickPart
        {...props}
        options={[on, off]
          .filter((choice) => choice != null)
          .map((choice) => ({ value: choice, label: pickedText(choice, t) }))}
      />
    );
  const word =
    SWITCH_WORDS.has(on) || typeof value !== "string"
      ? null
      : choiceText(value, t);
  return (
    <FieldFrame
      {...frame}
      side={
        <>
          {word !== null && (
            <span className="text-sm text-muted-foreground">{word}</span>
          )}
          <Switch
            id={frame.ids.control}
            checked={value === on}
            disabled={disabled}
            aria-describedby={describedBy}
            onCheckedChange={(checked) =>
              onChange({ kind: "picked", value: checked ? on : off })
            }
          />
        </>
      }
    />
  );
}

function ChoicePart(props: PartProps & { value: Choice | null }) {
  const t = useT();
  return (
    <PickPart
      {...props}
      options={(props.expose.values ?? []).map((choice) => ({
        value: choice,
        label: choiceText(choice, t),
      }))}
    />
  );
}

interface Option {
  value: Choice;
  label: string;
}

// The id of "Not set" among a part's options; the others go by their place.
const NONE = "none";

function PickPart(
  props: PartProps & { value: Choice | null; options: Option[] },
) {
  const { value, label, optional, disabled, onChange, options } = props;
  const t = useT();
  const { frame, describedBy } = usePartFrame(props);
  const choices = [
    ...(optional ? [{ id: NONE, label: t("settings.notSet") }] : []),
    ...options.map((option, index) => ({
      id: String(index),
      label: option.label,
    })),
  ];
  const at = options.findIndex((option) => option.value === value);
  const selected =
    at >= 0 ? String(at) : value === null && optional ? NONE : null;
  const pick = (id: string) => {
    if (id === NONE) {
      onChange({ kind: "picked", value: null });
      return;
    }
    const chosen = options[Number(id)];
    if (chosen !== undefined) onChange({ kind: "picked", value: chosen.value });
  };
  const few = choices.length <= CHOICES_UP_TO;
  return (
    <FieldFrame {...frame} labelsControl={!few}>
      {few ? (
        <Choices
          label={label}
          labelledBy={frame.ids.label}
          describedBy={describedBy}
          choices={choices}
          selected={selected}
          disabled={disabled}
          onSelect={pick}
        />
      ) : (
        <Select value={selected ?? ""} onValueChange={pick} disabled={disabled}>
          <SelectTrigger id={frame.ids.control} aria-describedby={describedBy}>
            <SelectValue
              placeholder={
                value === null
                  ? t("settings.notSet")
                  : // A value the device reports that is not among its choices.
                    choiceText(String(value), t)
              }
            />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice.id} value={choice.id}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldFrame>
  );
}

function NumberPart(props: PartProps & { text: string }) {
  const { expose, text, disabled, onChange, onEnter } = props;
  const locale = useLocale();
  const { frame, describedBy, problem } = usePartFrame(props);
  const typed = parseNumber(text);
  const set = (value: number) =>
    onChange({ kind: "typed", text: formatSetting(value, expose, locale) });
  // A part's draft is typed text, which holds a number: a named text preset has no place.
  const presets = (expose.presets ?? []).filter(
    (preset) => typeof preset.value === "number",
  );
  return (
    <FieldFrame {...frame}>
      <NumberControl
        expose={expose}
        label={props.label}
        ids={frame.ids}
        describedBy={describedBy}
        compact={props.item}
        text={text}
        shown={typed}
        slid={problem === null ? typed : null}
        invalid={problem !== null}
        disabled={disabled}
        saving={false}
        presets={presets}
        preset={presets.find((preset) => preset.value === typed)?.name ?? null}
        onText={(next) => onChange({ kind: "typed", text: next })}
        onStep={(by) =>
          set(stepped(expose, typed ?? expose.value_min ?? 0, by))
        }
        onSlide={set}
        onSlid={set}
        onPreset={(value) => {
          if (typeof value === "number") set(value);
        }}
        onEnter={onEnter}
      />
    </FieldFrame>
  );
}

function SecretPart(props: PartProps & { text: string }) {
  const { text, label, disabled, onChange, onEnter } = props;
  const t = useT();
  const { frame, describedBy, problem } = usePartFrame(props);
  const [shown, setShown] = useState(false);
  return (
    <FieldFrame {...frame}>
      {/* A field stretches its own children: the group sits in a box of its width. */}
      <div>
        <InputGroup data-disabled={disabled || undefined} className="w-44">
          <InputGroupInput
            id={frame.ids.control}
            type={shown ? "text" : "password"}
            value={text}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            aria-invalid={problem !== null || undefined}
            aria-describedby={describedBy}
            className="font-mono tracking-widest tabular-nums"
            onChange={(event) =>
              onChange({ kind: "typed", text: event.target.value })
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") onEnter();
            }}
          />
          <InputGroupAddon align="inline-end">
            <IconButton
              icon={shown ? EyeSlashIcon : EyeIcon}
              label={t("settings.showSecret", { name: label })}
              pressed={shown}
              size="sm"
              disabled={disabled}
              aria-controls={frame.ids.control}
              className="-mr-1.5 size-7"
              onClick={() => setShown(!shown)}
            />
          </InputGroupAddon>
        </InputGroup>
      </div>
    </FieldFrame>
  );
}

// A colour as Zigbee2MQTT's lights take it in text: a gradient's "#663399".
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

function TextPart(props: PartProps & { text: string }) {
  const { text, disabled, onChange, onEnter } = props;
  const { frame, describedBy, problem } = usePartFrame(props);
  return (
    <FieldFrame {...frame}>
      <InputGroup data-disabled={disabled || undefined}>
        <InputGroupInput
          id={frame.ids.control}
          value={text}
          autoComplete="off"
          disabled={disabled}
          aria-invalid={problem !== null || undefined}
          aria-describedby={describedBy}
          onChange={(event) =>
            onChange({ kind: "typed", text: event.target.value })
          }
          onKeyDown={(event) => {
            if (event.key === "Enter") onEnter();
          }}
        />
        {HEX_COLOUR.test(text.trim()) && (
          <InputGroupAddon align="inline-start">
            <span
              aria-hidden
              data-testid="swatch"
              className="size-4 rounded-sm border border-border"
              // The device's colour, not the theme's.
              style={{ backgroundColor: text.trim() }}
            />
          </InputGroupAddon>
        )}
      </InputGroup>
    </FieldFrame>
  );
}
