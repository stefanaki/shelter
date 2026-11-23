// The inputs of a schema form, one per field kind, on shadcn Form (docs/ui.md §8.5).
import { CaretUpDownIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useFieldArray, useFormContext, type ControllerRenderProps } from "react-hook-form";
import { IconButton } from "../../components/shelter/IconButton";
import { Section } from "../../components/shelter/Page";
import { Button } from "../../components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "../../components/ui/command";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "../../components/ui/form";
import { Input } from "../../components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { Textarea } from "../../components/ui/textarea";
import { useSdkT } from "../../i18n";
import type { FieldSpec } from "./spec";
import { toInputs, type InputValues } from "./values";

// Radix Select takes no empty item value: this one stands for "none".
const NONE = "__none__";

type Field = ControllerRenderProps<InputValues, string>;

export interface FieldsProps {
  fields: readonly FieldSpec[];
  /** The path of these fields' object in the form's values: "" at the top. */
  prefix?: string;
  secretsSet?: readonly string[];
}

/** Every field of an object, in order. */
export function SchemaFields({ fields, prefix = "", secretsSet = [] }: FieldsProps) {
  return (
    <>
      {fields.map((spec) => (
        <SchemaField key={spec.name} spec={spec} name={prefix + spec.name} secretSet={secretsSet.includes(spec.name)} />
      ))}
    </>
  );
}

function SchemaField({ spec, name, secretSet }: { spec: FieldSpec; name: string; secretSet: boolean }) {
  const t = useSdkT();
  const { control } = useFormContext<InputValues>();
  if (spec.kind === "object") {
    return (
      <Section title={spec.label}>
        {spec.description ? <p className="text-sm text-muted-foreground">{spec.description}</p> : null}
        <SchemaFields fields={spec.fields} prefix={`${name}.`} />
      </Section>
    );
  }
  if (spec.kind === "objects") return <ObjectList spec={spec} name={name} />;
  const hint = spec.kind === "list" ? [spec.description, t("form.onePerLine")].filter(Boolean).join(" ") : spec.description;
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) =>
        spec.kind === "boolean" && !spec.nullable ? (
          <FormItem className="flex flex-row items-center justify-between gap-4 space-y-0">
            <div className="flex min-w-0 flex-col gap-1.5">
              <FormLabel>{spec.label}</FormLabel>
              {hint ? <FormDescription>{hint}</FormDescription> : null}
            </div>
            <FormControl>
              <Switch checked={field.value === true} onCheckedChange={field.onChange} onBlur={field.onBlur} />
            </FormControl>
          </FormItem>
        ) : (
          <FormItem className="flex min-w-0 flex-col gap-1.5 space-y-0">
            <FormLabel>
              {spec.label}
              {spec.required && !secretSet ? " *" : ""}
            </FormLabel>
            <TextInput spec={spec} field={field} secretSet={secretSet} />
            {hint ? <FormDescription>{hint}</FormDescription> : null}
            <FormMessage />
          </FormItem>
        )
      }
    />
  );
}

