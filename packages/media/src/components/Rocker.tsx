// A remote's vertical rocker, as for volume or channel (docs/ui.md §11): up on top, its name
// in the middle, down below. Both keys repeat while held.
import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { IconButton } from "@shelter/sdk";

export type RockerKey = "up" | "down";

export interface RockerProps {
  /** What it changes ("vol", "ch"): shown between the keys, and the group's name. */
  label: string;
  /** Each key's tooltip and accessible name: the remote key it presses. */
  keys: Readonly<Record<RockerKey, string>>;
  onPress(key: RockerKey): void;
  disabled?: boolean;
}

export function Rocker({ label, keys, onPress, disabled }: RockerProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 flex-col items-center rounded-full bg-secondary p-1"
    >
      <IconButton
        icon={PlusIcon}
        label={keys.up}
        size="lg"
        repeat
        disabled={disabled}
        onClick={() => onPress("up")}
        className="rounded-full"
      />
      <span
        aria-hidden
        className="select-none text-xs font-medium text-muted-foreground"
      >
        {label}
      </span>
      <IconButton
        icon={MinusIcon}
        label={keys.down}
        size="lg"
        repeat
        disabled={disabled}
        onClick={() => onPress("down")}
        className="rounded-full"
      />
    </div>
  );
}
