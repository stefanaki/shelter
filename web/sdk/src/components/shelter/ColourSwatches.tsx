// Colour swatches from one of an entity's `options` (CSS colours), one of them selected.
import type { EntityOut } from "../../api.gen";
import { cn } from "../../lib/utils";
import { FOCUS_RING, useTvFocus } from "./focus";

export interface ColourSwatchesProps {
  entity: EntityOut;
  /** The key in `entity.options` that lists the colours. */
  option: string;
  label: string;
  selected: string | null;
  onSelect(colour: string): void;
  disabled?: boolean;
}

export function ColourSwatches({ entity, option, label, selected, onSelect, disabled }: ColourSwatchesProps) {
  const colours = entity.options[option] ?? [];
  return (
    <div role="radiogroup" aria-label={label} className="flex min-w-0 flex-wrap gap-2">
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

function Swatch({ colour, selected, disabled, onSelect }: { colour: string; selected: boolean; disabled?: boolean; onSelect(): void }) {
  const focus = useTvFocus<HTMLButtonElement>({ disabled });
  return (
    <button
      ref={focus.ref}
      {...focus.focusProps}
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
