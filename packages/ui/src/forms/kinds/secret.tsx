// A secret: kept, replaced or cleared. The hub never sends a secret's value: a held one is one
// line, "Password · Saved [Replace]", and a managed one "Account · Connected [Disconnect]".
import { XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { z } from "zod";
import type { SecretNode } from "../../wire.gen";
import { IconButton } from "../../components/shelter/IconButton";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { useForms } from "../context";
import {
  refuse,
  type Kind,
  type SecretDraft,
  type WidgetProps,
} from "../draft";

/** The draft of a secret the hub holds: kept until the person replaces or clears it. */
export const HELD: SecretDraft = { held: true, text: null };

const kept = (draft: SecretDraft) => draft.held && draft.text === null;

export const secretKind: Kind<SecretNode, SecretDraft> = {
  layout: (node, draft) =>
    node.managed || (draft && kept(draft)) ? "line" : "field",
  // Replaced or cleared: a held secret that is kept has not changed.
  ownState: {
    changed: (draft, state) =>
      state === "null" ? draft.held : state === "value" && !!draft.text,
  },
  draft: (_node, value) =>
    typeof value === "string" ? { held: false, text: value } : undefined,
  blank: () => ({ held: false, text: "" }),
  isBlank: (draft) => !draft.held && draft.text === "",
  schema: (node, { t, required }) =>
    z.custom<SecretDraft>().transform((draft, ctx) => {
      if (draft.text) return draft.text;
      // Left out, the hub keeps the secret it holds; a Replace left empty keeps it too.
      if (draft.held || !required) return undefined;
      return node.nullable ? null : refuse(ctx, t("form.required"));
    }),
  Widget: SecretWidget,
};

function SecretWidget({
  node,
  draft,
  onChange,
  state,
  clear,
  id,
  labelId,
  describedBy,
  invalid,
}: WidgetProps<SecretNode, SecretDraft>) {
  const { t } = useForms();
  const keep = () => onChange({ held: draft.held, text: null });
  const line = (status: string, buttons: ReactNode) => (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
    >
      <span className="text-sm text-muted-foreground">{status}</span>
      {buttons}
    </div>
  );
  const button = (label: string, onClick: () => void) => (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      {label}
    </Button>
  );

  if (state === "null" && draft.held)
    return line(
      t(node.managed ? "form.disconnecting" : "form.clearing"),
      button(t("form.undo"), keep),
    );
  if (node.managed) {
    const connected = state !== "null" && (kept(draft) || !!draft.text);
    return line(
      t(connected ? "form.connected" : "form.notConnected"),
      connected && clear ? button(t("form.disconnect"), clear) : null,
    );
  }
  if (kept(draft)) {
    return line(
      t("form.saved"),
      <>
        {button(t("form.replace"), () => onChange({ held: true, text: "" }))}
        {clear ? button(t("form.clear"), clear) : null}
      </>,
    );
  }
  const input = {
    id,
    value: draft.text ?? "",
    spellCheck: false,
    autoCapitalize: "off",
    autoComplete: "new-password",
    autoFocus: draft.held,
    placeholder: draft.held ? t("form.newSecret") : undefined,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    onChange: (e: { target: { value: string } }) =>
      onChange({ held: draft.held, text: e.target.value }),
  } as const;
  return (
    <div className="flex min-w-0 items-start gap-2">
      {node.multiline ? (
        <Textarea {...input} rows={3} className="font-mono" />
      ) : (
        <Input {...input} type="password" />
      )}
      {draft.held ? (
        <IconButton icon={XIcon} label={t("form.keepSecret")} onClick={keep} />
      ) : null}
    </div>
  );
}
