// A form built from a JSON Schema: a connection's settings, an operation's arguments
// (docs/ui.md §8.5, U12). react-hook-form holds the inputs; zod checks them.
import { useMemo, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import type { JsonValue } from "../../api.gen";
import { Button } from "../../components/ui/button";
import { Form } from "../../components/ui/form";
import { useSdkT } from "../../i18n";
import { SchemaFields } from "./fields";
import { zodResolver } from "../resolver";
import { schemaFields, type JsonSchema } from "./spec";
import { changedFields, formSchema, settingsToSend, toInputs, type InputValues, type Values } from "./values";

const NOTHING: Readonly<Record<string, JsonValue | undefined>> = {};
const NO_SECRETS: readonly string[] = [];

export interface JsonSchemaFormProps {
  schema: JsonSchema;
  /** The stored values, shown in the inputs; a value not stored shows the default. */
  stored?: Readonly<Record<string, JsonValue | undefined>>;
  /** The secrets that are stored: theirs may stay empty. */
  secretsSet?: readonly string[];
  submitLabel?: string;
  /** Gets the settings to send (see `settingsToSend`). The form stays as it is while the
   * returned promise runs, and after it fails. */
  onSubmit(settings: Values): unknown;
  onCancel?(): void;
  /** The caller's own inputs, above the schema's (a plugin's choice, an id). */
  children?: ReactNode;
}

export function JsonSchemaForm({
  schema,
  stored = NOTHING,
  secretsSet = NO_SECRETS,
  submitLabel,
  onSubmit,
  onCancel,
  children,
}: JsonSchemaFormProps) {
  const t = useSdkT();
  const fields = useMemo(() => schemaFields(schema), [schema]);
  const initial = useMemo(() => toInputs(fields, stored), [fields, stored]);
  const resolver = useMemo(() => zodResolver(formSchema(fields, t, secretsSet)), [fields, t, secretsSet]);
  const form = useForm<InputValues, unknown, Values>({ defaultValues: initial, resolver });
  const submit = form.handleSubmit(async (values) => {
    const changed = changedFields(fields, form.getValues(), initial);
    await onSubmit(settingsToSend(fields, stored, values, changed));
  });
  const busy = form.formState.isSubmitting;

  return (
    <Form {...form}>
      <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={(e) => void submit(e).catch(() => undefined)}>
        {children}
        <SchemaFields fields={fields} secretsSet={secretsSet} />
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
  );
}
