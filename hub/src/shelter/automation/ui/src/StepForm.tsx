// The form for one step: an operation and its arguments, read from the operation's JSON
// Schema (the same reader as a connection's setup form), or a wait.
import { inputText, parseText, Pressable, schemaFields, useHost, type EntityOut, type FieldSpec, type JsonValue } from "@shelter/sdk";
import { useMemo, useState } from "react";
import { useT } from "./i18n";
import type { Step, StepOperation } from "./types.gen";

const MAX_DELAY = 600;

export function WaitForm(props: { initial: number; onDone(seconds: number): void; onCancel(): void }) {
  const t = useT();
  const [text, setText] = useState(String(props.initial));
  const seconds = Number(text);
  const ok = Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_DELAY;
  return (
    <div className="setup-form">
      <label className={ok ? "setup-field" : "setup-field invalid"}>
        <span className="setup-label">{t("auto.seconds")}</span>
        <input type="number" min={1} max={MAX_DELAY} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <FormButtons onDone={() => ok && props.onDone(seconds)} onCancel={props.onCancel} />
    </div>
  );
}

/** Pick an operation, then fill in its arguments. Empty optional fields are left out. */
export function StepForm(props: {
  operations: StepOperation[];
  initial: Step | null;
  onDone(step: Step): void;
  onCancel(): void;
}) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const [opId, setOpId] = useState(props.initial?.op ?? "");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<string[]>([]);
  const operation = props.operations.find((o) => o.id === opId);
  const fields = useMemo(() => (operation ? schemaFields(operation.args) : []), [operation]);
  const stored = props.initial && props.initial.op === opId ? (props.initial.args ?? {}) : {};
  const text = (f: FieldSpec) => texts[f.name] ?? inputText(f, stored[f.name] as JsonValue | undefined);
  // A stored step's operation may be gone for now (its connection stopped): keep it.
  const choices = props.initial && !props.operations.some((o) => o.id === props.initial?.op)
    ? [props.initial.op, ...props.operations.map((o) => o.id)]
    : props.operations.map((o) => o.id);

  const done = () => {
    if (!opId) return;
    if (!operation) return props.onDone({ op: opId, args: stored });
    // A stored argument the schema lacks now stays (`connection` while one of two is stopped).
    const names = new Set(fields.map((f) => f.name));
    const args = Object.fromEntries(Object.entries(stored).filter(([name]) => !names.has(name)));
    const bad: string[] = [];
    for (const f of fields) {
      const typed = text(f).trim();
      if (typed === "") {
        if (f.required) bad.push(f.name);
        continue;
      }
      // An entity of a stopped connection is not in the enum: an untouched value stays.
      if (texts[f.name] === undefined && stored[f.name] !== undefined) {
        args[f.name] = stored[f.name];
        continue;
      }
      const parsed = parseText(f, typed);
      if (!parsed.ok) bad.push(f.name);
      else if (parsed.value !== undefined) args[f.name] = parsed.value;
    }
    setInvalid(bad);
    if (bad.length === 0) props.onDone({ op: opId, args });
  };

  return (
    <div className="setup-form">
      <label className="setup-field">
        <span className="setup-label">{t("auto.action")}</span>
        <select
          value={opId}
          onChange={(e) => {
            setOpId(e.target.value);
            setTexts({});
            setInvalid([]);
          }}
        >
          <option value="">{t("auto.pickAction")}</option>
          {choices.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        {operation && <span className="muted small block">{operation.description}</span>}
      </label>
      {fields.map((f) => (
        <label key={f.name} className={invalid.includes(f.name) ? "setup-field invalid" : "setup-field"}>
          <span className="setup-label">
            {f.label}
            {f.required && " *"}
          </span>
          <ArgInput
            field={f}
            value={text(f)}
            stored={stored[f.name]}
            entities={entities}
            onChange={(v) => setTexts((all) => ({ ...all, [f.name]: v }))}
          />
          {f.description && <span className="muted small block">{f.description}</span>}
        </label>
      ))}
      {invalid.length > 0 && <p className="muted small">{t("auto.invalid", { fields: invalid.join(", ") })}</p>}
      <FormButtons onDone={done} onCancel={props.onCancel} disabled={!opId} />
    </div>
  );
}

function ArgInput(props: {
  field: FieldSpec;
  value: string;
  stored: unknown;
  entities: Record<string, EntityOut>;
  onChange(v: string): void;
}) {
  const { field: f, value, stored, onChange, entities } = props;
  switch (f.kind) {
    case "boolean": // unset (leave it as it is), true or false
      return (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      );
    case "select": {
      // An entity of a stopped connection is not in the enum: keep the stored one.
      const options = typeof stored === "string" && !f.options.includes(stored) ? [stored, ...f.options] : f.options;
      return (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {entities[o] ? `${entities[o].name} (${o})` : o}
            </option>
          ))}
        </select>
      );
    }
    case "list":
    case "object":
    case "objects":
    case "json":
      return <textarea rows={3} value={value} spellCheck={false} onChange={(e) => onChange(e.target.value)} />;
    default:
      return (
        <input
          type={f.kind === "text" || f.kind === "secret" ? "text" : "number"}
          step={f.kind === "number" ? "any" : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

function FormButtons(props: { onDone(): void; onCancel(): void; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="actions">
      <Pressable className="button primary" disabled={props.disabled} onPress={props.onDone}>
        {t("auto.done")}
      </Pressable>
      <Pressable className="button" onPress={props.onCancel}>
        {t("auto.cancel")}
      </Pressable>
    </div>
  );
}
