import {
  CloudIcon,
  CloudFogIcon,
  CloudLightningIcon,
  CloudMoonIcon,
  CloudRainIcon,
  CloudSnowIcon,
  CloudSunIcon,
  DropIcon,
  MoonIcon,
  SunIcon,
} from "@phosphor-icons/react";
import type { ColourTone, IconType } from "@shelter/sdk";

type Kind =
  "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

function kindOf(code: number): Kind {
  if (code === 0 || code === 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

const DAY: Record<Kind, IconType> = {
  clear: SunIcon,
  partly: CloudSunIcon,
  cloudy: CloudIcon,
  fog: CloudFogIcon,
  drizzle: DropIcon,
  rain: CloudRainIcon,
  snow: CloudSnowIcon,
  storm: CloudLightningIcon,
};

export function iconFor(code: number, day = true): IconType {
  const kind = kindOf(code);
  if (day) return DAY[kind];
  return kind === "clear"
    ? MoonIcon
    : kind === "partly"
      ? CloudMoonIcon
      : DAY[kind];
}

export const deg = (n: number) => `${Math.round(n)}°`;

// The sky's colour for each condition: the card's wash makes the forecast the dashboard's
// hero (X2). Soft enough that the text on it reads on either scheme.
const DAY_SKY: Record<Kind, ColourTone["rgb"]> = {
  clear: [255, 190, 80],
  partly: [240, 200, 120],
  cloudy: [150, 165, 185],
  fog: [170, 176, 184],
  drizzle: [110, 160, 220],
  rain: [80, 135, 225],
  snow: [200, 225, 255],
  storm: [140, 110, 220],
};
const NIGHT_SKY: ColourTone["rgb"] = [100, 120, 220];

export function skyTone(code: number, day = true): ColourTone {
  const kind = kindOf(code);
  const clear = kind === "clear" || kind === "partly";
  return { rgb: !day && clear ? NIGHT_SKY : DAY_SKY[kind], level: 0.7 };
}
