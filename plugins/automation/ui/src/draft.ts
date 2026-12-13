import { useEffect, useState } from "react";
import {
  automation,
  type Condition,
  type Step,
  type Trigger,
} from "./automations";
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
    : {
        name: "",
        triggers: [newTrigger("time")],
        conditions: [],
        steps: [],
        enabled: true,
      };

/** What a draft lacks before it can be saved, in the order a person fills it in. */
export type Missing = "name" | "trigger" | "condition" | "steps";

/** What `draft` lacks; none when it can be saved. */
export function missingOf(draft: Draft): Missing[] {
  const missing: Missing[] = [];
  if (draft.name.trim() === "") missing.push("name");
  if (!draft.triggers.every(triggerReady)) missing.push("trigger");
  if (draft.triggers.length > 0 && !draft.conditions.every(conditionReady))
    missing.push("condition");
  if (draft.steps.length === 0) missing.push("steps");
  return missing;
}

export interface DraftState {
  draft: Draft | null; // null while it loads
  saved: SavedAutomation | null; // as last loaded
  error: string | null;
  dirty: boolean;
  /** What it lacks before it can be saved: Save is disabled and says so. */
  missing: Missing[];
  canSave: boolean;
  change(patch: Partial<Draft>): void;
  save(): Promise<string>;
}

/** One automation as saved; `version` loads it again when it changes. The hub's summary
 * (with the name, which it leaves out) serves as that signal: it misses an edit made
 * elsewhere past its 400 characters. */
export function useDefinition(id: string | null, version?: unknown) {
  const [definition, setDefinition] = useState<SavedAutomation | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    automation
      .query(id, "automation.automation.definition", {})
      .then((got) => {
        if (!alive) return;
        setDefinition(got);
        setError(null);
      })
      .catch(
        (err: unknown) =>
          alive && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      alive = false;
    };
  }, [id, version]);
  return { definition, error };
}

/** The saved one to change, with `version` to load it again when it changes elsewhere (its
 * summary); or a new one of `kind`. Either is saved through `connection`. */
type DraftOf = { connection: string } & (
  { existing: string; version?: string } | { kind: NewKind }
);

const nonEmpty = <T>(items: T[]): items is [T, ...T[]] => items.length > 0;

export function useDraft(of: DraftOf): DraftState {
  const existing = "existing" in of ? of.existing : null;
  const [saves, setSaves] = useState(0);
  const version = "existing" in of ? `${saves} ${of.version ?? ""}` : undefined;
  const { definition, error } = useDefinition(existing, version);
  const [edited, setEdited] = useState<Draft | null>(
    "kind" in of ? blank(of.kind) : null,
  );
  const [dirty, setDirty] = useState(false);
  const draft = edited ?? (definition && fromDefinition(definition));
  const missing = draft ? missingOf(draft) : [];

  return {
    draft,
    saved: definition,
    error,
    dirty,
    missing,
    canSave: !!draft && missing.length === 0,
    change(patch) {
      if (!draft) return;
      const loaded = draft;
      setEdited((e) => ({ ...(e ?? loaded), ...patch }));
      setDirty(true);
    },
    async save() {
      if (!draft) throw new Error("not loaded");
      const { enabled, steps, ...rest } = draft;
      if (!nonEmpty(steps)) throw new Error("no steps");
      const args = {
        ...rest,
        name: draft.name.trim(),
        conditions: draft.triggers.length > 0 ? draft.conditions : [], // the hub wants a trigger for them
        steps,
        ...(enabled === undefined ? {} : { enabled }),
        ...(existing === null ? {} : { automation: existing }),
      };
      const saved = await automation.call(
        of.connection,
        "automation.save",
        args,
        { confirmed: true },
      );
      setDirty(false);
      setSaves((n) => n + 1);
      return saved;
    },
  };
}

const fromDefinition = ({
  name,
  steps,
  triggers,
  conditions,
}: SavedAutomation): Draft => ({
  name,
  steps,
  triggers: triggers ?? [],
  conditions: conditions ?? [],
});
