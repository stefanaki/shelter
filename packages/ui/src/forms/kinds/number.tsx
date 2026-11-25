// A number: an input with its unit inside, its range on the line under it.
import { z } from "zod";
import type { NumberNode } from "../../wire.gen";
import { Input } from "../../components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "../../components/ui/input-group";
import { refuse, type Kind, type WidgetProps } from "../draft";
import { rangeText } from "./limits";

const STEP_TOLERANCE = 1e-9;
const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export const numberKind: Kind<NumberNode, string> = {
  layout: () => "field",
  draft: (_node, value) =>
    typeof value === "number" ? String(value) : undefined,
  blank: () => "",
  isBlank: (draft) => draft.trim() === "",
  schema: (node, { t }) =>
    z.string().transform((raw, ctx) => {
      const text = raw.trim();
      if (text === "") return refuse(ctx, t("form.required"));
      // Number() also reads "0x10" and "Infinity", which the hub does not.
      const n = DECIMAL.test(text) ? Number(text) : NaN;
      if (!Number.isFinite(n)) return refuse(ctx, t("form.number"));
      if (node.integer && !Number.isInteger(n))
        return refuse(ctx, t("form.integer"));
      if (node.minimum !== null && n < node.minimum)
        return refuse(ctx, t("form.min", { min: node.minimum }));
      if (node.maximum !== null && n > node.maximum)
        return refuse(ctx, t("form.max", { max: node.maximum }));
      if (node.exclusive_minimum !== null && n <= node.exclusive_minimum)
        return refuse(ctx, t("form.above", { min: node.exclusive_minimum }));
      if (node.exclusive_maximum !== null && n >= node.exclusive_maximum)
        return refuse(ctx, t("form.below", { max: node.exclusive_maximum }));
      const step = node.multiple_of;
      if (
        step !== null &&
        Math.abs(n / step - Math.round(n / step)) > STEP_TOLERANCE
      )
        return refuse(ctx, t("form.multipleOf", { step }));
      return n;
    }),
  limits: (node, t) => {
    const range = rangeText(t, {
      min: node.minimum,
      max: node.maximum,
      above: node.exclusive_minimum,
      below: node.exclusive_maximum,
    });
    return range !== null && node.unit ? `${range} ${node.unit}` : range;
  },
  Widget: NumberWidget,
};

function NumberWidget({
  node,
  draft,
  onChange,
  id,
  describedBy,
  invalid,
  placeholder,
}: WidgetProps<NumberNode, string>) {
  // A phone's number pad has no minus sign.
  const signed = (node.minimum ?? node.exclusive_minimum ?? -1) < 0;
  const input = {
    id,
    value: draft,
    inputMode: signed ? undefined : node.integer ? "numeric" : "decimal",
    placeholder: placeholder ?? undefined,
    autoComplete: "off",
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  } as const;
  if (!node.unit) return <Input {...input} />;
  return (
    <InputGroup>
      <InputGroupInput {...input} />
      <InputGroupAddon align="inline-end">
        <InputGroupText>{node.unit}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}
