// A Tapo light's card: on/off, brightness, white, color and effects, as it supports them.
// Bounds and colours come from the entity, as the device reports them.
import { CardShell, Chips, isLive, Slider, stateOf, Switch, useAction, type Choice, type EntityOut, type RangeOut } from "@shelter/sdk";
import { useEffect, useRef } from "react";
import { useT } from "./i18n";
import type { Light } from "./types.gen";
import css from "./light.module.css";

const NO_EFFECT = "";
const TEMP_STEP = 100;

export function LightCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const call = useAction();
  const v = stateOf<Light>(entity);
  if (!v) return null;
  const can = (cap: string) => entity.capabilities.includes(cap);
  // A restored value may be out of date, but the light may well answer.
  const disabled = entity.state?.status === "offline";
  const brightness = entity.ranges.brightness;
  const temps = entity.ranges.color_temp;
  const white = temps ? middleWhite(temps) : null;

  // Each control sends set_light and shows the expected result right away.
  const set = (args: Partial<Light>, patch: Partial<Light> = args) =>
    void call(`${entity.plugin}.set_light`, { light: entity.id, ...args }, {
      entityId: entity.id,
      patch: { on: true, ...patch },
    }).catch(() => undefined);
  const setColor = (color: string) => set({ color }, { color, color_temp: null, effect: null });

  const colors = entity.options.colors ?? [];
  const swatches: Choice[] = colors.map((c) => ({ id: c, label: c, swatch: c }));
  const effects = entity.options.effects ?? [];
  const effectChoices: Choice[] = [
    { id: NO_EFFECT, label: t("light.noEffect") },
    ...effects.map((e) => ({ id: e, label: e })),
  ];
  const stopEffect = () => {
    if (v.color) setColor(v.color);
    else if (white != null) set({ color_temp: v.color_temp ?? white }, { effect: null });
  };

  return (
    <CardShell
      entity={entity}
      className={v.on ? "light on" : "light"}
      accent={v.on ? (v.color ?? kelvinTint(v.color_temp, temps)) : undefined}
      action={
        <Switch
          on={v.on}
          disabled={disabled}
          label={v.on ? t("light.on") : t("light.off")}
          onToggle={() =>
            void call(
              `${entity.plugin}.toggle`,
              { light: entity.id },
              { entityId: entity.id, patch: { on: !v.on } },
            ).catch(() => undefined)
          }
        />
      }
      subtitle={
        v.on
          ? [v.brightness != null ? `${v.brightness}%` : null, v.effect].filter(Boolean).join(" · ")
          : t("light.off")
      }
    >
      {can("brightness") && brightness && (
        <Slider
          label={t("light.brightness")}
          value={v.brightness ?? brightness.max}
          // Brightness 0 turns the light off; the switch does that.
          min={Math.max(1, brightness.min)}
          max={brightness.max}
          step={1}
          format={(b) => `${b}%`}
          disabled={disabled}
          onCommit={(brightness) => set({ brightness })}
        />
      )}
      {can("color_temp") && temps && white != null && (
        <Slider
          className={css.kelvin}
          label={t("light.colorTemp")}
          value={v.color_temp ?? white}
          inactive={v.color_temp == null}
          min={temps.min}
          max={temps.max}
          step={TEMP_STEP}
          format={(k) => `${k} K`}
          disabled={disabled}
          onCommit={(color_temp) => set({ color_temp }, { color_temp, color: null, effect: null })}
        />
      )}
      {can("color") && swatches.length > 0 && (
        <Chips
          label={t("light.color")}
          choices={swatches}
          selected={v.color && !v.effect ? nearestColor(v.color, colors) : null}
          disabled={disabled}
          onSelect={setColor}
        />
      )}
      {can("color") && swatches.length === 0 && (
        <ColorInput
          // A new value remounts the picker, so its listener sits on the new input.
          key={v.color && !v.effect ? v.color : ""}
          label={t("light.color")}
          value={v.color && !v.effect ? v.color : "#ffffff"}
          disabled={disabled}
          onPick={setColor}
        />
      )}
      {can("effects") && effects.length > 0 && (
        <Chips
          label={t("light.effect")}
          choices={effectChoices}
          selected={v.effect ?? NO_EFFECT}
          disabled={disabled || !isLive(entity)}
          onSelect={(effect) => (effect === NO_EFFECT ? stopEffect() : set({ effect }))}
        />
      )}
    </CardShell>
  );
}

/** A colour picker that sends once the person has picked, not on every move. */
function ColorInput(props: { label: string; value: string; disabled: boolean; onPick(color: string): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const pick = useRef(props.onPick);
  pick.current = props.onPick;
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    // React's onChange fires on every move; the native event fires when the picker closes.
    const picked = () => pick.current(input.value);
    input.addEventListener("change", picked);
    return () => input.removeEventListener("change", picked);
  }, []);
  return (
    <label className={css.colorInput}>
      <span>{props.label}</span>
      <input ref={ref} type="color" defaultValue={props.value} disabled={props.disabled} />
    </label>
  );
}

/** The white in the middle of the light's range, on the slider's step (counted from its min). */
export function middleWhite(range: RangeOut): number {
  const steps = Math.round((range.max - range.min) / 2 / TEMP_STEP);
  return Math.min(range.max, range.min + steps * TEMP_STEP);
}

/** An approximate color for a white temperature within the light's range, for the glow. */
export function kelvinTint(k: number | null | undefined, range: RangeOut | undefined): string {
  if (!k || !range || range.max <= range.min) return "#ffd9a0";
  const f = Math.min(1, Math.max(0, (k - range.min) / (range.max - range.min)));
  const mix = (a: number, b: number) => Math.round(a + (b - a) * f);
  return `rgb(${mix(255, 220)}, ${mix(190, 232)}, ${mix(120, 255)})`;
}

/** #rrggbb -> [hue 0-360, saturation 0-100], like the plugin's Python side. */
export function hexToHs(hex: string): [number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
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
