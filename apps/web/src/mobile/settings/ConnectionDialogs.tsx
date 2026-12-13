import { XIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import type {
  ConnectionAdminOut,
  EntityOut,
  JsonValue,
  PluginOut,
  Suggest,
} from "@shelter/sdk";
import {
  FormDialog,
  IconButton,
  labelOf,
  List,
  ListRow,
  ResponsiveDialog,
  SchemaForm,
  useNestedScreen,
} from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { Input } from "@shelter/sdk/ui/input";
import { Field, FieldDescription, FieldLabel } from "@shelter/sdk/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shelter/sdk/ui/select";
import { adminQuery } from "../../core/admin";
import { useHub } from "../../core/hub";
import { Nothing } from "./List";

type Settings = Record<string, JsonValue>;
const GUESTS = ["plugin", "shown", "hidden"] as const;
type Guests = (typeof GUESTS)[number];

function isGuests(value: string): value is Guests {
  return (GUESTS as readonly string[]).includes(value);
}

const suggestFor =
  (plugin: string, id?: string): Suggest =>
  (path, settings) =>
    adminQuery("connections.suggest", {
      plugin,
      path: [...path],
      settings,
      ...(id ? { id } : {}),
    });

export interface AddArgs {
  plugin: string;
  id?: string;
  name?: string;
  settings: Settings;
}

/** A connection's name when its owner gives none, as the hub words it: its plugin's name,
 * and the rest of its id after the plugin's ("TP-Link Tapo · Desk" for `tapo_desk`). */
export function defaultName(id: string, plugin: PluginOut): string {
  const rest = id.startsWith(`${plugin.id}_`)
    ? id.slice(plugin.id.length + 1)
    : id;
  return rest === "" || rest === plugin.id
    ? plugin.name
    : `${plugin.name} · ${labelOf(rest)}`;
}

/** The "Connection name" field: what people read it as, its default as the placeholder. */
function NameField(props: {
  id: string;
  value: string;
  placeholder: string;
  onChange(value: string): void;
}) {
  const t = useHub((s) => s.t);
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={props.id}>{t("settings.connectionName")}</FieldLabel>
      <Input
        id={props.id}
        value={props.value}
        maxLength={100}
        placeholder={props.placeholder}
        aria-describedby={`${props.id}-hint`}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <FieldDescription id={`${props.id}-hint`}>
        {t("settings.connectionNameHint")}
      </FieldDescription>
    </Field>
  );
}

interface AddProps {
  plugins: PluginOut[];
  taken: string[];
  onAdd(args: AddArgs): Promise<void>;
  onClose(): void;
}

export function AddDialog(props: AddProps) {
  const t = useHub((s) => s.t);
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      title={t("settings.addConnection")}
    >
      <AddForm {...props} />
    </FormDialog>
  );
}

function AddForm(props: AddProps) {
  const t = useHub((s) => s.t);
  const nested = useNestedScreen();
  const [pluginId, setPluginId] = useState(props.plugins[0]?.id ?? "");
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const plugin = props.plugins.find((p) => p.id === pluginId);
  const suggest = useMemo(() => suggestFor(pluginId), [pluginId]);
  if (!plugin) return null;
  // Outside the form, which is drawn anew for each plugin, so the Select keeps the focus; they
  // belong to the form's first screen.
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className={cn("flex min-w-0 flex-col gap-6", nested && "hidden")}>
        <Field className="gap-2">
          <FieldLabel id="add-plugin">{t("settings.plugin")}</FieldLabel>
          <Select value={pluginId} onValueChange={setPluginId}>
            <SelectTrigger className="w-full" aria-labelledby="add-plugin">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {props.plugins.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="gap-2">
          <FieldLabel htmlFor="add-id">{t("settings.connectionId")}</FieldLabel>
          <Input
            id="add-id"
            value={id}
            placeholder={nextId(plugin.id, props.taken)}
            aria-describedby="add-id-hint"
            onChange={(e) => setId(e.target.value.trim())}
          />
          <FieldDescription id="add-id-hint">
            {t("settings.connectionIdHint")}
          </FieldDescription>
        </Field>
        <NameField
          id="add-name"
          value={name}
          placeholder={defaultName(
            id || nextId(plugin.id, props.taken),
            plugin,
          )}
          onChange={setName}
        />
      </div>
      <SchemaForm
        key={plugin.id}
        form={plugin.form}
        submitLabel={t("settings.add")}
        onCancel={props.onClose}
        suggest={suggest}
        onSubmit={(settings) =>
          props.onAdd({
            plugin: plugin.id,
            ...(id ? { id } : {}),
            ...(name.trim() ? { name: name.trim() } : {}),
            settings,
          })
        }
      />
    </div>
  );
}

