import {
  ColourSwatches,
  hexTone,
  kelvinGradient,
  kelvinTone,
  RangeSlider,
  Stack,
  type CardSize,
  type Entity,
  type Tone,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { useT } from "./i18n";
import { isOffline } from "./calls";
import { PowerRow, useChoiceName, useOnText } from "./parts";
import type { Range } from "./types.gen";

const TEMP_STEP = 50;
// A light that says neither its colour nor its white still gives light: an incandescent's.
const PLAIN_WHITE = 2700;

type LightPart = "brightness" | "white" | "colour" | "more";
const ALL: ReadonlySet<LightPart> = new Set([
  "brightness",
  "white",
  "colour",
  "more",
]);

export function lightPartsFor(size: CardSize | null): ReadonlySet<LightPart> {
  if (size === null || size.h >= 4) return ALL;
  if (size.h >= 3) return new Set(["brightness", "white", "colour"]);
  return new Set(["brightness"]);
}

export interface LightLook {
  on?: boolean | null;
  brightness?: number | null;
  color?: string | null;
  color_temp?: number | null;
  color_temp_range?: Range | null;
  effect?: string | null;
  dims: boolean;
  colour: boolean;
}

export type LightPatch = Partial<Omit<LightLook, "dims" | "colour">>;

export interface LightChange {
  on?: boolean;
  brightness?: number;
  color?: string;
  color_temp?: number;
}

export function LightControls({
  entity,
  look,
  parts,
  pending,
  away = null,
  marks,
  set,
  more,
}: {
  entity: Entity;
  look: LightLook;
  parts: ReadonlySet<LightPart>;
  pending: boolean;
  away?: string | null;
  marks?: ReactNode;
  set(change: LightChange, patch: LightPatch): void;
  more?: ReactNode;
}) {
  const t = useT();
  const onText = useOnText();
  const effectName = useChoiceName("effect");
  const disabled = isOffline(entity);
  // Every change but the switch turns the light on.
  const change = (args: LightChange, patch: LightPatch = args) =>
    set(args, { on: true, ...patch });
  return (
    <Stack gap={3}>
      <PowerRow
        value={onText(look.on)}
        meta={away ?? (look.on ? describe(look, effectName) : undefined)}
        marks={marks}
        on={look.on}
        pending={pending}
        disabled={disabled}
        onChange={(on) => set({ on }, { on })}
      />
      {parts.has("brightness") && look.dims && (
        <RangeSlider
          entity={entity}
          label={t("light.brightness")}
          value={look.brightness ?? null}
          // Brightness 0 turns the light off; the switch does that.
          min={1}
          format={(b) => `${b}%`}
          disabled={disabled}
          fill={look.on ? "on" : "idle"}
          onCommit={(brightness) => change({ brightness })}
        />
      )}
      {parts.has("white") && look.color_temp_range && (
        <RangeSlider
          entity={entity}
          range="color_temp_range"
          label={t("light.colorTemp")}
          // No value in colour mode: the light shows a colour, not a white.
          value={look.color_temp ?? null}
          step={TEMP_STEP}
          format={(k) => `${k} K`}
          disabled={disabled}
          track={kelvinGradient(
            look.color_temp_range.min,
            look.color_temp_range.max,
          )}
          onCommit={(color_temp) =>
            change({ color_temp }, { color_temp, color: null, effect: null })
          }
        />
      )}
      {parts.has("colour") && look.colour && (
        // The SDK's light colours, which a bulb renders well, and any other (D5).
        <ColourSwatches
          label={t("light.color")}
          selected={look.color ?? null}
          custom
          disabled={disabled}
          onSelect={(color) =>
            change({ color }, { color, color_temp: null, effect: null })
          }
        />
      )}
      {parts.has("more") && more}
    </Stack>
  );
}

function describe(
  look: LightLook,
  effectName: (effect: string) => string,
): string | undefined {
  if (look.effect) return effectName(look.effect);
  if (look.color_temp != null) return `${look.color_temp} K`;
  return undefined;
}

export function lightTone(look: LightLook): Tone | null {
  if (!look.on) return null;
  const level = look.brightness == null ? undefined : look.brightness / 100;
  return (
    (look.color ? hexTone(look.color, level) : null) ??
    kelvinTone(look.color_temp ?? PLAIN_WHITE, level)
  );
}
