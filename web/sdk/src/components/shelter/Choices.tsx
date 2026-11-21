// A few named choices (a light's effect, an output's connection, an automation's days): a row
// of toggles that wraps, reachable with the TV remote. One of them, or with `multiple` any.
import { cn } from "../../lib/utils";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { FOCUS_RING, useTvFocus } from "./focus";

interface Choice {
  id: string;
  label: string;
  /** Read out in place of a short label ("Monday" for "Mon"). */
  name?: string;
}

interface Common {
  /** Names the group for screen readers. */
  label: string;
  choices: readonly Choice[];
  /** Called on every press, the selected choice's too. */
  onSelect(id: string): void;
  disabled?: boolean;
}

export type ChoicesProps = Common & ({ multiple?: false; selected: string | null } | { multiple: true; selected: readonly string[] });

export function Choices({ label, choices, onSelect, disabled, ...pick }: ChoicesProps) {
  const shared = {
    "aria-label": label,
    variant: "outline",
    size: "sm",
    disabled,
    // norigin moves the TV's focus; Radix's own arrow keys would move a second one.
    rovingFocus: false,
    className: "flex-wrap justify-start",
  } as const;
  const items = choices.map((choice) => (
    <Item key={choice.id} choice={choice} disabled={disabled} onSelect={() => onSelect(choice.id)} />
  ));
  return pick.multiple ? (
    <ToggleGroup type="multiple" role="group" value={[...pick.selected]} {...shared}>
      {items}
    </ToggleGroup>
  ) : (
    <ToggleGroup type="single" value={pick.selected ?? ""} {...shared}>
      {items}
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
      aria-label={choice.name}
      disabled={disabled}
      // Radix leaves out a press on the selected item; the caller hears every press.
      onClick={onSelect}
      className={cn("min-w-0 px-3", FOCUS_RING)}
    >
      <span className="truncate">{choice.label}</span>
    </ToggleGroupItem>
  );
}
