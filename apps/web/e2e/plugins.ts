import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ConnectionOut,
  JsonValue,
  PageOut,
  SeriesData,
  TableData,
  UiOut,
} from "../../../packages/ui/src/wire.gen";
import { NOW } from "./admin";
import { fixture, sized, type Fixture, type SizedFixture } from "./fixture";
import { ZIGBEE_SIZED } from "./zigbee";

const REPO = join(import.meta.dirname, "..", "..", "..");

const UI_DIRS: Record<string, string> = {
  automation: "plugins/automation/ui",
  jellyfin: "plugins/jellyfin/ui",
  lgtv: "plugins/lgtv/ui",
  news: "plugins/news/ui",
  pipewire: "plugins/pipewire/ui",
  spotify: "plugins/spotify/ui",
  tapo: "plugins/tapo/ui",
  weather: "plugins/weather/ui",
  webcam: "plugins/webcam/ui",
  k8s: "plugins/k8s/ui",
  zigbee: "plugins/zigbee/ui",
};

function builtUi(plugin: string): UiOut {
  const dist = join(REPO, UI_DIRS[plugin]!, "dist");
  const manifest = JSON.parse(
    readFileSync(join(dist, "manifest.json"), "utf8"),
  ) as { entry: string; css: string[]; pages: PageOut[] };
  const base = `/plugins/${plugin}/ui/`;
  return {
    entry: base + manifest.entry,
    css: manifest.css.map((css) => base + css),
    pages: manifest.pages,
  };
}

export function uiFile(plugin: string, file: string): string | null {
  const dir = UI_DIRS[plugin];
  return dir ? join(REPO, dir, "dist", file) : null;
}

function connection(id: string, name: string): ConnectionOut {
  return {
    id,
    plugin: id,
    plugin_name: name,
    name,
    status: "running",
    health: { level: "ok", problem: null },
    ui: builtUi(id),
  };
}

export const PLUGIN_CONNECTIONS: ConnectionOut[] = [
  connection("lgtv", "LG webOS TV"),
  connection("pipewire", "PipeWire audio"),
  connection("tapo", "TP-Link Tapo"),
  connection("weather", "Weather"),
  connection("zigbee", "Zigbee"),
];

const SPEAKERS: Fixture = fixture(
  "pipewire.speakers",
  "Speakers",
  ["pipewire.output", "media.audio_output"],
  {
    active: true,
    connected: true,
    connection: "wired",
    connections: ["wired", "bluetooth"],
    volume: 64,
    muted: false,
    features: { bluetooth: true },
    players: ["spotify.pc"],
  },
);

const STRIP: Fixture = fixture("tapo.strip", "Strip", ["tapo.light"], {
  on: true,
  brightness: 70,
  color: "#7fb8ff",
  color_temp: null,
  effect: null,
  brightness_range: { min: 1, max: 100 },
  color_temp_range: { min: 2500, max: 6500 },
  effects: ["Aurora", "Bubbling Cauldron", "Candy Cane", "Christmas", "Ocean"],
  features: { color: true },
});

// A P110 that runs the home's machines: kept on, with a newer firmware found.
const MACHINES: Fixture = fixture("tapo.machines", "Machines", ["tapo.plug"], {
  on: true,
  kept_on: true,
  on_since: NOW - 5 * 3600,
  power: 181.7,
  voltage: 239.2,
  current: 0.905,
  energy_today: 2.4,
  energy_month: 61.8,
  overloaded: false,
  auto_off_range: { min: 1, max: 1440 },
  protection_range: { min: 0, max: 4025 },
  config: {
    led: true,
    auto_off: false,
    auto_off_minutes: 120,
    auto_off_at: null,
    protection: 0,
    auto_update: false,
    after_power_cut: "on",
  },
  info: {
    model: "P110",
    firmware: "1.4.0 Build 251020 Rel.161559",
    latest_firmware: "1.4.2 Build 260112 Rel.090317",
    update_available: true,
    signal_level: 3,
    rssi: -32,
    cloud: true,
  },
});

const PLUG_DAY_S = 86400;

export const PLUG_RESULTS: Record<string, JsonValue> = {
  "tapo.plug.power_history": {
    kind: "series",
    unit: "W",
    times: Array.from({ length: 97 }, (_, i) => NOW - (96 - i) * 900),
    series: [
      {
        name: "Machines",
        values: Array.from(
          { length: 97 },
          (_, i) => Math.round((170 + 40 * Math.sin(i / 8)) * 10) / 10,
        ),
      },
    ],
  },
  "tapo.plug.energy_history": {
    kind: "series",
    unit: "kWh",
    times: Array.from({ length: 30 }, (_, i) => NOW - (29 - i) * PLUG_DAY_S),
    series: [
      {
        name: "Machines",
        values: Array.from(
          { length: 30 },
          (_, i) => Math.round((3.8 + 0.6 * Math.sin(i / 3)) * 10) / 10,
        ),
      },
    ],
  },
};

