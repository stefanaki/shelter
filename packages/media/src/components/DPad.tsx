// A remote's round direction pad, OK in the centre (docs/ui.md §11). The arrows repeat while
// held; OK does not.
import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretUpIcon,
  RadioButtonIcon,
  type Icon as IconType,
} from "@phosphor-icons/react";
import { IconButton } from "@shelter/sdk";

export type DPadKey = "up" | "down" | "left" | "right" | "ok";

export interface DPadProps {
  /** Names the pad for screen readers. */
  label: string;
  /** Each key's tooltip and accessible name: the remote key it presses. */
  keys: Readonly<Record<DPadKey, string>>;
  onPress(key: DPadKey): void;
  disabled?: boolean;
}

const PLACES: readonly [DPadKey, IconType, string][] = [
  ["up", CaretUpIcon, "col-start-2 row-start-1"],
  ["left", CaretLeftIcon, "col-start-1 row-start-2"],
  ["ok", RadioButtonIcon, "col-start-2 row-start-2"],
  ["right", CaretRightIcon, "col-start-3 row-start-2"],
  ["down", CaretDownIcon, "col-start-2 row-start-3"],
];

export function DPad({ label, keys, onPress, disabled }: DPadProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid shrink-0 grid-cols-3 grid-rows-3 rounded-full bg-secondary p-2"
    >
      {PLACES.map(([key, icon, place]) => (
        <IconButton
          key={key}
          icon={icon}
          label={keys[key]}
          size="lg"
          variant={key === "ok" ? "outline" : "ghost"}
          repeat={key !== "ok"}
          disabled={disabled}
          onClick={() => onPress(key)}
          className={`${place} rounded-full`}
        />
      ))}
    </div>
  );
}
