// One choice out of a few named ones (a light's effect, an output's connection): a row of
// toggles that wraps, reachable with the TV remote.
import { cn } from "../../lib/utils";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { FOCUS_RING, useTvFocus } from "./focus";

interface Choice {
  id: string;
  label: string;
}

export interface ChoicesProps {
  /** Names the group for screen readers. */
  label: string;
  choices: readonly Choice[];
  selected: string | null;
  /** Called on every press, the selected choice's too. */
  onSelect(id: string): void;
  disabled?: boolean;
}

export function Choices({ label, choices, selected, onSelect, disabled }: ChoicesProps) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={selected ?? ""}
      variant="outline"
      size="sm"
      disabled={disabled}
      // norigin moves the TV's focus; Radix's own arrow keys would move a second one.
      rovingFocus={false}
      className="flex-wrap justify-start"
    >
      {choices.map((choice) => (
        <Item key={choice.id} choice={choice} disabled={disabled} onSelect={() => onSelect(choice.id)} />
      ))}
    </ToggleGroup>
  );
}

function Item({ choice, disabled, onSelect }: { choice: Choice; disabled?: boolean; onSelect(): void }) {
  const focus = useTvFocus<HTMLButtonElement>({ disabled });
  return (
    <ToggleGroupItem
      ref={focus.ref}
      {...focus.focusProps}
      value={choice.id}
      disabled={disabled}
      // Radix leaves out a press on the selected item; the caller hears every press.
      onClick={onSelect}
      className={cn("min-w-0 px-3", FOCUS_RING)}
    >
      <span className="truncate">{choice.label}</span>
    </ToggleGroupItem>
  );
}
