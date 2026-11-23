// An automation or a scene as the editor changes it, from its definition to `automation.save`.
import { useAction, useHost } from "@shelter/sdk";
import { useEffect, useState } from "react";
import type { Condition, Step, Trigger } from "./automations";
import { conditionReady, newTrigger, triggerReady } from "./triggers";
import type { SavedAutomation } from "./types.gen";

/** What `automation.save` takes, but for `automation`. `enabled` is set only for a new
 * automation: for a saved one the hub keeps it, so a switch made meanwhile stays. */
export interface Draft {
  name: string;
  triggers: Trigger[];
  conditions: Condition[];
  steps: Step[];
  enabled?: boolean;
}

export type NewKind = "scene" | "automation";

const blank = (kind: NewKind): Draft =>
  kind === "scene"
    ? { name: "", triggers: [], conditions: [], steps: [] }
    : { name: "", triggers: [newTrigger("time")], conditions: [], steps: [], enabled: true };

export interface DraftState {
  draft: Draft | null; // null while it loads
  saved: SavedAutomation | null; // as last loaded
  error: string | null;
  dirty: boolean;
  canSave: boolean;
  change(patch: Partial<Draft>): void;
  /** Saves it with the person's consent (the Save button); returns the saved entity id. */
  save(): Promise<string>;
}

/** One automation as saved; `version` loads it again when it changes. The hub's summary
 * (with the name, which it leaves out) serves as that signal: it misses an edit made
 * elsewhere past its 400 characters. */
export function useDefinition(id: string | null, version?: unknown) {
  const query = useHost((s) => s.query);
  const [definition, setDefinition] = useState<SavedAutomation | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    query("automation.definition", { automation: id })
      .then((got) => {
        if (!alive) return;
        setDefinition(got as SavedAutomation);
        setError(null);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [query, id, version]);
  return { definition, error };
}

/** The saved one to change, with `version` to load it again when it changes elsewhere (its
 * summary); or a new one of `kind`. */
export type DraftOf = { existing: string; version?: string } | { kind: NewKind };

export function useDraft(of: DraftOf): DraftState {
  const call = useAction();
  const existing = "existing" in of ? of.existing : null;
  const [saves, setSaves] = useState(0);
  const version = "existing" in of ? `${saves} ${of.version ?? ""}` : undefined;
  const { definition, error } = useDefinition(existing, version);
  const [edited, setEdited] = useState<Draft | null>("kind" in of ? blank(of.kind) : null);
  const [dirty, setDirty] = useState(false);
  const draft = edited ?? (definition && fromDefinition(definition));

  return {
    draft,
    saved: definition,
    error,
    dirty,
    canSave:
      !!draft &&
      draft.name.trim() !== "" &&
      draft.steps.length > 0 &&
      draft.triggers.every(triggerReady) &&
      (draft.triggers.length === 0 || draft.conditions.every(conditionReady)),
    change(patch) {
      if (!draft) return;
      const loaded = draft;
      setEdited((e) => ({ ...(e ?? loaded), ...patch }));
      setDirty(true);
    },
    async save() {
      if (!draft) throw new Error("not loaded");
      const { enabled, ...rest } = draft;
      const args = {
        ...rest,
        name: draft.name.trim(),
        conditions: draft.triggers.length > 0 ? draft.conditions : [], // the hub wants a trigger for them
        ...(enabled === undefined ? {} : { enabled }),
        ...(existing === null ? {} : { automation: existing }),
      };
      const result = (await call("automation.save", args, undefined, true)) as { saved: string };
      setDirty(false);
      setSaves((n) => n + 1);
      return result.saved;
    },
  };
}

const fromDefinition = ({ name, steps, triggers, conditions }: SavedAutomation): Draft => ({
  name,
  steps,
  triggers: triggers ?? [],
  conditions: conditions ?? [],
});
