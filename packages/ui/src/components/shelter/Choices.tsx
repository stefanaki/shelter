// A few named choices (a light's effect, an output's connection, an automation's days): a row
// of toggles that wraps. One of them, or with `multiple` any.
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { FOCUS_RING } from "./focus";

interface Choice {
  id: string;
  label: string;
  /** Read out in place of a short label ("Monday" for "Mon"). */
  name?: string;
}

interface Common {
  /** Names the group for screen readers. */
  label: string;
  /** A visible label's id, which names the group instead. */
  labelledBy?: string;
  /** The id of text that describes the group (a form field's help). */
  describedBy?: string;
  choices: readonly Choice[];
  /** Called on every press, the selected choice's too. */
  onSelect(id: string): void;
  disabled?: boolean;
}

type ChoicesProps = Common &
  (
    | { multiple?: false; selected: string | null }
    | { multiple: true; selected: readonly string[] }
  );

export function Choices({
  label,
  labelledBy,
  describedBy,
  choices,
  onSelect,
  disabled,
  ...pick
}: ChoicesProps) {
  const shared = {
    "aria-label": labelledBy ? undefined : label,
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    variant: "outline",
    size: "sm",
    // Apart, not joined: the row wraps.
    spacing: 1,
    disabled,
    className: "flex-wrap justify-start",
  } as const;
  const items = choices.map((choice) => (
    <Item
      key={choice.id}
      choice={choice}
      disabled={disabled}
      onSelect={() => onSelect(choice.id)}
    />
  ));
  return pick.multiple ? (
    <ToggleGroup
      type="multiple"
      role="group"
      value={[...pick.selected]}
      {...shared}
    >
      {items}
    </ToggleGroup>
  ) : (
    <ToggleGroup type="single" value={pick.selected ?? ""} {...shared}>
      {items}
    </ToggleGroup>
  );
}

function Item({
  choice,
  disabled,
  onSelect,
}: {
  choice: Choice;
  disabled?: boolean;
  onSelect(): void;
}) {
  return (
    <ToggleGroupItem
      value={choice.id}
      aria-label={choice.name}
      disabled={disabled}
      // Radix leaves out a press on the selected item; the caller hears every press.
      onClick={onSelect}
      className={FOCUS_RING}
    >
      <span className="truncate">{choice.label}</span>
    </ToggleGroupItem>
  );
}