/** The automation plugin's connection, with its Automations page (the hub's `automations` and
 * `cards` options). */
export const AUTOMATION_CONNECTION = connection("automation", "Automations");

const BEDTIME: Fixture = fixture(
  "automation.bedtime",
  "Bedtime",
  ["automation.automation"],
  {
    enabled: true,
    triggers: 0,
    steps: 2,
    running: false,
    last_run: NOW - 300,
    last_outcome: "partial",
    last_error: "lgtv.tv is not running",
  },
);

export const JELLYFIN_CONNECTION = connection("jellyfin", "Jellyfin");

export const NEWS_CONNECTION = connection("news", "News");

export const SPOTIFY_CONNECTION = connection("spotify", "Spotify");

const TV: Fixture = fixture("lgtv.tv", "TV", ["lgtv.tv", "media.tv"], {
  on: true,
  app: "netflix",
  app_name: "Netflix",
  volume: 18,
  muted: false,
  apps: [
    { id: "org.shelter.tv", name: "Shelter" },
    { id: "netflix", name: "Netflix" },
    { id: "youtube.leanback.v4", name: "YouTube" },
    { id: "com.webos.app.livetv", name: "Live TV" },
  ],
  inputs: [
    { id: "HDMI_1", name: "HDMI 1", connected: true },
    { id: "HDMI_2", name: "HDMI 2", connected: false },
  ],
  input: null,
  address: "10.0.0.20",
  features: { wake: true },
});

const SCREEN: Fixture = fixture(
  "media.tv",
  "Living room TV",
  ["media.screen", "media.player"],
  {
    state: "playing",
    position: 1200,
    duration: 5940,
    item: {
      id: "jellyfin.library:item:x",
      source: "jellyfin.library",
      kind: "movie",
      title: "The 400 Blows",
      subtitle: "1959",
    },
    volume: 18,
    muted: false,
    features: { streams: true, seek: true, stop: true },
  },
);

/** The webcam's connection (the hub's `cards` option); the media connection's `live/` routes
 * serve its picture. */
export const WEBCAM_CONNECTION = connection("webcam", "Webcam");

