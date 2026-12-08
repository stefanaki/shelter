import { Place, useLocale } from "@shelter/sdk";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { zigbee, type Outcome } from "./calls";
import { FieldFrame, useFieldIds, type FrameText } from "./FieldFrame";
import { useT } from "./i18n";
import { OutcomeNote } from "./parts";
import {
  descriptionOf,
  isOption,
  limitsOf,
  nameOf,
  problemText,
  type Problem,
  type Setting,
} from "./settings";

const SAVED_MS = 2000;

export interface Save {
  outcome: Outcome;
  reason: string | null;
  save(value: unknown): void;
}

async function sent(
  id: string,
  setting: Setting,
  value: unknown,
): Promise<void> {
  const optimistic = {
    entityId: id,
    item: { key: setting.list, index: setting.index, patch: { value } },
  };
  if (isOption(setting)) {
    // Its answer's `restart_required` is Zigbee2MQTT's, for any change: the device's state
    // has it, and the form says it once.
    await zigbee.call(
      id,
      "zigbee.device.set_options",
      { options: { [setting.property]: value } },
      { optimistic },
    );
  } else {
    await zigbee.call(
      id,
      "zigbee.device.set_value",
      { property: setting.property, value },
      { optimistic },
    );
  }
}

export function useSave(id: string, setting: Setting): Save {
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const [reason, setReason] = useState<string | null>(null);
  // Only the latest save of the field says how it went.
  const latest = useRef(0);
  useEffect(() => {
    if (outcome !== "done") return;
    const timer = setTimeout(() => setOutcome("idle"), SAVED_MS);
    return () => clearTimeout(timer);
  }, [outcome]);
  const save = (value: unknown) => {
    latest.current += 1;
    const mine = latest.current;
    setOutcome("pending");
    setReason(null);
    sent(id, setting, value).then(
      () => {
        if (mine === latest.current) setOutcome("done");
      },
      (error: unknown) => {
        if (mine !== latest.current) return;
        setOutcome("failed");
        setReason(error instanceof Error ? error.message : null);
      },
    );
  };
  return { outcome, reason, save };
}

export function useSettingFrame(
  setting: Setting,
  save: Save,
  problem: Problem | null,
): FrameText {
  const t = useT();
  const locale = useLocale();
  const ids = useFieldIds();
  const limits = limitsOf(setting.expose, locale, t);
  return {
    label: nameOf(setting.expose),
    ids,
    limits,
    description: descriptionOf(setting.expose),
    error:
      problem !== null
        ? problemText(problem, limits, t)
        : save.outcome === "failed"
          ? (save.reason ?? t("settings.notSaved"))
          : null,
    labelHidden: false,
  };
}

export function SettingFrame({
  frame,
  save,
  placed,
  labelsControl = true,
  side,
  children,
}: {
  frame: FrameText;
  save: Save;
  placed: boolean;
  labelsControl?: boolean;
  side?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Place active={placed}>
      <FieldFrame
        {...frame}
        // A group named by its label, also where the detail opens at it, so the focus reads
        // out its label.
        aria-labelledby={frame.ids.label}
        note={<SaveNote save={save} />}
        labelsControl={labelsControl}
        side={side}
      >
        {children}
      </FieldFrame>
    </Place>
  );
}

export function SaveNote({ save }: { save: Save }) {
  const t = useT();
  return (
    <OutcomeNote
      outcome={save.outcome}
      pending={t("settings.saving")}
      done={t("settings.saved")}
      failed={t("settings.notSaved")}
    />
  );
}
