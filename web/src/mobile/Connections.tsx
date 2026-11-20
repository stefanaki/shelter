// Owner settings: connections (configured copies of plugins). Add one for an installed
// plugin, change its setup, switch it off, remove it, connect its account.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConnectionOut, PluginOut } from "@shelter/sdk/v1";
import { Pressable, Switch } from "@shelter/sdk";
import { useHub } from "../core/hub";
import { http } from "@shelter/sdk";
import { fieldText, setupChange, setupFields, type SetupField } from "@shelter/sdk";

const enc = encodeURIComponent;

export function Connections() {
  const t = useHub((s) => s.t);
  const statuses = useHub((s) => s.connections); // a new slice when one changes
  const [connections, setConnections] = useState<ConnectionOut[]>([]);
  const [plugins, setPlugins] = useState<PluginOut[]>([]);
  const [open, setOpen] = useState<string | null>(null); // connection id, or "+" for add

  const load = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([
        http.get<ConnectionOut[]>("/api/connections"),
        http.get<PluginOut[]>("/api/plugins"),
      ]);
      setConnections(c);
      setPlugins(p);
    } catch {
      /* shown as empty */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, statuses]);

  const fail = useHub((s) => s.fail);
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await load();
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };
  const connect = async (c: ConnectionOut) => {
    try {
      const { url } = await http.post<{ url: string }>(`/api/connections/${enc(c.id)}/oauth/start`);
      location.href = url; // the provider's login, then back to Settings
    } catch (err) {
      fail(err);
    }
  };

  const byId = new Map(plugins.map((p) => [p.id, p]));
  const shown = connections.filter((c) => c.editable || c.account != null);
  if (shown.length === 0 && plugins.length === 0) return null;

  return (
    <>
      <h2>{t("settings.connections")}</h2>
      <ul className="list connections">
        {shown.map((c) => {
          const plugin = byId.get(c.plugin);
          return (
            <li key={c.id} className="connection">
              <div className="connection-row">
                <span>
                  {c.name}
                  {c.id !== c.plugin && <span className="muted"> · {c.id}</span>}
                  <span className="muted small block">{describe(c, t)}</span>
                </span>
                <span className="connection-actions">
                  {c.account != null && c.enabled && (
                    <Pressable
                      className={c.account === "connected" ? "button" : "button primary"}
                      onPress={() => void connect(c)}
                    >
                      {c.account === "connected" ? t("settings.reconnect") : t("settings.connect")}
                    </Pressable>
                  )}
                  {c.editable && (
                    <Pressable className="button" onPress={() => setOpen(open === c.id ? null : c.id)}>
                      {t("settings.edit")}
                    </Pressable>
                  )}
                  {c.editable && (
                    <Switch
                      on={c.enabled}
                      label={t("settings.enabled")}
                      onToggle={() =>
                        void run(() => http.patch(`/api/connections/${enc(c.id)}`, { enabled: !c.enabled }))
                      }
                    />
                  )}
                </span>
              </div>
              {open === c.id && plugin && (
                <SetupForm
                  plugin={plugin}
                  stored={c.settings}
                  secretsSet={c.secrets}
                  onCancel={() => setOpen(null)}
                  onSave={async (change) => {
                    const ok = await run(() => http.patch(`/api/connections/${enc(c.id)}`, change));
                    if (ok) setOpen(null);
                  }}
                  onRemove={async () => {
                    if (!confirm(t("settings.removeConfirm", { name: c.id }))) return;
                    const ok = await run(() => http.delete(`/api/connections/${enc(c.id)}`));
                    if (ok) setOpen(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {plugins.length > 0 &&
        (open === "+" ? (
          <AddConnection
            plugins={plugins}
            onCancel={() => setOpen(null)}
            onAdd={async (body) => {
              const ok = await run(() => http.post("/api/connections", body));
              if (ok) setOpen(null);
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

function describe(c: ConnectionOut, t: T): string {
  if (!c.enabled) return t("settings.off");
  if (c.status === "running") {
    if (c.health.status !== "ok") return c.health.message;
    if (c.account === "disconnected") return t("settings.notConnected");
    return t("settings.running");
  }
  if (c.status === "starting") return t("settings.starting");
  return c.health.message || c.status;
}

interface Change {
  settings: Record<string, unknown>;
  unset: string[];
}

function SetupForm(props: {
  plugin: PluginOut;
  stored: Record<string, unknown>;
  secretsSet: string[];
  onSave(change: Change): Promise<void>;
  onCancel(): void;
  onRemove?: () => Promise<void>;
  saveLabel?: string;
}) {
  const t = useHub((s) => s.t);
  const fields = useMemo(() => setupFields(props.plugin.setup, props.plugin.secret_fields), [props.plugin]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<string[]>([]);
  const text = (f: SetupField) => texts[f.name] ?? fieldText(f, props.stored[f.name] ?? (f.kind === "json" ? undefined : f.default));
  const edit = (f: SetupField, value: string) => setTexts((all) => ({ ...all, [f.name]: value }));

  return (
    <form
      className="setup-form"
      onSubmit={(e) => {
        e.preventDefault();
        const change = setupChange(fields, texts, props.stored);
        setInvalid(change.invalid);
        if (change.invalid.length === 0) void props.onSave({ settings: change.settings, unset: change.unset });
      }}
    >
      {fields.map((f) => (
        <label key={f.name} className={invalid.includes(f.name) ? "setup-field invalid" : "setup-field"}>
          <span className="setup-label">
            {f.name}
            {f.required && " *"}
          </span>
          <FieldInput field={f} value={text(f)} secretSet={props.secretsSet.includes(f.name)} onChange={(v) => edit(f, v)} />
          {f.description && <span className="muted small block">{f.description}</span>}
        </label>
      ))}
      <div className="actions">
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
  onAdd(body: { plugin: string; id?: string; settings: Record<string, unknown> }): Promise<void>;
  onCancel(): void;
}) {
  const t = useHub((s) => s.t);
  const [pluginId, setPluginId] = useState(props.plugins[0]?.id ?? "");
  const [id, setId] = useState("");
  const plugin = props.plugins.find((p) => p.id === pluginId);
  return (
    <div className="setup-form">
      <label className="setup-field">
        <span className="setup-label">{t("settings.plugin")}</span>
        <select value={pluginId} onChange={(e) => setPluginId(e.target.value)}>
          {props.plugins.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="setup-field">
        <span className="setup-label">{t("settings.connectionId")}</span>
        <input
          type="text"
          value={id}
          placeholder={plugin && plugin.connections.length > 0 ? `${plugin.id}_2` : plugin?.id}
          onChange={(e) => setId(e.target.value.trim())}
        />
        <span className="muted small block">{t("settings.connectionIdHint")}</span>
      </label>
      {plugin && (
        <SetupForm
          key={plugin.id}
          plugin={plugin}
          stored={{}}
          secretsSet={[]}
          saveLabel={t("settings.add")}
          onCancel={props.onCancel}
          onSave={(change) => props.onAdd({ plugin: plugin.id, id: id || undefined, settings: change.settings })}
        />
      )}
    </div>
  );
}
