// JSON: the fallback for a shape the form does not draw, in a monospace editor with Format.
import { BracketsCurlyIcon } from "@phosphor-icons/react";
import { z } from "zod";
import type { FormNode } from "../../wire.gen";
import { IconButton } from "../../components/shelter/IconButton";
import { Textarea } from "../../components/ui/textarea";
import { useForms } from "../context";
import { refuse, type Kind, type WidgetProps } from "../draft";
import { formatJson, parseJson, skeleton } from "./jsontext";

export function jsonKind<N extends FormNode>(): Kind<N, string> {
  return {
    layout: () => "field",
    draft: (_node, value) => JSON.stringify(value, null, 2),
    blank: () => "",
    isBlank: (draft) => draft.trim() === "",
    schema: (_node, { t }) =>
      z.string().transform((text, ctx) => {
        if (text.trim() === "") return refuse(ctx, t("form.required"));
        const parsed = parseJson(text);
        return parsed.ok
          ? parsed.value
          : refuse(
              ctx,
              t("form.jsonAt", { line: parsed.line, column: parsed.column }),
            );
      }),
    Widget: JsonWidget,
  };
}

function JsonWidget<N extends FormNode>({
  node,
  draft,
  onChange,
  id,
  describedBy,
  invalid,
}: WidgetProps<N, string>) {
  return (
    <JsonEditor
      node={node}
      value={draft}
      onChange={onChange}
      id={id}
      describedBy={describedBy}
      invalid={invalid}
    />
  );
}

interface JsonEditorProps {
  node: FormNode;
  value: string;
  onChange(text: string): void;
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}

/** JSON text for a node, with a skeleton of its required keys as the placeholder. */
export function JsonEditor({
  node,
  value,
  onChange,
  id,
  describedBy,
  invalid,
}: JsonEditorProps) {
  const { t, defs } = useForms();
  const format = () => {
    const formatted = formatJson(value);
    if (formatted !== null) onChange(formatted);
  };
  return (
    <div className="relative min-w-0">
      <Textarea
        id={id}
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        placeholder={JSON.stringify(skeleton(node, defs), null, 2)}
        className="pr-11 font-mono"
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <IconButton
        icon={BracketsCurlyIcon}
        label={t("form.format")}
        size="sm"
        className="absolute top-1 right-1"
        onClick={format}
      />
    </div>
  );
}
