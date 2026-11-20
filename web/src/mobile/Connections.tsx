// Owner settings: connections (configured copies of plugins). Add one for an installed
// plugin, change its setup, switch it off, remove it, log it in to its account.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ConnectionAdminOut, JsonValue, OAuthStartOut, PluginOut } from "@shelter/sdk";
import { Pressable, Switch } from "@shelter/sdk";
import { useHub } from "../core/hub";
import { leave } from "../core/router";
import { fieldText, setupChange, setupFields, type SetupField } from "@shelter/sdk";

/** A setup field and its input, until slice 26 rebuilds the forms. */
const FIELD =
  "flex flex-col gap-1.5 [&_input]:rounded-md [&_input]:border [&_input]:border-input [&_input]:bg-transparent [&_input]:px-3 [&_input]:py-2 [&_select]:rounded-md [&_select]:border [&_select]:border-input [&_select]:bg-transparent [&_select]:px-3 [&_select]:py-2 [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:border-input [&_textarea]:bg-transparent [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-mono [&_textarea]:text-sm";

type Settings = Record<string, unknown>;

export function Connections() {
  const t = useHub((s) => s.t);
  const call = useHub((s) => s.call);
  const statuses = useHub((s) => s.connections); // a new slice when one changes
  const [connections, setConnections] = useState<ConnectionAdminOut[]>([]);
  const [plugins, setPlugins] = useState<PluginOut[]>([]);
  const [open, setOpen] = useState<string | null>(null); // connection id, or "+" for add

  const loads = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loads.current;
    try {
      const [c, p] = await Promise.all([call("connections.list", {}), call("connections.plugins", {})]);
      if (seq !== loads.current) return; // a later load has newer data
      setConnections(c as ConnectionAdminOut[]);
      setPlugins((p as PluginOut[]).filter((plugin) => !plugin.single));
    } catch {
      /* the store told the person; shown as empty */
    }
  }, [call]);
  useEffect(() => {
    void load();
  }, [load, statuses]);

  const remove = async (id: string) => {
    if (!confirm(t("settings.removeConfirm", { name: id }))) return;
    if (await run("connections.remove", { id })) setOpen(null);
  };

  // The store tells the person when a call fails.
  const run = async (op: string, args: Record<string, unknown>) => {
    try {
      await call(op, args);
    } catch {
      return false;
    }
    await load();
    return true;
  };

  const connect = async (id: string) => {
    try {
      const { url } = (await call("connections.oauth_start", { id })) as OAuthStartOut;
      leave(url);
    } catch {
      /* the store told the person */
    }
  };

  const byId = new Map(plugins.map((p) => [p.id, p]));
  const shown = connections.filter((c) => !c.single);
  if (shown.length === 0 && plugins.length === 0) return null;

  return (
    <>
      <h2>{t("settings.connections")}</h2>
      <ul className="flex flex-col divide-y rounded-lg border">
        {shown.map((c) => {
          const plugin = byId.get(c.plugin);
          return (
            <li key={c.id} className="flex flex-col gap-2 p-3">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <span>
                  {c.name}
                  {c.id !== c.plugin && <span className="text-muted-foreground"> · {c.id}</span>}
                  <span className="block text-xs text-muted-foreground">{describe(c, t)}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {plugin?.oauth && c.enabled && c.status === "running" && (
                    // The hub cannot tell whether an account is set: a plugin without one
                    // reports it in its health.
                    <Pressable
                      className={c.health.level === "ok" ? "button" : "button primary"}
                      onPress={() => void connect(c.id)}
                    >
                      {c.health.level === "ok" ? t("settings.reconnect") : t("settings.connect")}
                    </Pressable>
                  )}
                  <Pressable className="button" onPress={() => setOpen(open === c.id ? null : c.id)}>
                    {t("settings.edit")}
                  </Pressable>
                  <Switch
                    on={c.enabled}
                    label={t("settings.enabled")}
                    onToggle={() => void run("connections.set_enabled", { id: c.id, enabled: !c.enabled })}
                  />
                </span>
              </div>
              {open === c.id && plugin && (
                <SetupForm
                  plugin={plugin}
                  stored={c.settings.values}
                  secretsSet={c.settings.secrets_set}
                  onCancel={() => setOpen(null)}
                  onSave={async (settings) => {
                    if (await run("connections.change", { id: c.id, settings })) setOpen(null);
                  }}
                  onRemove={() => remove(c.id)}
                />
              )}
              {open === c.id && !plugin && (
                <div className="flex flex-wrap gap-2">
                  <Pressable className="button" onPress={() => void remove(c.id)}>
                    {t("settings.revoke")}
                  </Pressable>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {plugins.length > 0 &&
        (open === "+" ? (
          <AddConnection
            plugins={plugins}
            taken={connections.map((c) => c.id)}
            onCancel={() => setOpen(null)}
            onAdd={async (args) => {
              if (await run("connections.add", args)) setOpen(null);
            }}
          />
        ) : (
          <p>
            <Pressable className="button" onPress={() => setOpen("+")}>
              {t("settings.addConnection")}
            </Pressable>
          </p>
        ))}
    </>
  );
}

type T = ReturnType<typeof useHub.getState>["t"];

function describe(c: ConnectionAdminOut, t: T): string {
  if (!c.enabled) return t("settings.off");
  if (c.status === "running") return c.health.problem ?? t("settings.running");
  if (c.status === "starting") return t("settings.starting");
  return c.health.problem ?? c.status;
}

/** Secret fields: the hub marks them write-only in the settings schema. */
function secretFields(schema: Settings): string[] {
  const props = schema.properties;
  if (typeof props !== "object" || props === null) return [];
  return Object.entries(props as Record<string, unknown>)
    .filter(([, p]) => typeof p === "object" && p !== null && (p as Settings).writeOnly === true)
    .map(([name]) => name);
}

function SetupForm(props: {
  plugin: PluginOut;
  stored: Record<string, JsonValue | undefined>;
  secretsSet: string[];
  onSave(settings: Settings): Promise<void>;
  onCancel(): void;
  onRemove?: () => Promise<void>;
  saveLabel?: string;
}) {
  const t = useHub((s) => s.t);
  const fields = useMemo(
    () => setupFields(props.plugin.settings, secretFields(props.plugin.settings)),
    [props.plugin],
  );
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<string[]>([]);
  const text = (f: SetupField) => texts[f.name] ?? fieldText(f, props.stored[f.name] ?? (f.kind === "json" ? undefined : f.default));
  const edit = (f: SetupField, value: string) => setTexts((all) => ({ ...all, [f.name]: value }));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const change = setupChange(fields, texts, props.stored);
        setInvalid(change.invalid);
        if (change.invalid.length > 0) return;
        // The hub replaces the stored settings: send every field, without the cleared ones.
        // A secret left out keeps its stored value. A stored key the form lacks is dropped:
        // the plugin no longer takes it.
        const settings: Settings = {};
        for (const f of fields) if (props.stored[f.name] !== undefined) settings[f.name] = props.stored[f.name];
        Object.assign(settings, change.settings);
        for (const name of change.unset) delete settings[name];
        void props.onSave(settings);
      }}
    >
      {fields.map((f) => (
        <label key={f.name} className={invalid.includes(f.name) ? `${FIELD} text-destructive` : FIELD}>
          <span className="text-sm font-medium">
            {f.name}
            {f.required && " *"}
          </span>
          <FieldInput field={f} value={text(f)} secretSet={props.secretsSet.includes(f.name)} onChange={(v) => edit(f, v)} />
          {f.description && <span className="block text-xs text-muted-foreground">{f.description}</span>}
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="pressable button primary">
          {props.saveLabel ?? t("settings.save")}
        </button>
        <Pressable className="button" onPress={props.onCancel}>
          {t("settings.cancel")}
        </Pressable>
        {props.onRemove && (
          <Pressable className="button" onPress={() => void props.onRemove?.()}>
            {t("settings.revoke")}
          </Pressable>
        )}
      </div>
    </form>
  );
}

function FieldInput(props: { field: SetupField; value: string; secretSet: boolean; onChange(v: string): void }) {
  const t = useHub((s) => s.t);
  const { field: f, value, onChange } = props;
  switch (f.kind) {
    case "boolean":
      return <input type="checkbox" checked={value === "true"} onChange={(e) => onChange(String(e.target.checked))} />;
    case "select":
      return (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {!f.required && <option value="" />}
          {f.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "json":
      return <textarea rows={Math.min(8, Math.max(2, value.split("\n").length))} value={value} spellCheck={false} onChange={(e) => onChange(e.target.value)} />;
    case "secret":
      return (
        <input
          type="password"
          autoComplete="new-password"
          value={value}
          placeholder={props.secretSet ? t("settings.secretSet") : t("settings.secretNotSet")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    default: {
      const listId = f.suggestions.length ? `suggest-${f.name}` : undefined;
      return (
        <>
          <input
            type={f.kind === "text" ? "text" : "number"}
            step={f.kind === "number" ? "any" : undefined}
            value={value}
            list={listId}
            onChange={(e) => onChange(e.target.value)}
          />
          {listId && (
            <datalist id={listId}>
              {f.suggestions.map((s) => (
                <option key={s.value} value={s.value} label={s.label} />
              ))}
            </datalist>
          )}
        </>
      );
    }
  }
}

function AddConnection(props: {
  plugins: PluginOut[];
  taken: string[];
  onAdd(args: { plugin: string; id?: string; settings: Settings }): Promise<void>;
  onCancel(): void;
}) {
  const t = useHub((s) => s.t);
  const [pluginId, setPluginId] = useState(props.plugins[0]?.id ?? "");
  const [id, setId] = useState("");
  const plugin = props.plugins.find((p) => p.id === pluginId);
  return (
    <div className="flex flex-col gap-4">
      <label className={FIELD}>
        <span className="text-sm font-medium">{t("settings.plugin")}</span>
        <select value={pluginId} onChange={(e) => setPluginId(e.target.value)}>
          {props.plugins.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        <span className="text-sm font-medium">{t("settings.connectionId")}</span>
        <input
          type="text"
          value={id}
          placeholder={plugin && nextId(plugin.id, props.taken)}
          onChange={(e) => setId(e.target.value.trim())}
        />
        <span className="block text-xs text-muted-foreground">{t("settings.connectionIdHint")}</span>
      </label>
      {plugin && (
        <SetupForm
          key={plugin.id}
          plugin={plugin}
          stored={{}}
          secretsSet={[]}
          saveLabel={t("settings.add")}
          onCancel={props.onCancel}
          onSave={(settings) => props.onAdd({ plugin: plugin.id, ...(id ? { id } : {}), settings })}
        />
      )}
    </div>
  );
}

/** A guess at the id the hub gives a new connection when none is typed (§5.1); the hub
 * also skips reserved namespaces. */
function nextId(plugin: string, taken: string[]): string {
  if (!taken.includes(plugin)) return plugin;
  let n = 2;
  while (taken.includes(`${plugin}_${n}`)) n++;
  return `${plugin}_${n}`;
}