export interface ChangeArgs {
  settings: Settings;
  /** The name it is given, blank for none; left out when it did not change. */
  name?: string;
}

export function ChangeDialog(props: {
  connection: ConnectionAdminOut;
  plugin: PluginOut;
  onSave(args: ChangeArgs): Promise<void>;
  onClose(): void;
}) {
  const t = useHub((s) => s.t);
  const nested = useNestedScreen();
  const c = props.connection;
  const suggest = useMemo(() => suggestFor(c.plugin, c.id), [c.plugin, c.id]);
  const [name, setName] = useState(c.own_name ?? "");
  const renamed = name.trim() !== (c.own_name ?? "");
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      title={t("settings.changeTitle", { name: c.name })}
    >
      {/* Outside the form, on its first screen, as the add form's id is. */}
      <div className={cn("flex min-w-0 flex-col gap-6", nested && "hidden")}>
        <NameField
          id="change-name"
          value={name}
          placeholder={c.default_name}
          onChange={setName}
        />
      </div>
      <SchemaForm
        form={props.plugin.form}
        stored={c.settings.values}
        secretsSet={c.settings.secrets_set}
        onCancel={props.onClose}
        suggest={suggest}
        onSubmit={(settings) =>
          props.onSave({
            settings,
            ...(renamed ? { name: name.trim() } : {}),
          })
        }
      />
    </FormDialog>
  );
}

export function GuestsDialog(props: {
  connection: ConnectionAdminOut;
  onSet(entity: string, guests: boolean | null): Promise<boolean>;
  onClose(): void;
}) {
  const t = useHub((s) => s.t);
  const c = props.connection;
  const all = useHub((s) => s.entities);
  const order = useHub((s) => s.order);
  const entities = useMemo(
    () =>
      order.flatMap((id) => {
        const e = all[id];
        return e?.connection === c.id ? [e] : [];
      }),
    [all, order, c.id],
  );
  const [overrides, setOverrides] = useState(c.guests);
  const local = (e: EntityOut) => e.id.slice(c.id.length + 1);
  // Overrides of entities the connection no longer has: they can only be cleared.
  const stale = Object.keys(overrides).filter(
    (key) => !entities.some((e) => local(e) === key),
  );
  const choiceOf = (e: EntityOut): Guests => {
    const o = overrides[local(e)];
    return o === undefined ? "plugin" : o ? "shown" : "hidden";
  };
  const choose = async (key: string, choice: Guests) => {
    const guests = choice === "plugin" ? null : choice === "shown";
    if (!(await props.onSet(`${c.id}.${key}`, guests))) return;
    setOverrides((now) => {
      const { [key]: _old, ...rest } = now;
      return guests === null ? rest : { ...rest, [key]: guests };
    });
  };
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      title={t("settings.guestsTitle", { name: c.name })}
      description={t("settings.guestsText")}
    >
      {entities.length === 0 && stale.length === 0 ? (
        <Nothing>{t("settings.noEntities")}</Nothing>
      ) : (
        <List>
          {entities.map((e) => (
            <ListRow
              key={e.id}
              title={e.name}
              meta={
                e.guests ? t("settings.guestsNow") : t("settings.ownersNow")
              }
              actions={
                <Select
                  value={choiceOf(e)}
                  onValueChange={(v) => {
                    if (isGuests(v)) void choose(local(e), v);
                  }}
                >
                  <SelectTrigger
                    className="w-36"
                    aria-label={t("settings.guestsFor", { name: e.name })}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="plugin">
                      {t("settings.guestsPlugin")}
                    </SelectItem>
                    <SelectItem value="shown">
                      {t("settings.guestsShown")}
                    </SelectItem>
                    <SelectItem value="hidden">
                      {t("settings.guestsHidden")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              }
            />
          ))}
          {stale.map((key) => (
            <ListRow
              key={key}
              title={`${c.id}.${key}`}
              meta={t("settings.guestsGone")}
              actions={
                <IconButton
                  icon={XIcon}
                  label={t("settings.guestsClear", { name: `${c.id}.${key}` })}
                  onClick={() => void choose(key, "plugin")}
                />
              }
            />
          ))}
        </List>
      )}
    </ResponsiveDialog>
  );
}

/** A guess at the id the hub gives a new connection when none is typed; the hub
 * also skips reserved namespaces. */
function nextId(plugin: string, taken: string[]): string {
  if (!taken.includes(plugin)) return plugin;
  let n = 2;
  while (taken.includes(`${plugin}_${n}`)) n++;
  return `${plugin}_${n}`;
}
