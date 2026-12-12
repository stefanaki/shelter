import {
  Choices,
  ColourSwatches,
  hexTone,
  Inline,
  isLive,
  kelvinGradient,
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
          fill={v.on ? "on" : "idle"}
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
          track={kelvinGradient(temps.min, temps.max)}
          onCommit={(color_temp) =>
            set({ color_temp }, { color_temp, color: null, effect: null })
          }
        />
      )}
      {parts.has("colour") && v.features.color && (
        // The SDK's light colours, which a bulb renders well, and any other (D5).
        <ColourSwatches
          label={t("light.color")}
          selected={color}
          custom
          disabled={disabled}
          onSelect={setColor}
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

export function middleWhite(range: Range): number {
  const steps = Math.round((range.max - range.min) / 2 / TEMP_STEP);
  return Math.min(range.max, range.min + steps * TEMP_STEP);
}
