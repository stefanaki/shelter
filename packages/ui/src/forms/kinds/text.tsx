// Text: an input of its format's type, or a textarea that grows for multiline text and code.
import type { HTMLInputTypeAttribute } from "react";
import { z } from "zod";
import type { TextFormat, TextNode } from "../../wire.gen";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { cn } from "../../lib/utils";
import { refuse, type Kind, type WidgetProps } from "../draft";
import { SuggestInput } from "../suggest";
import { rangeText } from "./limits";

const INPUT_TYPE: Partial<Record<TextFormat, HTMLInputTypeAttribute>> = {
  url: "url",
  email: "email",
  date: "date",
  time: "time",
};
const VERBATIM: ReadonlySet<TextFormat> = new Set([
  "url",
  "email",
  "ip",
  "path",
  "code",
  "duration",
]);

const IPV4 =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const ZONE = String.raw`(?:Z|[+-]\d{2}:?\d{2})?`;
const CLOCK = String.raw`\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?`;
const N = String.raw`\d+(?:[.,]\d+)?`;
const TIME = new RegExp(`^${CLOCK}${ZONE}$`, "i");
const DATETIME = new RegExp(
  String.raw`^\d{4}-\d{2}-\d{2}[T ]${CLOCK}${ZONE}$`,
  "i",
);
const ISO_DURATION = new RegExp(
  String.raw`^-?P(?=\d|T\d)(?:${N}Y)?(?:${N}M)?(?:${N}W)?(?:${N}D)?(?:T(?=\d)(?:${N}H)?(?:${N}M)?(?:${N}S)?)?$`,
  "i",
);
const CLOCK_DURATION = /^-?(?:\d+ days?, )?\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

// The browser's part of the checks; the hub checks the rest.
const CHECK: Partial<Record<TextFormat, (text: string) => boolean>> = {
  url: (text) => {
    try {
      return Boolean(new URL(text));
    } catch {
      return false;
    }
  },
  email: (text) => /^[^\s@]+@[^\s@]+$/.test(text),
  ip: (text) => IPV4.test(text) || /^[0-9a-f:.]*:[0-9a-f:.]*$/i.test(text),
  date: (text) => /^\d{4}-\d{2}-\d{2}$/.test(text),
  time: (text) => TIME.test(text),
  datetime: (text) => DATETIME.test(text),
  // pydantic reads ISO 8601, a clock ("1:30:00", "2 days, 1:30:00") or seconds.
  duration: (text) =>
    ISO_DURATION.test(text) ||
    CLOCK_DURATION.test(text) ||
    /^-?\d+(?:\.\d+)?$/.test(text),
};

function matches(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, "u").test(text);
  } catch {
    return true; // a Python-only pattern: the hub checks it
  }
}

// A date or time input blanks a value it cannot show (a zone, microseconds): such a value opens as JSON.
const SHOWN: Partial<Record<TextFormat, RegExp>> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  time: /^\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/,
};

const multiline = (node: TextNode) =>
  node.format === "multiline" || node.format === "code";

export const textKind: Kind<TextNode, string> = {
  layout: () => "field",
  draft: (node, value) =>
    typeof value === "string" &&
    (value === "" || (SHOWN[node.format]?.test(value) ?? true))
      ? value
      : undefined,
  blank: () => "",
  isBlank: (draft) => draft === "",
  schema: (node, { t, required }) =>
    z.string().transform((text, ctx) => {
      if (text === "" && required) return refuse(ctx, t("form.required"));
      // pydantic counts characters, not UTF-16 units.
      const length = [...text].length;
      if (node.min_length !== null && length < node.min_length)
        return refuse(ctx, t("form.minLength", { min: node.min_length }));
      if (node.max_length !== null && length > node.max_length)
        return refuse(ctx, t("form.maxLength", { max: node.max_length }));
      if (node.pattern !== null && !matches(node.pattern, text))
        return refuse(ctx, t("form.pattern"));
      const check = CHECK[node.format];
      if (check && !check(text)) return refuse(ctx, t("form.pattern"));
      return text;
    }),
  limits: (node, t) => {
    const range = rangeText(t, { min: node.min_length, max: node.max_length });
    return range === null ? null : t("form.characters", { range });
  },
  Widget: TextWidget,
};

function TextWidget({
  node,
  draft,
  onChange,
  id,
  describedBy,
  invalid,
  placeholder,
  inner,
}: WidgetProps<TextNode, string>) {
  const shared = {
    id,
    value: draft,
    placeholder: placeholder ?? undefined,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    spellCheck: VERBATIM.has(node.format) ? false : undefined,
    autoCapitalize: VERBATIM.has(node.format) ? "off" : undefined,
  };
  if (multiline(node)) {
    return (
      <Textarea
        {...shared}
        rows={3}
        className={cn(node.format === "code" && "font-mono")}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (node.suggest !== null) {
    const { value, ...input } = shared;
    return (
      <SuggestInput
        path={inner.path}
        value={value}
        onChange={onChange}
        input={{ ...input, type: INPUT_TYPE[node.format] ?? "text" }}
      />
    );
  }
  return (
    <Input
      {...shared}
      type={INPUT_TYPE[node.format] ?? "text"}
      step={node.format === "time" ? 1 : undefined}
      autoComplete="off"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
