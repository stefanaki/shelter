import { PlusIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import {
  colourName,
  LIGHT_COLOURS,
  sameColour,
  type NamedColour,
} from "../../colours";
import { stateOf } from "../../hooks";
import type { Entity } from "../../host";
import { useSdkT } from "../../i18n";
import { cn } from "../../lib/utils";
import { FOCUS_RING } from "../../lib/utils";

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
  const colours: readonly NamedColour[] = source.entity
    ? coloursOf(source.entity, source.list).map((hex) => ({
        hex,
        name: colourName(hex) ?? "white",
      }))
    : LIGHT_COLOURS;
  const chosen =
    selected === null
      ? null
      : (colours.find((c) => sameColour(c.hex, selected))?.hex ?? null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div
        role="radiogroup"
        aria-label={label}
        className="flex min-w-0 flex-wrap gap-2"
      >
        {colours.map(({ hex, name }) => (
          <Swatch
            key={hex}
            colour={hex}
            name={t(`colour.${name}`)}
            selected={hex === chosen}
            disabled={disabled}
            onSelect={() => onSelect(hex)}
          />
        ))}
      </div>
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

function Swatch({
  colour,
  name,
  selected,
  disabled,
  onSelect,
}: {
  colour: string;
  name: string;
  selected: boolean;
  disabled?: boolean;
  onSelect(): void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={name}
      title={name}
      disabled={disabled}
      onClick={onSelect}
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
  const picked = useRef(onPick);
  picked.current = onPick;
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    // React's onChange fires on every move; the native event fires when the picker closes.
    const change = () => picked.current(node.value);
    node.addEventListener("change", change);
    return () => node.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (input.current && colour) input.current.value = colour;
  }, [colour]);
  return (
    <span
      title={label}
      className={cn(
        "relative flex h-8 w-8 items-center justify-center rounded-full border-2 text-muted-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background",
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
    </span>
  );
}
