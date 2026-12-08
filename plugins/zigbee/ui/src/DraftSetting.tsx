import {
  Button,
  FieldError,
  Place,
  sameValue,
  useDialogEscape,
  useLocale,
} from "@shelter/sdk";
import { useEffect, useRef, useState } from "react";
import { GroupParts } from "./DraftEditor";
import { draftOf, readDraft, type Draft } from "./drafts";
import { Help, helpText, useFieldIds, type FieldIds } from "./FieldFrame";
import { useT } from "./i18n";
import { ItemList } from "./ItemList";
import type { SettingProps } from "./SettingControls";
import { SaveNote, useSave } from "./SettingField";
import {
  descriptionOf,
  isObject,
  isOption,
  limitsOf,
  nameOf,
} from "./settings";

export function DraftSetting({ id, setting, disabled, placed }: SettingProps) {
  const t = useT();
  const locale = useLocale();
  const ids = useFieldIds();
  const save = useSave(id, setting);
  const heading = useRef<HTMLHeadingElement>(null);
  const group = useRef<HTMLDivElement>(null);
  // Escape put the value back: once it shows, the focus may have gone with what went (an
  // added item, Save), and it lands on the heading, as Cancel's does.
  const escaped = useRef(false);
  useEffect(() => {
    if (!escaped.current) return;
    escaped.current = false;
    if (!group.current?.contains(document.activeElement))
      heading.current?.focus();
  });
  const { expose } = setting;
  // Null while the fields show the device's value.
  const [draft, setDraft] = useState<Draft | null>(null);
  const stored = draftOf(expose, setting.value, locale);
  const shown = draft ?? stored;
  const read = readDraft(expose, shown, false);
  const before = readDraft(expose, stored, false);
  const changed =
    draft !== null &&
    !(read.ok && before.ok && sameValue(read.value, before.value));
  // The fields take no change while the device is unavailable, or while their save runs.
  const locked = disabled || save.outcome === "pending";
  // Save and Cancel go once pressed, and the fields lock as the save runs: the heading
  // keeps the focus in the group.
  const cancel = () => {
    setDraft(null);
    heading.current?.focus();
  };
  useDialogEscape(
    changed
      ? () => {
          // Only a focus in the group is its to move.
          escaped.current =
            group.current?.contains(document.activeElement) ?? false;
          setDraft(null);
        }
      : null,
  );
  const submit = () => {
    if (!changed || !read.ok || locked) return;
    setDraft(null);
    save.save(isOption(setting) ? optionValue(read.value) : read.value);
    heading.current?.focus();
  };
  const label = nameOf(expose);
  const help = {
    limits: limitsOf(expose, locale, t),
    description:
      [
        descriptionOf(expose),
        expose.type === "composite" ? t("settings.emptyClears") : null,
      ]
        .filter((part) => part !== null)
        .join(" ") || null,
  };
  const editor = {
    expose,
    label,
    optional: false,
    disabled: locked,
    onChange: setDraft,
    onEnter: submit,
  };
  return (
    <Place active={placed}>
      <div
        ref={group}
        role="group"
        aria-labelledby={ids.label}
        aria-describedby={linesOf(ids, help, save.outcome === "failed")}
        className="flex min-w-0 flex-col gap-3"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h3
            id={ids.label}
            ref={heading}
            tabIndex={-1}
            className="min-w-0 text-sm font-semibold outline-none"
          >
            {label}
          </h3>
          <SaveNote save={save} />
        </div>
        <Help id={ids.line} {...help} />
        <div className="flex min-w-0 flex-col gap-5 border-l-2 border-border pl-4">
          {shown.kind === "group" && (
            <GroupParts {...editor} draft={shown} parts={shown.parts} />
          )}
          {shown.kind === "items" && (
            <ItemList
              {...editor}
              draft={shown}
              items={shown.items}
              labelId={ids.label}
            />
          )}
        </div>
        {save.outcome === "failed" && (
          <FieldError id={errorId(ids)}>
            {save.reason ?? t("settings.notSaved")}
          </FieldError>
        )}
        {changed && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!read.ok || locked}
              onClick={submit}
            >
              {t("rename.save")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              {t("firmware.unschedule")}
            </Button>
          </div>
        )}
      </div>
    </Place>
  );
}

const errorId = (ids: FieldIds) => `${ids.line}-error`;

function optionValue(value: unknown): unknown {
  if (isObject(value) && Object.values(value).every((part) => part === null))
    return null;
  if (Array.isArray(value) && value.length === 0) return null;
  return value;
}

function linesOf(
  ids: FieldIds,
  help: { limits: string | null; description: string | null },
  failed: boolean,
): string | undefined {
  const lines: string[] = [];
  if (helpText(help.limits, help.description) !== null) lines.push(ids.line);
  if (failed) lines.push(errorId(ids));
  return lines.length === 0 ? undefined : lines.join(" ");
}