const CAMERA: Fixture = fixture(
  "webcam.camera",
  "Camera",
  ["webcam.camera", "media.stream_source"],
  {
    streaming: true,
    viewers: 1,
    size: "1280x720",
    codec: "h264",
    audio: true,
    error: null,
    features: { audio: true },
  },
);

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<rect width="1280" height="720" fill="#2b3a4a"/><rect x="0" y="480" width="1280" height="240" fill="#4a3b2b"/>
<circle cx="980" cy="200" r="90" fill="#e8c86a"/></svg>`;

export const LIVE_ROUTES = /\/c\/media\/live\/[^/?]+\/[^/?]+(\?.*)?$/;

export function livePicture(url: string): {
  status: number;
  contentType: string;
  body: string;
} {
  const part = new URL(url).pathname.split("/").at(-1);
  if (part === "snapshot.jpg" || part === "mjpeg")
    return { status: 200, contentType: "image/svg+xml", body: PICTURE };
  return {
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({
      code: "connection_unavailable",
      message: `no ${part} in the fake hub`,
    }),
  };
}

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

const FORECAST: Fixture = fixture(
  "weather.home",
  "Athens",
  ["weather.forecast"],
  {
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
    current: {
      time: "2026-11-20T12:15",
      temperature: 18.4,
      apparent: 17,
      humidity: 61,
      code: 2,
      wind_speed: 11.2,
      is_day: true,
    },
    hourly: HOURS,
    daily: [
      {
        date: "2026-11-20",
        code: 2,
        max: 21,
        min: 11,
        precip_prob: 10,
        sunrise: "2026-11-20T07:05",
        sunset: "2026-11-20T17:10",
      },
      {
        date: "2026-11-21",
        code: 61,
        max: 19.5,
        min: 12.5,
        precip_prob: 80,
        sunrise: "2026-11-21T07:06",
        sunset: "2026-11-21T17:09",
      },
    ],
  },
);

export const PLUGIN_SIZED: SizedFixture[] = [
  ...sized(TV, { min: [2, 2], default: [4, 2], max: [4, 4] }),
  ...sized(SCREEN, { min: [3, 2], default: [4, 2], max: [6, 3] }),
  ...sized(SPEAKERS, { min: [2, 2], default: [4, 2], max: [4, 3] }),
  ...sized(STRIP, { min: [2, 2], default: [4, 2], max: [4, 4] }),
  ...sized(MACHINES, { min: [2, 2], default: [4, 2], max: [4, 2] }),
  ...sized(FORECAST, { min: [2, 2], default: [4, 3], max: [4, 5] }),
  ...sized(BEDTIME, { min: [2, 2], default: [3, 2], max: [4, 3] }),
  ...sized(CAMERA, { min: [3, 2], default: [4, 3], max: [8, 6] }),
  ...ZIGBEE_SIZED,
];

// The Bluetooth page: the speakers and a headset paired as outputs, buds and a nameless device
// paired but not added, and a new headset the last scan found.
export const BLUETOOTH_FIXTURES: Fixture[] = [
  SPEAKERS,
  fixture(
    "pipewire.headset",
    "EDIFIER WH700NB Pro",
    ["pipewire.output", "media.audio_output"],
    {
      active: false,
      connected: false,
      connection: "bluetooth",
      connections: ["bluetooth"],
      volume: null,
      muted: null,
      features: { bluetooth: true },
      players: ["spotify.pc"],
    },
  ),
  fixture("pipewire.bluetooth", "Bluetooth", ["pipewire.bluetooth"], {
    scanning: false,
    devices: [
      {
        address: "00:00:00:00:00:04",
        name: "Sony WH-1000XM5",
        paired: false,
        rssi: -48,
      },
    ],
    paired: [
      {
        address: "00:00:00:00:00:01",
        name: "Speakers",
        output: "pipewire.speakers",
      },
      {
        address: "00:00:00:00:00:02",
        name: "EDIFIER WH700NB Pro",
        output: "pipewire.headset",
      },
      { address: "00:00:00:00:00:03", name: "REDMI Buds 8 Lite", output: null },
      // A device that gives no name: worded, never its address.
      { address: "00:00:00:00:00:07", name: null, output: null },
    ],
  }),
];

export const CLUSTER_CONNECTION: ConnectionOut = connection(
  "k8s",
  "Kubernetes",
);

const sensor = (
  local: string,
  name: string,
  value: number,
  unit: string | null = null,
): Fixture => fixture(`k8s.${local}`, name, ["k8s.sensor"], { value, unit });

export const CLUSTER_FIXTURES: Fixture[] = [
  sensor("cpu", "CPU", 23.4, "%"),
  sensor("memory", "Memory", 61.2, "%"),
  sensor("pods", "Pods running", 42),
  sensor("pods_unhealthy", "Unhealthy pods", 14),
  sensor("nodes", "Nodes ready", 3),
  fixture("k8s.alerts", "Cluster alerts", ["k8s.alerts"], {
    alerts: [
      {
        id: "a",
        name: "KubePodCrashLooping",
        namespace: "media",
        severity: "warning",
        since: NOW - 3 * 3600,
        summary:
          "Pod media/jellyfin-transcoder-6c9f is restarting 4 times every 10 minutes.",
      },
      {
        id: "b",
        name: "KubeProxyDown",
        namespace: null,
        severity: "critical",
        since: NOW - 25 * 60,
        summary: "KubeProxy has disappeared from Prometheus target discovery.",
      },
      {
        id: "c",
        name: "CPUThrottlingHigh",
        namespace: "monitoring",
        severity: "info",
        since: NOW - 2 * 86400,
        summary: "38% throttling of CPU in namespace monitoring.",
      },
    ],
    latest: null,
    firing: 3,
    critical: 1,
  }),
];

const NAMESPACES = [
  "media",
  "monitoring",
  "kube-system",
  "home",
  "databases",
  "other",
];
const STEPS = 72; // 6 h every 5 min

function byNamespace(base: number[], unit: string): SeriesData {
  const times = Array.from(
    { length: STEPS + 1 },
    (_, i) => NOW - (STEPS - i) * 300,
  );
  const series = NAMESPACES.map((name, n) => ({
    name,
    values: times.map(
      (_, i) =>
        Math.round(base[n]! * (1 + 0.25 * Math.sin(i / 6 + n)) * 100) / 100,
    ),
  }));
  return { kind: "series", unit, times, series };
}

const label = (en: string) => ({ en, el: en });
const UNHEALTHY: TableData = {
  kind: "table",
  columns: [
    { key: "namespace", label: label("Namespace"), align: "start" },
    { key: "name", label: label("Pod"), align: "start" },
    { key: "status", label: label("Status"), align: "start" },
    { key: "restarts", label: label("Restarts"), align: "end" },
  ],
  rows: Array.from({ length: 14 }, (_, i) => ({
    namespace: ["media", "monitoring", "home"][i % 3]!,
    name: `${["jellyfin-transcoder", "prometheus-node-exporter", "zigbee2mqtt-bridge"][i % 3]}-6c9f${i}-x${i}k2p`,
    status: ["CrashLoopBackOff", "Pending", "ImagePullBackOff"][i % 3]!,
    restarts: (i * 7) % 40,
  })),
};

export const CLUSTER_RESULTS: Record<string, JsonValue> = {
  "k8s.cpu_by_namespace": byNamespace([1.8, 0.9, 0.6, 0.4, 0.3, 0.5], "cores"),
  "k8s.memory_by_namespace": byNamespace([6.2, 3.1, 1.4, 1.1, 2.3, 1.9], "GiB"),
  "k8s.unhealthy_pods": UNHEALTHY,
};
