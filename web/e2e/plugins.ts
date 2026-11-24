// The repository's plugins as the fake hub serves them: each connection names its UI from the
// build the hub would serve (`make build`), and its entities have states as the plugin sends
// them. Each plugin slice adds its UI to UI_DIRS and its entities here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ConnectionOut, UiOut } from "../sdk/src/wire.gen";
import { fixture, sized, type Fixture, type SizedFixture } from "./fixture";

const REPO = join(import.meta.dirname, "..", "..");

/** Where each plugin's UI is built, by plugin id. */
const UI_DIRS: Record<string, string> = {
  pipewire: "plugins/pipewire/ui",
  tapo: "plugins/tapo/ui",
  weather: "plugins/weather/ui",
};

/** A plugin's UI as the hub names it, from its build's manifest. */
function builtUi(plugin: string): UiOut {
  const dist = join(REPO, UI_DIRS[plugin]!, "dist");
  const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8")) as { entry: string; css: string[] };
  const base = `/plugins/${plugin}/ui/`;
  return { entry: base + manifest.entry, css: manifest.css.map((css) => base + css), pages: [] };
}

/** A file of a plugin's build, or null for a plugin without one here. */
export function uiFile(plugin: string, file: string): string | null {
  const dir = UI_DIRS[plugin];
  return dir ? join(REPO, dir, "dist", file) : null;
}

function connection(id: string, name: string): ConnectionOut {
  return { id, plugin: id, name, status: "running", health: { level: "ok", problem: null }, ui: builtUi(id) };
}

export const PLUGIN_CONNECTIONS: ConnectionOut[] = [
  connection("pipewire", "PipeWire audio"),
  connection("tapo", "TP-Link Tapo"),
  connection("weather", "Weather"),
];

const SPEAKERS: Fixture = fixture("pipewire.speakers", "Speakers", ["pipewire.output", "media.audio_output"], {
  active: true,
  connected: true,
  connection: "wired",
  connections: ["wired", "bluetooth"],
  volume: 64,
  muted: false,
  features: { bluetooth: true },
  players: ["spotify.pc"],
});

const STRIP: Fixture = fixture("tapo.strip", "Strip", ["tapo.light"], {
  on: true,
  brightness: 70,
  color: "#7fb8ff",
  color_temp: null,
  effect: null,
  brightness_range: { min: 1, max: 100 },
  color_temp_range: { min: 2500, max: 6500 },
  colors: ["#ff6b5e", "#ffc94d", "#7fb8ff"],
  effects: ["Aurora", "Bubbling Cauldron", "Candy Cane", "Christmas", "Ocean"],
  features: { color: true },
});

const HOURS = Array.from({ length: 24 }, (_, i) => ({
  time: `2026-11-20T${String((12 + i) % 24).padStart(2, "0")}:00`,
  temperature: 18 - i / 4,
  code: 2,
  precip_prob: 10,
  precip_mm: 0,
  snow_cm: 0,
  gust: 20,
  is_day: i < 5,
}));

const FORECAST: Fixture = fixture("weather.home", "Athens", ["weather.forecast"], {
  location: "Athens",
  temperature: 18.4,
  code: 2,
  rain_peak_mm: 0,
  rain_prob: 10,
  snow_cm: 0,
  gust_max: 20,
  thunder: false,
  alert: "",
  units: { temperature: "°C", wind_speed: "km/h" },
  current: { time: "2026-11-20T12:15", temperature: 18.4, apparent: 17, humidity: 61, code: 2, wind_speed: 11.2, is_day: true },
  hourly: HOURS,
  daily: [
    { date: "2026-11-20", code: 2, max: 21, min: 11, precip_prob: 10, sunrise: "2026-11-20T07:05", sunset: "2026-11-20T17:10" },
    { date: "2026-11-21", code: 61, max: 19.5, min: 12.5, precip_prob: 80, sunrise: "2026-11-21T07:06", sunset: "2026-11-21T17:09" },
  ],
});

/** Each plugin's cards at each of the sizes its UI declares. */
export const PLUGIN_SIZED: SizedFixture[] = [
  ...sized(SPEAKERS, { min: [2, 2], default: [4, 2], max: [4, 3] }),
  ...sized(STRIP, { min: [2, 2], default: [4, 2], max: [4, 4] }),
  ...sized(FORECAST, { min: [2, 2], default: [4, 2], max: [4, 5] }),
];
