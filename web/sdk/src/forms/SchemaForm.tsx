// A form drawn from the hub's form spec (docs/ui.md §8.5, U12): a connection's settings, an
// operation's arguments. react-hook-form holds the drafts; zod turns them into JSON.
import { WarningIcon } from "@phosphor-icons/react";
import { useMemo, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { FormSpec, JsonValue, Slot } from "../api.gen";
import { Icon } from "../components/shelter/Icon";
import { Button } from "../components/ui/button";
import { Form } from "../components/ui/form";
import { useSdkT } from "../i18n";
import { FormsProvider } from "./context";
import { isRecord, type Drafts, type KindContext, type Scope } from "./draft";
import { HELD } from "./kinds/secret";
import { Fields } from "./layout";
import { KINDS } from "./registry";
import { zodResolver } from "./resolver";
import { keyOf, objectDrafts, objectSchema, staleKeys, type Stored, type Values } from "./slot";

const NOTHING: Stored = {};
const NONE: readonly string[] = [];
const TOP: Scope = { path: "", ancestors: [], inherited: false };
/** The one slot of a form whose root is JSON: the compiler could not read the model. */
const WHOLE = "JSON";

export interface SchemaFormProps {
  form: FormSpec;
  /** The stored values. A key left out is unset: it shows its default and is not sent. */
  stored?: Stored;
  /** The secrets the hub holds, whose values it never sends: each is kept until replaced or
   * cleared. */
  secretsSet?: readonly string[];
  submitLabel?: string;
  /** Gets the values to send: the set ones, without stale keys. The form stays as it is while
   * the returned promise runs, and after it fails. */
  onSubmit(values: Values): unknown;
  onCancel?(): void;
  /** The caller's own inputs, above the form's (a plugin's choice, an id). */
  children?: ReactNode;
}

function rootSlots(form: FormSpec): Slot[] {
  if (form.root.kind === "object") return form.root.fields;
  return [{ name: WHOLE, node: form.root, required: true, default: null, group: null, placeholder: null }];
}

function rootSchema(form: FormSpec, slots: readonly Slot[], ctx: KindContext): z.ZodType<Values, Drafts> {
  const fields = objectSchema(slots, ctx);
  if (form.root.kind === "object") return fields;
  return fields.transform((values, zctx) => {
    const whole = values[WHOLE];
    if (isRecord(whole)) return whole;
    zctx.addIssue({ code: "custom", message: ctx.t("form.jsonObject"), path: [keyOf(WHOLE), "draft"] });
    return z.NEVER;
  });
}

const present = (stored: Stored): Values =>
  Object.fromEntries(Object.entries(stored).filter((e): e is [string, JsonValue] => e[1] !== undefined));

/** The drafts of the root's slots; a secret the hub holds is kept. */
function rootDrafts(form: FormSpec, slots: readonly Slot[], stored: Stored, secretsSet: readonly string[], ctx: KindContext): Drafts {
  if (form.root.kind !== "object") return objectDrafts(slots, { [WHOLE]: present(stored) }, ctx);
  const drafts = objectDrafts(slots, stored, ctx);
  for (const slot of slots) {
    if (slot.node.kind === "secret" && secretsSet.includes(slot.name) && stored[slot.name] === undefined) {
      drafts[keyOf(slot.name)] = { state: "value", draft: HELD, json: null };
    }
  }
  return drafts;
}

export function SchemaForm({ form, stored = NOTHING, secretsSet = NONE, submitLabel, onSubmit, onCancel, children }: SchemaFormProps) {
  const t = useSdkT();
  const ctx = useMemo<KindContext>(() => ({ kinds: KINDS, t, defs: form.defs }), [t, form.defs]);
  const slots = useMemo(() => rootSlots(form), [form]);
  const initial = useMemo(() => rootDrafts(form, slots, stored, secretsSet, ctx), [form, slots, stored, secretsSet, ctx]);
  const resolver = useMemo(() => zodResolver(rootSchema(form, slots, ctx)), [form, slots, ctx]);
  const methods = useForm<Drafts, unknown, Values>({ defaultValues: initial, resolver });
  const stale = form.root.kind === "object" ? staleKeys(form.root, stored) : [];
  const submit = methods.handleSubmit(async (values) => {
    await onSubmit(values);
  });
  const busy = methods.formState.isSubmitting;

  return (
    <FormsProvider value={ctx}>
      <Form {...methods}>
        <form noValidate className="flex min-w-0 flex-col gap-6" onSubmit={(e) => void submit(e).catch(() => undefined)}>
          {children}
          {form.root.kind === "object" && form.root.help ? <p className="text-sm text-muted-foreground">{form.root.help}</p> : null}
          {stale.length ? (
            <p role="note" className="flex items-start gap-2 text-sm text-muted-foreground">
              <Icon icon={WarningIcon} size="sm" tone="warning" />
              <span className="min-w-0">{t("form.removed", { keys: stale.join(", ") })}</span>
            </p>
          ) : null}
          <Fields slots={slots} scope={TOP} />
          <div className="flex flex-wrap justify-end gap-2">
            {onCancel ? (
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                {t("action.cancel")}
              </Button>
            ) : null}
            <Button type="submit" disabled={busy}>
              {submitLabel ?? t("form.save")}
            </Button>
          </div>
        </form>
      </Form>
    </FormsProvider>
  );
}
