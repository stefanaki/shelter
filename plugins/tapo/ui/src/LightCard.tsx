// A Tapo light: the switch, then brightness, white, colour and effects as the card grows; all
// of them in the detail. Bounds and colours come from the light's state, as the device
// reports them.
import {
  Choices,
  ColourInput,
  ColourSwatches,
  hexTone,
  Inline,
  isLive,
  kelvinTone,
  operations,
  RangeSlider,
  Stack,
  stateOf,
  Switch,
  Text,
  type CardSize,
  type Entity,
  type Range,
  type Tone,
} from "@shelter/sdk";
import { useT } from "./i18n";
import type { LightState, TapoLightSetArgs, TapoOperations } from "./types.gen";

const tapo = operations<TapoOperations>();

// Not empty: a toggle group reads an empty value as no selection.
const NO_EFFECT = "__none";
const TEMP_STEP = 100;
// A bulb that reports neither colour nor white still gives light: an incandescent's white.
const PLAIN_WHITE = 2700;

type Part = "brightness" | "white" | "colour" | "effects";
const ALL: ReadonlySet<Part> = new Set([
  "brightness",
  "white",
  "colour",
  "effects",
]);

/** What a card of `size` has room for, below the switch. */
export function partsFor(size: CardSize): ReadonlySet<Part> {
  if (size.h >= 4) return ALL;
  if (size.h >= 3) return new Set(["brightness", "white", "colour"]);
  return new Set(["brightness"]);
}

export function LightCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  return <LightControls entity={entity} parts={partsFor(size)} />;
}

export function LightDetail({ entity }: { entity: Entity }) {
  return <LightControls entity={entity} parts={ALL} />;
}

function LightControls({
  entity,
  parts,
}: {
  entity: Entity;
  parts: ReadonlySet<Part>;
}) {
  const t = useT();
  const v = stateOf<LightState>(entity);
  if (!v) return null;
  // A restored value may be out of date, but the light may well answer.
  const disabled = entity.state?.status === "offline";
  const temps = v.color_temp_range;
  const white = temps ? middleWhite(temps) : null;
  const colors = v.colors ?? [];
  const effects = v.effects ?? [];

  // The switch turns it on or off; every other change turns it on.
  const set = (
    args: Omit<TapoLightSetArgs, "on">,
    patch: Partial<LightState> = args,
  ) =>
    void tapo
      .call(entity.id, "tapo.light.set", args, {
        optimistic: { entityId: entity.id, patch: { on: true, ...patch } },
      })
      .catch(() => undefined);
  const setColor = (color: string) =>
    set({ color }, { color, color_temp: null, effect: null });
  const toggle = () =>
    void tapo
      .call(
        entity.id,
        "tapo.light.toggle",
        {},
        { optimistic: { entityId: entity.id, patch: { on: !v.on } } },
      )
      .catch(() => undefined);
  const stopEffect = () => {
    if (v.color) setColor(v.color);
    else if (white != null)
      set({ color_temp: v.color_temp ?? white }, { effect: null });
  };
  const color = v.color && !v.effect ? v.color : null;

  return (
    <Stack gap={3}>
      <Inline justify="between" gap={3}>
        <Stack gap={0}>
          <Text role="value">{v.on ? t("light.on") : t("light.off")}</Text>
          {v.on && v.effect && (
            <Text role="meta" truncate>
              {v.effect}
            </Text>
          )}
        </Stack>
        <Switch
          checked={v.on}
          disabled={disabled}
          aria-label={t("light.power")}
          onCheckedChange={toggle}
        />
      </Inline>
      {parts.has("brightness") && v.brightness_range && (
        <RangeSlider
          entity={entity}
          range="brightness_range"
          label={t("light.brightness")}
          value={v.brightness ?? v.brightness_range.max}
          // Brightness 0 turns the light off; the switch does that.
          min={1}
          format={(b) => `${b}%`}
          disabled={disabled}
          onCommit={(brightness) => set({ brightness })}
        />
      )}
      {parts.has("white") && temps && (
        <RangeSlider
          entity={entity}
          range="color_temp_range"
          label={t("light.colorTemp")}
          // No value in colour mode: the light shows a colour, not a white.
          value={v.color_temp ?? null}
          step={TEMP_STEP}
          format={(k) => `${k} K`}
          disabled={disabled}
          onCommit={(color_temp) =>
            set({ color_temp }, { color_temp, color: null, effect: null })
          }
        />
      )}
      {parts.has("colour") && v.features.color && colors.length > 0 && (
        <ColourSwatches
          entity={entity}
          list="colors"
          label={t("light.color")}
          selected={color ? nearestColor(color, colors) : null}
          disabled={disabled}
          onSelect={setColor}
        />
      )}
      {parts.has("colour") && v.features.color && colors.length === 0 && (
        <ColourInput
          label={t("light.color")}
          value={color ?? "#ffffff"}
          disabled={disabled}
          onPick={setColor}
        />
      )}
      {parts.has("effects") && effects.length > 0 && (
        <Stack gap={1.5}>
          <Text role="body">{t("light.effect")}</Text>
          <Choices
            label={t("light.effect")}
            choices={[
              { id: NO_EFFECT, label: t("light.noEffect") },
              ...effects.map((e) => ({ id: e, label: e })),
            ]}
            selected={v.effect ?? NO_EFFECT}
            disabled={disabled || !isLive(entity)}
            onSelect={(effect) =>
              effect === NO_EFFECT ? stopEffect() : set({ effect })
            }
          />
        </Stack>
      )}
    </Stack>
  );
}

/** A light that is on: its colour, or its white, at its brightness (docs/ui.md U19). */
export function lightTone(entity: Entity): Tone | null {
  const v = stateOf<LightState>(entity);
  if (!v?.on) return null;
  const level =
    v.brightness == null
      ? undefined
      : v.brightness / (v.brightness_range?.max ?? 100);
  return (
    (v.color ? hexTone(v.color, level) : null) ??
    kelvinTone(v.color_temp ?? PLAIN_WHITE, level)
  );
}

/** The white in the middle of the light's range, on the slider's step (counted from its min). */
export function middleWhite(range: Range): number {
  const steps = Math.round((range.max - range.min) / 2 / TEMP_STEP);
  return Math.min(range.max, range.min + steps * TEMP_STEP);
}

/** #rrggbb -> [hue 0-360, saturation 0-100], like the plugin's Python side. */
function hexToHs(hex: string): [number, number] {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  ) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [(Math.round(h * 60) + 360) % 360, Math.round(s * 100)];
}

/**
 * The colour a light's color came from. Lights store hue and saturation, so the hex they
 * report back is close to the one sent, not equal.
 */
export function nearestColor(color: string, colors: string[]): string | null {
  const [h, s] = hexToHs(color);
  for (const c of colors) {
    const [ch, cs] = hexToHs(c);
    const dh = Math.min(Math.abs(h - ch), 360 - Math.abs(h - ch));
    if (dh <= 6 && Math.abs(s - cs) <= 8) return c;
  }
  return null;
}
