import { useSdkT } from "../../i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { FOCUS_RING } from "../../lib/utils";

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

/** More single choices than this are a Select: a wall of chips reads as noise (D15). */
export const MAX_CHIPS = 6;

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
  if (!pick.multiple && choices.length > MAX_CHIPS)
    return (
      <ChoiceSelect
        label={label}
        labelledBy={labelledBy}
        describedBy={describedBy}
        choices={choices}
        selected={pick.selected}
        disabled={disabled}
        onSelect={onSelect}
      />
    );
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

function ChoiceSelect({
  label,
  labelledBy,
  describedBy,
  choices,
  selected,
  disabled,
  onSelect,
}: Omit<Common, "onSelect"> & {
  selected: string | null;
  onSelect(id: string): void;
}) {
  const t = useSdkT();
  return (
    // An empty value shows the placeholder: Radix keeps "" for no selection.
    <Select value={selected ?? ""} onValueChange={onSelect} disabled={disabled}>
      <SelectTrigger
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className="w-full min-w-0"
      >
        <SelectValue placeholder={t("form.choose")} />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem
            key={choice.id}
            value={choice.id}
            aria-label={choice.name}
          >
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
