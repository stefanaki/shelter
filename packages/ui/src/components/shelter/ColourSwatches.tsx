// Colour swatches from a list of CSS colours in an entity's state (V5), one of them selected.
import { stateOf } from "../../hooks";
import type { Entity } from "../../host";
import { cn } from "../../lib/utils";
import { FOCUS_RING } from "./focus";

interface ColourSwatchesProps {
  entity: Entity;
  /** The state field that lists the colours. */
  list: string;
  label: string;
  selected: string | null;
  onSelect(colour: string): void;
  disabled?: boolean;
}

function coloursOf(entity: Entity, field: string): string[] {
  const value = stateOf<Record<string, unknown>>(entity)?.[field];
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

export function ColourSwatches({
  entity,
  list,
  label,
  selected,
  onSelect,
  disabled,
}: ColourSwatchesProps) {
  const colours = coloursOf(entity, list);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex min-w-0 flex-wrap gap-2"
    >
      {colours.map((colour) => (
        <Swatch
          key={colour}
          colour={colour}
          selected={colour.toLowerCase() === selected?.toLowerCase()}
          disabled={disabled}
          onSelect={() => onSelect(colour)}
        />
      ))}
    </div>
  );
}

function Swatch({
  colour,
  selected,
  disabled,
  onSelect,
}: {
  colour: string;
  selected: boolean;
  disabled?: boolean;
  onSelect(): void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={colour}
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
