import { PlusIcon } from "@phosphor-icons/react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { useEffect, useRef, type RefObject } from "react";
import {
  colourName,
  LIGHT_COLOURS,
  sameColour,
  type NamedColour,
} from "../../colours";
import { stateOf } from "../../hooks";
import type { Entity } from "../../host";
import { useSdkT } from "../../i18n";
import { cn, FOCUS_RING } from "../../lib/utils";

type ColourSwatchesProps = {
  label: string;
  /** The colour shown now; a swatch near it (`sameColour`) is the chosen one. */
  selected: string | null;
  onSelect(colour: string): void;
  disabled?: boolean;
  /** One swatch more, which opens the system's colour picker for any colour; it shows the
   * colour chosen while no swatch is it. */
  custom?: boolean;
} & (
  | {
      entity: Entity;
      /** The state field that lists the colours. */
      list: string;
    }
  // Without a list, a light's colours (LIGHT_COLOURS).
  | { entity?: undefined; list?: undefined }
);

function coloursOf(entity: Entity, field: string): string[] {
  const value = stateOf<Record<string, unknown>>(entity)?.[field];
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

export function ColourSwatches({
  label,
  selected,
  onSelect,
  disabled,
  custom = false,
  ...source
}: ColourSwatchesProps) {
  const t = useSdkT();
  const listed: readonly NamedColour[] = source.entity
    ? coloursOf(source.entity, source.list).map((hex) => ({
        hex,
        name: colourName(hex) ?? "white",
      }))
    : LIGHT_COLOURS;
  const colours = named(listed, t);
  const chosen =
    selected === null
      ? null
      : (colours.find((c) => sameColour(c.hex, selected))?.hex ?? null);
  // Two swatches may share a colour, so each is its place.
  const at = colours.findIndex((c) => c.hex === chosen);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {/* One Tab stop; the arrows move the choice (the ARIA radio group). */}
      <RadioGroupPrimitive.Root
        aria-label={label}
        value={at < 0 ? "" : String(at)}
        onValueChange={(i) => {
          const c = colours[Number(i)];
          if (c) onSelect(c.hex);
        }}
        disabled={disabled}
        orientation="horizontal"
        className="flex min-w-0 flex-wrap gap-2"
      >
        {colours.map(({ hex, label: name }, i) => (
          <Swatch
            key={`${i}-${hex}`}
            value={String(i)}
            colour={hex}
            name={name}
            selected={i === at}
          />
        ))}
      </RadioGroupPrimitive.Root>
      {custom && (
        <CustomSwatch
          // A colour the swatches do not hold is the custom one's.
          colour={chosen === null ? selected : null}
          disabled={disabled}
          label={t("colour.custom")}
          onPick={onSelect}
        />
      )}
    </div>
  );
}

/** Each colour with the name it is read out by: two that share a hue's name are told apart
 * by their place ("Red 1", "Red 2"). */
function named(colours: readonly NamedColour[], t: ReturnType<typeof useSdkT>) {
  const count = new Map<string, number>();
  for (const c of colours) count.set(c.name, (count.get(c.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return colours.map((c) => {
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    const name = t(`colour.${c.name}`);
    return {
      hex: c.hex,
      label: count.get(c.name)! > 1 ? t("colour.nth", { name, n }) : name,
    };
  });
}

function Swatch({
  value,
  colour,
  name,
  selected,
}: {
  value: string;
  colour: string;
  name: string;
  selected: boolean;
}) {
  return (
    <RadioGroupPrimitive.Item
      value={value}
      aria-label={name}
      title={name}
      className={cn(
        "h-8 w-8 rounded-full border-2 border-border transition-transform disabled:opacity-50",
        selected && "border-foreground",
        FOCUS_RING,
      )}
      // The colour is data from the device, not a style choice.
      style={{ background: colour }}
    />
  );
}

/** Calls `onPick` with a colour input's value once its picker closes. React's onChange
 * fires on every move; the native change event fires on the close. */
function usePicked(
  input: RefObject<HTMLInputElement | null>,
  onPick: (colour: string) => void,
) {
  const picked = useRef(onPick);
  picked.current = onPick;
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    const change = () => picked.current(node.value);
    node.addEventListener("change", change);
    return () => node.removeEventListener("change", change);
  }, [input]);
}

/** A swatch that opens the system's colour picker and reports the colour once it closes. */
function CustomSwatch({
  colour,
  disabled,
  label,
  onPick,
}: {
  colour: string | null;
  disabled?: boolean;
  label: string;
  onPick(colour: string): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  usePicked(input, onPick);
  useEffect(() => {
    if (input.current && colour) input.current.value = colour;
  }, [colour]);
  return (
    // A label, so a tap anywhere on it opens the picker.
    <label
      title={label}
      className={cn(
        "relative flex cursor-pointer h-8 w-8 items-center justify-center rounded-full border-2 text-muted-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background",
        colour ? "border-foreground" : "border-dashed border-border",
        disabled && "opacity-50",
      )}
      // The colour picked is data, not a style choice.
      style={colour ? { background: colour } : undefined}
    >
      {!colour && <PlusIcon aria-hidden className="size-4" />}
      <input
        ref={input}
        type="color"
        aria-label={label}
        defaultValue={colour ?? "#ffffff"}
        disabled={disabled}
        className="absolute inset-0 h-full w-full cursor-pointer rounded-full opacity-0 disabled:cursor-not-allowed"
      />
    </label>
  );
}
