// A boolean: a switch at the right of its row; `bool | None` is Default, None, On or Off.
import { z } from "zod";
import type { BooleanNode } from "../../wire.gen";
import { Choices } from "../../components/shelter/Choices";
import { Switch } from "../../components/ui/switch";
import { useForms } from "../context";
import { refuse, type Kind, type WidgetProps } from "../draft";

type Pick = "default" | "none" | "on" | "off";

export const booleanKind: Kind<BooleanNode, boolean | null> = {
  layout: (node) => (node.nullable ? "group" : "row"),
  draft: (_node, value) => (typeof value === "boolean" ? value : undefined),
  blank: (node) => (node.nullable ? null : false),
  isBlank: (draft) => draft === null,
  schema: (_node, { t }) =>
    z
      .custom<boolean | null>()
      .transform((draft, ctx) => draft ?? refuse(ctx, t("form.required"))),
  Widget: BooleanWidget,
};

function BooleanWidget(props: WidgetProps<BooleanNode, boolean | null>) {
  const {
    node,
    draft,
    onChange,
    state,
    reset,
    fallback,
    id,
    label,
    labelId,
    describedBy,
    invalid,
  } = props;
  const { t } = useForms();
  if (!node.nullable) {
    return (
      <Switch
        id={id}
        checked={draft === true}
        onCheckedChange={onChange}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
      />
    );
  }
  // Default stands for null when null is the default; otherwise None is a choice of its own.
  const picks: Pick[] = [
    ...(reset ? ["default" as const] : []),
    ...(fallback?.value === null ? [] : ["none" as const]),
    "on",
    "off",
  ];
  const empty: Pick = picks.includes("none") ? "none" : "default";
  const selected: Pick =
    state === "unset"
      ? "default"
      : draft === null
        ? empty
        : draft
          ? "on"
          : "off";
  const select = (pick: string) => {
    if (pick === "default") reset?.();
    else onChange(pick === "none" ? null : pick === "on");
  };
  const names: Record<Pick, string> = {
    default: t("form.default"),
    none: t("form.none"),
    on: t("form.on"),
    off: t("form.off"),
  };
  return (
    <Choices
      label={label}
      labelledBy={labelId}
      describedBy={describedBy}
      choices={picks.map((pick) => ({ id: pick, label: names[pick] }))}
      selected={selected}
      onSelect={select}
    />
  );
}
