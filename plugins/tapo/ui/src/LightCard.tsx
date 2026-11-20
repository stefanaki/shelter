// A Tapo light's card: on/off, brightness, white, color and effects, as it supports them.
import { CardShell, Chips, isLive, Slider, stateOf, Switch, useAction, type Choice, type EntityOut } from "@shelter/sdk";
import { useT } from "./i18n";
import type { Light } from "./types.gen";
import css from "./light.module.css";

export const SWATCHES: Choice[] = [
  { id: "#ff3b30", label: "Red", swatch: "#ff3b30" },
  { id: "#ff9500", label: "Orange", swatch: "#ff9500" },
  { id: "#ffcc00", label: "Yellow", swatch: "#ffcc00" },
  { id: "#34c759", label: "Green", swatch: "#34c759" },
  { id: "#00c7be", label: "Teal", swatch: "#00c7be" },
  { id: "#007aff", label: "Blue", swatch: "#007aff" },
  { id: "#af52de", label: "Purple", swatch: "#af52de" },
  { id: "#ff2d55", label: "Pink", swatch: "#ff2d55" },
];
const TEMP_MIN = 2500;
// The range every Tapo light has; the strip alone goes on to 9000 K.
const TEMP_MAX = 6500;
const NO_EFFECT = "";

export function LightCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const call = useAction();
  const v = stateOf<Light>(entity);
  if (!v) return null;
  const can = (cap: string) => entity.capabilities.includes(cap);
  // A restored value may be out of date, but the light may well answer.
  const disabled = entity.state?.status === "offline";

  // Each control sends set_light and shows the expected result right away.
  const set = (args: Partial<Light>, patch: Partial<Light> = args) =>
    void call(`${entity.plugin}.set_light`, { light: entity.id, ...args }, {
      entityId: entity.id,
      patch: { on: true, ...patch },
    }).catch(() => undefined);

  const effects = entity.options.effects ?? [];
  const effectChoices: Choice[] = [
    { id: NO_EFFECT, label: t("light.noEffect") },
    ...effects.map((e) => ({ id: e, label: e })),
  ];
  const stopEffect = () =>
    v.color
      ? set({ color: v.color }, { color: v.color, effect: null })
      : set({ color_temp: v.color_temp ?? 4000 }, { effect: null });

  return (
    <CardShell
      entity={entity}
      className={v.on ? "light on" : "light"}
      accent={v.on ? (v.color ?? kelvinTint(v.color_temp)) : undefined}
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
      {can("brightness") && (
        <Slider
          label={t("light.brightness")}
          value={v.brightness ?? 50}
          min={1}
          max={100}
          step={1}
          format={(b) => `${b}%`}
          disabled={disabled}
          onCommit={(brightness) => set({ brightness })}
        />
      )}
      {can("color_temp") && (
        <Slider
          className={css.kelvin}
          label={t("light.colorTemp")}
          value={v.color_temp ?? 4000}
          inactive={v.color_temp == null}
          min={TEMP_MIN}
          max={TEMP_MAX}
          step={100}
          format={(k) => `${k} K`}
          disabled={disabled}
          onCommit={(color_temp) => set({ color_temp }, { color_temp, color: null, effect: null })}
        />
      )}
      {can("color") && (
        <Chips
          label={t("light.color")}
          choices={SWATCHES}
          selected={v.color && !v.effect ? nearestSwatch(v.color) : null}
          disabled={disabled}
          onSelect={(color) => set({ color }, { color, color_temp: null, effect: null })}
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

/** An approximate color for a white temperature, for the card's glow. */
export function kelvinTint(k: number | null | undefined): string {
  if (!k) return "#ffd9a0";
  const f = Math.min(1, Math.max(0, (k - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)));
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
 * The swatch a light's color came from. Lights store hue and saturation, so the hex they
 * report back is close to the one sent, not equal.
 */
export function nearestSwatch(color: string): string | null {
  const [h, s] = hexToHs(color);
  for (const sw of SWATCHES) {
    const [sh, ss] = hexToHs(sw.id);
    const dh = Math.min(Math.abs(h - sh), 360 - Math.abs(h - sh));
    if (dh <= 6 && Math.abs(s - ss) <= 8) return sw.id;
  }
  return null;
}