function TextInput({ spec, field, secretSet }: { spec: FieldSpec; field: Field; secretSet: boolean }) {
  const t = useSdkT();
  const value = typeof field.value === "string" ? field.value : "";
  const text = { name: field.name, value, ref: field.ref, onBlur: field.onBlur, onChange: field.onChange };
  switch (spec.kind) {
    case "select":
      return (
        <Select value={value} onValueChange={(v) => field.onChange(v === NONE ? "" : v)}>
          <FormControl>
            <SelectTrigger className="w-full" onBlur={field.onBlur}>
              <SelectValue placeholder={t("form.choose")} />
            </SelectTrigger>
          </FormControl>
          <SelectContent>
            {/* With a default, empty means that default: nothing to choose. */}
            {spec.required || typeof spec.default === "string" ? null : <SelectItem value={NONE}>—</SelectItem>}
            {spec.options.map((o) => (
              <SelectItem key={o} value={o}>
                {spec.suggestions.find((s) => s.value === o)?.label ?? o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "boolean": // nullable: unset, true or false
      return (
        <Select value={value} onValueChange={(v) => field.onChange(v === NONE ? "" : v)}>
          <FormControl>
            <SelectTrigger className="w-full" onBlur={field.onBlur}>
              <SelectValue placeholder="—" />
            </SelectTrigger>
          </FormControl>
          <SelectContent>
            {/* With a default, empty means that default: nothing to choose. */}
            {typeof spec.default === "boolean" ? null : <SelectItem value={NONE}>—</SelectItem>}
            <SelectItem value="true">{t("form.yes")}</SelectItem>
            <SelectItem value="false">{t("form.no")}</SelectItem>
          </SelectContent>
        </Select>
      );
    case "secret":
      return (
        <FormControl>
          <Input {...text} type="password" autoComplete="new-password" placeholder={t(secretSet ? "form.secretSet" : "form.secretNotSet")} />
        </FormControl>
      );
    case "integer":
    case "number":
      return (
        <FormControl>
          <Input {...text} type="number" step={spec.kind === "integer" ? 1 : "any"} min={spec.rules.minimum} max={spec.rules.maximum} />
        </FormControl>
      );
    case "list":
    case "json":
      return (
        <FormControl>
          <Textarea
            {...text}
            rows={Math.min(8, Math.max(2, value.split("\n").length))}
            spellCheck={false}
            className={spec.kind === "json" ? "font-mono" : undefined}
          />
        </FormControl>
      );
    default:
      return spec.suggestions.length ? (
        <Suggested spec={spec} field={field} />
      ) : (
        <FormControl>
          <Input {...text} type="text" />
        </FormControl>
      );
  }
}

/** Free text, with the plugin's suggestions a press away. */
function Suggested({ spec, field }: { spec: FieldSpec; field: Field }) {
  const t = useSdkT();
  const [open, setOpen] = useState(false);
  const value = typeof field.value === "string" ? field.value : "";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <FormControl>
        <Input name={field.name} value={value} ref={field.ref} onBlur={field.onBlur} onChange={field.onChange} type="text" />
      </FormControl>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <IconButton icon={CaretUpDownIcon} label={t("form.suggestions")} variant="outline" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 p-0">
          <Command>
            <CommandList>
              <CommandEmpty>{t("state.empty")}</CommandEmpty>
              <CommandGroup>
                {spec.suggestions.map((s) => (
                  <CommandItem
                    key={s.value}
                    value={`${s.label} ${s.value}`}
                    onSelect={() => {
                      field.onChange(s.value);
                      setOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{s.label}</span>
                      {s.label !== s.value ? <span className="truncate font-mono text-xs text-muted-foreground">{s.value}</span> : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** A list of nested objects: one Section each, with add and remove. */
function ObjectList({ spec, name }: { spec: FieldSpec; name: string }) {
  const t = useSdkT();
  // Typed as lists only, so the array's items are field inputs.
  const { control, getFieldState, formState } = useFormContext<Record<string, InputValues[]>>();
  const { fields, append, remove } = useFieldArray({ control, name });
  const error = getFieldState(name, formState).error;
  return (
    <Section
      title={spec.label}
      actions={<IconButton icon={PlusIcon} label={t("form.addItem")} onClick={() => append(toInputs(spec.fields, {}))} />}
    >
      {spec.description ? <p className="text-sm text-muted-foreground">{spec.description}</p> : null}
      {fields.map((item, i) => (
        <div key={item.id} role="group" aria-label={`${spec.label} ${i + 1}`} className="flex min-w-0 flex-col gap-4 rounded-lg border p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{`${spec.label} ${i + 1}`}</span>
            <IconButton icon={TrashIcon} label={t("form.removeItem")} size="sm" onClick={() => remove(i)} />
          </div>
          <SchemaFields fields={spec.fields} prefix={`${name}.${i}.`} />
        </div>
      ))}
      {fields.length === 0 ? (
        <Button type="button" variant="outline" onClick={() => append(toInputs(spec.fields, {}))}>
          {t("form.addItem")}
        </Button>
      ) : null}
      {error?.message ? <p className="text-sm font-medium text-destructive">{error.message}</p> : null}
    </Section>
  );
}
