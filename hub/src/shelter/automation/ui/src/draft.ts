// An automation or a scene as the editor changes it, from its definition to `automation.save`.
import { useAction, useHost } from "@shelter/sdk";
import { useEffect, useState } from "react";
import type { Step } from "./automations";
import type { SavedAutomation } from "./types.gen";

/** What `automation.save` takes, but for `automation`; triggers and conditions stay as
 * loaded. `enabled` is left out: the hub keeps it, so a switch made meanwhile stays. */
export type Draft = Omit<SavedAutomation, "id" | "steps" | "enabled"> & { steps: Step[] };

const NEW_SCENE: Draft = { name: "", steps: [] };

export interface DraftState {
  draft: Draft | null; // null while it loads
  error: string | null;
  dirty: boolean;
  canSave: boolean;
  change(patch: Partial<Draft>): void;
  /** Saves it with the person's consent (the Save button); returns the saved entity id. */
  save(): Promise<string>;
}

/** `id` is the entity id of the one to change; null makes a new scene. */
export function useDraft(id: string | null): DraftState {
  const query = useHost((s) => s.query);
  const call = useAction();
  const [draft, setDraft] = useState<Draft | null>(id === null ? NEW_SCENE : null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    query("automation.definition", { automation: id })
      .then((got) => {
        if (!alive) return;
        const { name, steps, triggers, conditions } = got as SavedAutomation;
        setDraft({ name, steps, triggers, conditions });
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [query, id]);

  return {
    draft,
    error,
    dirty,
    canSave: !!draft && draft.name.trim() !== "" && draft.steps.length > 0,
    change(patch) {
      setDraft((d) => d && { ...d, ...patch });
      setDirty(true);
    },
    async save() {
      if (!draft) throw new Error("not loaded");
      const args = { ...draft, name: draft.name.trim(), ...(id === null ? {} : { automation: id }) };
      const result = (await call("automation.save", args, undefined, true)) as { saved: string };
      setDirty(false);
      return result.saved;
    },
  };
}
