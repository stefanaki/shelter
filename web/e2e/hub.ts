// A scripted hub: the WebSocket answers with fixture `hello`, `sync` and call results; plugin
// UIs are the repository's builds; other /api requests fail as a hub without data would.
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GALLERY, GALLERY_MODULE, GALLERY_PAGE, GALLERY_UI } from "./gallery";
import { artwork, JELLYFIN_PAGE, JELLYFIN_RESULTS, LIB } from "./jellyfin";
import { NEWS_IMAGES, NEWS_PAGE, newsEntities, newsImage } from "./news";
import { COVER, QUEUE, LIB as SPOTIFY_LIB, SPOTIFY_PAGE, SPOTIFY_RESULTS } from "./spotify";

const REPO = join(import.meta.dirname, "..", "..");
export const NOW = Date.UTC(2026, 10, 20, 10, 30) / 1000;

type Json = Record<string, unknown>;

/** Where each plugin's UI is built (the hub reads the same manifests). */
const UI_DIRS: Record<string, string> = {
  tapo: "plugins/tapo/ui",
  pipewire: "plugins/pipewire/ui",
  lgtv: "plugins/lgtv/ui",
  webcam: "plugins/webcam/ui",
  weather: "plugins/weather/ui",
  k8s: "plugins/k8s/ui",
  spotify: "plugins/spotify/ui",
  jellyfin: "plugins/jellyfin/ui",
  news: "plugins/news/ui",
  screen: "hub/src/shelter/screen/ui",
  automation: "hub/src/shelter/automation/ui",
};

/** A plugin's UI from its build; null for a plugin without one (an edge-case form's). */
function ui(plugin: string): { entry: string; css: string[] } | null {
  const dir = UI_DIRS[plugin];
  if (!dir) return null;
  const dist = join(REPO, dir, "dist");
  const m = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8")) as { entry: string; css: string[] };
  const base = `/plugins/${plugin}/ui/`;
  return { entry: base + m.entry, css: m.css.map((c) => base + c) };
}

function connection(id: string, plugin: string, name: string, built: Json | null = ui(plugin)): Json {
  return { id, plugin, name, status: "running", health: { level: "ok", problem: null }, ui: built };
}

function entity(id: string, plugin: string, type: string, name: string, value: Json, extra: Json = {}): Json {
  return {
    id,
    plugin,
    connection: id.split(".")[0],
    type,
    name,
    capabilities: [],
    options: {},
    ranges: {},
    guests: true,
    state: { value, status: "live", at: NOW },
    ...extra,
  };
}

const HOURS = Array.from({ length: 24 }, (_, i) => ({
  time: `2026-11-20T${String((12 + i) % 24).padStart(2, "0")}:00`,
  temperature: 18 - i / 4,
  code: 2,
  precip_prob: 10,
  is_day: i < 5,
}));

export const ENTITIES: Json[] = [
  entity("tapo_desk.light", "tapo", "tapo.light", "Desk lamp", { on: true, brightness: 70, color_temp: 2700, color: null, effect: null }, {
    capabilities: ["brightness", "color_temp", "color"],
    ranges: { brightness: { min: 1, max: 100 }, color_temp: { min: 2500, max: 6500 } },
    options: { colors: ["#ff6b5e", "#ffc94d", "#7fb8ff"] },
  }),
  entity("weather.home", "weather", "weather.forecast", "Athens", {
    location: "Athens",
    units: { temperature: "°C", wind_speed: "km/h" },
    current: { time: "2026-11-20T12:15", temperature: 18.4, apparent: 17, humidity: 61, code: 2, wind_speed: 11.2, is_day: true },
    hourly: HOURS,
    daily: [
      { date: "2026-11-20", code: 2, max: 21, min: 11, precip_prob: 10, sunrise: "2026-11-20T07:05", sunset: "2026-11-20T17:10" },
      { date: "2026-11-21", code: 61, max: 19.5, min: 12.5, precip_prob: 80, sunrise: "2026-11-21T07:06", sunset: "2026-11-21T17:09" },
    ],
  }),
  entity("k8s.cpu", "k8s", "k8s.sensor", "CPU", { value: 23.4, unit: "%" }, { capabilities: ["numeric"] }),
  entity("k8s.pods", "k8s", "k8s.sensor", "Pods", { value: 42, unit: null }, { capabilities: ["numeric"] }),
  entity("spotify.pc", "spotify", "media_player", "Desk speakers", {
    state: "playing",
    position: 61,
    duration: 214,
    volume: 40,
    shuffle: true,
    repeat: "off",
    item: { id: "spotify.library:spotify:track:t0", source: "spotify.library", kind: "track", title: "So What", subtitle: "Miles Davis" },
  }, { capabilities: ["seek", "volume", "next_previous"] }),
  entity("automation.movie_night", "automation", "automation", "Movie night", {
    enabled: true,
    triggers: 0,
    steps: 3,
    summary: "Dim the lights and start the TV",
    running: false,
    next_run: null,
    last_run: null,
    last_outcome: null,
  }),
];

type Size = "min" | "default" | "max";
/** The rebuilt plugins' card sizes, as their UIs declare them. */
const SIZES: Record<string, Record<Size, [number, number]>> = {
  tapo: { min: [2, 2], default: [4, 2], max: [4, 4] },
  pipewire: { min: [2, 2], default: [4, 2], max: [4, 3] },
  weather: { min: [2, 2], default: [4, 2], max: [4, 5] },
  screen: { min: [3, 2], default: [4, 2], max: [6, 3] },
  lgtv: { min: [2, 2], default: [4, 2], max: [4, 4] },
  webcam: { min: [3, 2], default: [4, 3], max: [8, 6] },
  automation: { min: [2, 2], default: [3, 2], max: [4, 3] },
};

const SPEAKERS = { active: true, connected: true, connection: "wired", volume: 64, muted: false };
const FILM_PLAYING = {
  state: "playing",
  position: 1200,
  duration: 5940,
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
};

const TELEVISION = {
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
};

const SIZE_NAMES: Size[] = ["min", "default", "max"];

/** One copy of `base` per size, with the size in its id and name. */
function sized(base: Json): Json[] {
  return SIZE_NAMES.map((size) => ({ ...base, id: `${String(base.id).split(".")[0]}.${size}`, name: `${String(base.name)} (${size})` }));
}

const CARD_ENTITIES: Json[] = [
  ...sized(
    entity("tapo_desk.light", "tapo", "tapo.light", "Strip", { on: true, brightness: 70, color_temp: null, color: "#7fb8ff", effect: null }, {
      capabilities: ["brightness", "color_temp", "color", "effects"],
      ranges: { brightness: { min: 1, max: 100 }, color_temp: { min: 2500, max: 6500 } },
      options: { colors: ["#ff6b5e", "#ffc94d", "#7fb8ff"], effects: ["Aurora", "Bubbling Cauldron", "Candy Cane", "Christmas", "Ocean"] },
    }),
  ),
  ...sized(
    entity("pipewire.speakers", "pipewire", "audio_output", "Speakers", SPEAKERS, {
      capabilities: ["volume", "mute", "connect"],
      options: { connections: ["wired", "bluetooth"] },
    }),
  ),
  ...sized(ENTITIES.find((e) => e.id === "weather.home")!),
  ...sized(entity("screen.tv", "screen", "media_player", "Living room TV", FILM_PLAYING, { capabilities: ["seek", "volume", "mute"] })),
  ...sized(
    entity("lgtv.tv", "lgtv", "tv", "TV", TELEVISION, {
      capabilities: ["power", "volume", "mute", "media", "remote", "input", "channels", "app_launch"],
    }),
  ),
  ...sized(
    entity("webcam.camera", "webcam", "video", "Camera", { streaming: true, viewers: 1, size: "1280x720", audio: true, error: null }, {
      capabilities: ["live", "snapshot", "audio"],
    }),
  ),
  ...sized(
    entity("automation.bedtime", "automation", "automation", "Bedtime", {
      enabled: true,
      triggers: 0,
      steps: 2,
      running: false,
      last_run: NOW - 300,
      last_outcome: "partial",
      last_error: "lgtv.tv is not running",
    }),
  ),
];

/** An automation with triggers, for the Automations page and its editor (slice 27e). */
const MORNING = entity("automation.morning", "automation", "automation", "Morning", {
  enabled: true,
  triggers: 2,
  steps: 2,
  summary: "weekdays at 07:30 or when Athens · current.temperature falls below 4.5: tapo.set_light",
  running: false,
  next_run: NOW + 75_600,
  last_run: NOW - 3600,
  last_outcome: "ok",
});

const DEFINITIONS: Record<string, Json> = {
  "automation.movie_night": {
    id: "movie_night",
    name: "Movie night",
    enabled: true,
    triggers: [],
    conditions: [],
    steps: [{ op: "tapo.set_light", args: { entity: "tapo_desk.light", on: true, brightness: 20 } }, { delay: 30 }],
  },
  "automation.morning": {
    id: "morning",
    name: "Morning",
    enabled: true,
    triggers: [
      { kind: "time", at: "07:30", days: ["mon", "tue", "wed", "thu", "fri"] },
      { kind: "state", entity: "weather.home", field: "current.temperature", below: 4.5 },
    ],
    conditions: [{ kind: "sun", sun: "down" }],
    steps: [{ op: "tapo.set_light", args: { entity: "tapo_desk.light", on: true, brightness: 40 } }, { delay: 30 }],
  },
};

/** A step operation's form, as the hub compiles `tapo.set_light`'s arguments. */
const SET_LIGHT = {
  id: "tapo.set_light",
  description: "Change a light: on or off, brightness, white or colour.",
  form: {
    defs: {},
    root: {
      kind: "object",
      label: null,
      help: null,
      nullable: false,
      fields: [
        slot("entity", { kind: "choice", label: "Entity", help: "Entity id", nullable: false, options: [{ value: "tapo_desk.light", label: "Tapo desk.light" }] }),
        slot("on", { kind: "boolean", label: "On", help: null, nullable: true }, null),
        slot(
          "brightness",
          { kind: "number", label: "Brightness", help: null, nullable: true, integer: true, minimum: 1, maximum: 100, exclusive_minimum: null, exclusive_maximum: null, multiple_of: null, unit: "%" },
          null,
        ),
      ],
    },
  },
};

function slot(name: string, node: Json, fallback?: null): Json {
  return { name, node, required: fallback === undefined, default: fallback === undefined ? null : { value: fallback }, group: null, placeholder: null };
}

/** The camera's picture: a still and its "MJPEG" stream (WebRTC and MSE are refused). */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<rect width="1280" height="720" fill="#2b3a4a"/><rect x="0" y="480" width="1280" height="240" fill="#4a3b2b"/>
<circle cx="980" cy="200" r="90" fill="#e8c86a"/></svg>`;

/** One card of a rebuilt plugin per size, for the cards' screens (slice 27a). */
export const SIZED: { entity: string; size: Size; cells: [number, number] }[] = CARD_ENTITIES.map((e) => {
  const size = String(e.id).split(".")[1] as Size;
  return { entity: String(e.id), size, cells: SIZES[String(e.plugin)]![size] };
});

export const CONNECTIONS: Json[] = [
  connection("tapo_desk", "tapo", "Desk lamp"),
  connection("weather", "weather", "Weather"),
  connection("k8s", "k8s", "Kubernetes"),
  connection("spotify", "spotify", "Spotify"),
  connection("automation", "automation", "Automations"),
];

export const PAGES: Json[] = [
  { id: "automation.automations", connection: "automation", title: { en: "Automations" }, icon: "flow-arrow", entities: [], queries: [] },
];

/** The Cluster page (slice 27d): its numbers, its alerts and its queries' answers. */
const CLUSTER_PAGE: Json = {
  id: "k8s.cluster",
  connection: "k8s",
  title: { en: "Cluster" },
  icon: "hard-drives",
  entities: ["cpu", "memory", "pods", "pods_unhealthy", "nodes", "alerts"].map((l) => `k8s.${l}`),
  queries: ["k8s.cpu_by_namespace", "k8s.memory_by_namespace", "k8s.unhealthy_pods"],
};

const CLUSTER_ENTITIES: Json[] = [
  entity("k8s.memory", "k8s", "k8s.sensor", "Memory", { value: 61.2, unit: "%" }, { capabilities: ["numeric"] }),
  entity("k8s.pods_unhealthy", "k8s", "k8s.sensor", "Unhealthy", { value: 14, unit: null }, { capabilities: ["numeric"] }),
  entity("k8s.nodes", "k8s", "k8s.sensor", "Nodes", { value: 3, unit: null }, { capabilities: ["numeric"] }),
  entity("k8s.alerts", "k8s", "k8s.alerts", "Cluster alerts", {
    alerts: [
      { id: "a", name: "KubePodCrashLooping", namespace: "media", severity: "warning", since: NOW - 3 * 3600, summary: "Pod media/jellyfin-transcoder-6c9f is restarting 4 times every 10 minutes." },
      { id: "b", name: "KubeProxyDown", namespace: null, severity: "critical", since: NOW - 25 * 60, summary: "KubeProxy has disappeared from Prometheus target discovery." },
      { id: "c", name: "CPUThrottlingHigh", namespace: "monitoring", severity: "info", since: NOW - 2 * 86400, summary: "38% throttling of CPU in namespace monitoring." },
    ],
    latest: null,
  }),
];

const NAMESPACES = ["media", "monitoring", "kube-system", "home", "databases", "other"];
const STEPS = 72; // 6 h every 5 min

function cluster(base: number[], unit: string): Json {
  const times = Array.from({ length: STEPS + 1 }, (_, i) => NOW - (STEPS - i) * 300);
  const series = NAMESPACES.map((name, n) => ({
    name,
    values: times.map((_, i) => Math.round((base[n]! * (1 + 0.25 * Math.sin(i / 6 + n))) * 100) / 100),
  }));
  return { kind: "series", unit, times, series };
}

const label = (en: string) => ({ en, el: en });
const UNHEALTHY: Json = {
  kind: "table",
  columns: [
    { key: "namespace", label: label("Namespace"), align: "start" },
    { key: "name", label: label("Pod"), align: "start" },
    { key: "status", label: label("Status"), align: "start" },
    { key: "restarts", label: label("Restarts"), align: "end" },
  ],
  rows: Array.from({ length: 14 }, (_, i) => ({
    namespace: ["media", "monitoring", "home"][i % 3],
    name: `${["jellyfin-transcoder", "prometheus-node-exporter", "zigbee2mqtt-bridge"][i % 3]}-6c9f${i}-x${i}k2p`,
    status: ["CrashLoopBackOff", "Pending", "ImagePullBackOff"][i % 3],
    restarts: (i * 7) % 40,
  })),
};

const CLIENT = (role: "owner" | "guest") => ({ id: "c1", name: "Test device", role, created_at: NOW - 86400, last_seen_at: NOW });

/** Each shipped plugin's settings form and stored values, as `make typegen` writes them for the
 * SDK's tests. */
const CORPUS = JSON.parse(readFileSync(join(REPO, "web/sdk/src/forms/corpus.gen.json"), "utf8")) as Record<"plugins" | "cases", Record<string, { form: Json; values: Json[] }>>;
const FORMS = CORPUS.plugins;
const plugin = (id: string, name: string, oauth = false): Json => ({ id, name, single: false, oauth, form: FORMS[id]!.form });

/** A plugin's fullest stored settings from the corpus, as the hub sends them: its secrets held. */
function storedSettings(id: string): Json {
  const { form, values } = FORMS[id]!;
  const fields = (form.root as { fields: { name: string; node: { kind: string } }[] }).fields;
  const secrets = new Set(fields.filter((f) => f.node.kind === "secret").map((f) => f.name));
  const value = values.at(-1)!;
  return {
    values: Object.fromEntries(Object.entries(value).filter(([key]) => !secrets.has(key))),
    secrets_set: Object.keys(value).filter((key) => secrets.has(key)),
  };
}

/** The plugins a person adds, by id: each with its name. */
export const ADDED: Record<string, string> = {
  jellyfin: "Jellyfin",
  k8s: "Kubernetes",
  lgtv: "LG TV",
  news: "News",
  pipewire: "PipeWire",
  spotify: "Spotify",
  tapo: "TP-Link Tapo",
  weather: "Weather",
  webcam: "Webcam",
};

/** A connection of each plugin a person adds, with its fullest stored settings (slices 42d2,
 * 42f). */
const FORM_RESULTS: Record<string, unknown> = {
  "connections.list": Object.entries(ADDED).map(([id, name]) => admin(id, id, name, { settings: storedSettings(id) })),
  "connections.plugins": Object.entries(ADDED).map(([id, name]) => plugin(id, name, id === "spotify")),
};

/** The corpus's `Unions` and `Collections` models as plugins without a UI, each with a
 * connection that holds its fullest values (slice 42d3). */
function caseOf(name: string): { connection: Json; plugin: Json } {
  const { form, values } = CORPUS.cases[name]!;
  const id = name.toLowerCase();
  return {
    connection: admin(id, id, name, { settings: { values: values.at(-1)!, secrets_set: [] } }),
    plugin: { id, name, single: false, oauth: false, form },
  };
}
const CASES = ["Unions", "Collections"].map(caseOf);
const CASE_RESULTS: Record<string, unknown> = {
  "connections.list": CASES.map((c) => c.connection),
  "connections.plugins": CASES.map((c) => c.plugin),
};

function admin(id: string, plugin: string, name: string, extra: Json = {}): Json {
  return {
    ...connection(id, plugin, name),
    enabled: true,
    single: false,
    settings: { values: {}, secrets_set: [] },
    guests: {},
    ...extra,
  };
}

/** Results of calls and queries by operation, or made from their arguments; anything else
 * fails as not found. */
const RESULTS: Record<string, unknown> = {
  "clients.list": [CLIENT("owner"), { id: "c2", name: "Living room TV", role: "guest", created_at: NOW - 3 * 86400, last_seen_at: NOW - 600 }],
  "connections.list": [
    admin("tapo_desk", "tapo", "TP-Link Tapo", {
      settings: { values: { hosts: ["10.0.0.31", "10.0.0.32"], poll_seconds: 15 }, secrets_set: ["username", "password"] },
      guests: { light: true },
    }),
    admin("weather", "weather", "Weather", { health: { level: "degraded", problem: "Open-Meteo did not answer; showing the last forecast" } }),
    admin("spotify", "spotify", "Spotify"),
    admin("k8s", "k8s", "Kubernetes", { enabled: false, status: "stopped" }),
  ],
  "connections.plugins": [
    plugin("tapo", "TP-Link Tapo"),
    plugin("weather", "Weather"),
    plugin("spotify", "Spotify", true),
    plugin("k8s", "Kubernetes"),
    plugin("webcam", "Webcam"),
  ],
  "connections.suggest": [
    { value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:5.2:1.0-video-index0", label: "C270 HD WEBCAM", detail: "USB 5.2" },
    { value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:6.1:1.0-video-index0", label: "Logitech BRIO", detail: "USB 6.1" },
  ],
  "agent.facts": [{ id: 1, text: "The cat is called Miso and must not be let onto the balcony at night", created_at: NOW - 86400, run: null }],
  "agent.conversations": [
    { id: "s1", client: "c1", client_name: "Test device", created_at: NOW - 7200, last_at: NOW - 7000, title: "Dim the lights for a film", runs: 2 },
  ],
  "automation.runs": [
    {
      id: "r1",
      automation: "automation.morning",
      name: "Morning",
      cause: "at 07:30",
      started_at: NOW - 3600,
      duration: 1,
      outcome: "partial",
      steps: [
        { op: "tapo.set_light", args: { entity: "tapo_desk.light", on: true }, ok: true, duration: 0.2 },
        { delay: 30, ok: false, error: "stopped: the hub restarted", duration: 0 },
      ],
    },
  ],
  "automation.operations": [SET_LIGHT],
  "automation.definition": (args: Json) => DEFINITIONS[String(args.automation)] ?? null,
  "k8s.cpu_by_namespace": cluster([1.8, 0.9, 0.6, 0.4, 0.3, 0.5], "cores"),
  "k8s.memory_by_namespace": cluster([6.2, 3.1, 1.4, 1.1, 2.3, 1.9], "GiB"),
  "k8s.unhealthy_pods": UNHEALTHY,
  "spotify.queue": QUEUE,
};

export interface HubOptions {
  role?: "owner" | "guest";
  /** The hub says this device is not paired. */
  unpaired?: boolean;
  pending?: Json[];
  /** The assistant answers its channel as available. */
  agent?: boolean;
  /** The saved runs of this client's conversation, sent with the assistant's status. */
  runs?: Json[];
  /** Add a card of each plugin rebuilt in slices 27a–27c and 27e at each of its sizes (SIZED). */
  cards?: boolean;
  /** Add the Cluster page and its entities. */
  cluster?: boolean;
  /** Add an automation with triggers beside the scene. */
  automations?: boolean;
  /** Add the Jellyfin library, its page and two screens to play on (slice 28e). */
  jellyfin?: boolean;
  /** Add the Spotify library, a second player and the Spotify page (slice 28f). */
  spotify?: boolean;
  /** Add two groups of headlines and the News page (slice 39b). */
  news?: boolean;
  /** Add the page of SDK parts no plugin page shows yet (slices 43c–43d). */
  gallery?: boolean;
  /** Let time run on from NOW: the chat's scroll waits on `Date.now`, which a fixed time stops. */
  runningClock?: boolean;
  /** This client is a screen (slice 40d); `film`: the hub plays a film on it at once. */
  webPlayer?: boolean | "film";
  /** Connections list one of each plugin a person adds, with its stored settings (slices 42d2,
   * 42f). */
  forms?: boolean;
  /** Connections list the `Unions` and `Collections` edge-case forms (slice 42d3). */
  cases?: boolean;
}

/** This client's own player, and the film the hub plays on it (slice 40d). */
const OWN_PLAYER = "screen.owner_phone";
const FILM_ITEM: Json = { id: `${LIB}:item:f1`, source: LIB, kind: "movie", title: "The 400 Blows", subtitle: "1959", image: "f1/Primary/a" };
const FILM_STREAM: Json = {
  url: `/api/media/${LIB}/stream/Videos/f1/stream?static=true`,
  mime: "video/webm",
  start: 0,
  duration: 5940,
  item: FILM_ITEM,
  audio_tracks: [{ id: "1", label: "French AAC" }, { id: "2", label: "English AAC" }],
  audio_track: "1",
  subtitles: [{ id: "3", label: "English", url: null }],
  subtitle: null,
};
const OWN_PLAYER_ENTITY: Json = entity(
  OWN_PLAYER,
  "screen",
  "media_player",
  "Owner phone",
  {
    state: "paused",
    item: FILM_ITEM,
    position: 1520,
    position_at: NOW,
    duration: 5940,
    audio_tracks: FILM_STREAM.audio_tracks,
    audio_track: "1",
    subtitles: [{ id: "3", label: "English" }],
    subtitle: null,
  },
  { capabilities: ["play", "pause", "stop", "seek", "volume", "mute", "tracks", "stream"], guests: true },
);

/** The Spotify library and a second player (slice 28f). */
const SPOTIFY_ENTITIES: Json[] = [
  entity(SPOTIFY_LIB, "spotify", "media_source", "Spotify", { server: "Giorgos" }, { capabilities: ["browse", "search"] }),
  entity("spotify.pixel_8", "spotify", "media_player", "Pixel 8", { state: "idle", volume: 70 }, {
    capabilities: ["play", "pause", "seek", "volume", "next_previous"],
  }),
];

const JELLYFIN_ENTITIES: Json[] = [
  entity(LIB, "jellyfin", "media_source", "Jellyfin", { server: "Den (Jellyfin 10.10.3)" }, { capabilities: ["browse", "search", "stream"] }),
  entity("screen.living", "screen", "media_player", "Living room TV", { state: "idle" }, { capabilities: ["stream", "seek", "volume"] }),
  entity("screen.bedroom", "screen", "media_player", "Bedroom TV", { state: "idle" }, { capabilities: ["stream", "seek", "volume"] }),
];

/** Answer the shell as a hub would, then open `path`. */
export async function openShell(page: Page, path: string, options: HubOptions = {}): Promise<void> {
  const role = options.role ?? "owner";
  if (options.runningClock) await page.clock.setSystemTime(NOW * 1000);
  else await page.clock.setFixedTime(NOW * 1000);
  await page.routeWebSocket(/\/api\/ws$/, (ws) => {
    if (options.unpaired) {
      void ws.close({ code: 4401, reason: "unpaired" });
      return;
    }
    ws.send(JSON.stringify({ type: "hello", client: CLIENT(role), version: "0.1.0", locale: "en" }));
    const connections = [
      ...CONNECTIONS,
      ...(options.cards ? [connection("pipewire", "pipewire", "PipeWire"), connection("screen", "screen", "Screens"), connection("lgtv", "lgtv", "LG TV"), connection("webcam", "webcam", "Webcam")] : []),
      ...(options.jellyfin ? [connection("jellyfin", "jellyfin", "Jellyfin"), ...(options.cards ? [] : [connection("screen", "screen", "Screens")])] : []),
      ...(options.news ? [connection("news", "news", "News")] : []),
      ...(options.gallery ? [connection(GALLERY, GALLERY, "Media parts", GALLERY_UI)] : []),
    ];
    const entities = [
      ...ENTITIES,
      ...(options.cards ? CARD_ENTITIES : []),
      ...(options.cluster ? CLUSTER_ENTITIES : []),
      ...(options.automations ? [MORNING] : []),
      ...(options.jellyfin ? JELLYFIN_ENTITIES : []),
      ...(options.spotify ? SPOTIFY_ENTITIES : []),
      ...(options.news ? newsEntities(entity, NOW) : []),
      ...(options.webPlayer ? [OWN_PLAYER_ENTITY] : []),
    ];
    const pages = [
      ...(role === "owner" ? PAGES : []),
      ...(options.cluster ? [CLUSTER_PAGE] : []),
      ...(options.jellyfin ? [JELLYFIN_PAGE] : []),
      ...(options.spotify ? [SPOTIFY_PAGE] : []),
      ...(options.news ? [NEWS_PAGE] : []),
      ...(options.gallery ? [GALLERY_PAGE] : []),
    ];
    ws.send(JSON.stringify({ type: "sync", connections, entities, pages }));
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as Json;
      if (msg.type === "channel" && msg.channel === "agent" && options.agent && !("do" in msg)) {
        ws.send(JSON.stringify({ type: "channel", channel: "agent", event: "status", available: true, reason: null, model: "qwen3:14b", session: options.runs ? "s1" : null, runs: options.runs ?? [] }));
      } else if (msg.type === "channel" && msg.channel === "screen" && msg.kind === "web" && options.webPlayer) {
        ws.send(JSON.stringify({ type: "channel", channel: "screen", player: OWN_PLAYER }));
        if (options.webPlayer === "film") ws.send(JSON.stringify({ type: "channel", channel: "screen", id: 1, command: "play", stream: FILM_STREAM }));
      } else if (msg.type === "call" && msg.op === "screen.watch" && options.webPlayer && (msg.args as Json).player === OWN_PLAYER) {
        // As the hub does: the camera plays on this device's player, then the call answers.
        const video = String((msg.args as Json).video);
        const title = entities.find((e) => e.id === video)?.name ?? video;
        const stream = { kind: "live", url: `/api/video/${video}/mse`, video, title };
        ws.send(JSON.stringify({ type: "channel", channel: "screen", id: 2, command: "play", stream }));
        ws.send(JSON.stringify({ type: "result", id: msg.id, ok: true, result: null }));
      } else if (msg.type === "channel" && msg.channel === "pairing") {
        ws.send(JSON.stringify({ type: "channel", channel: "pairing", pending: options.pending ?? [] }));
      } else if (msg.type === "call") {
        const op = String(msg.op);
        const library = options.jellyfin && JSON.stringify(msg.args ?? {}).includes(LIB);
        const found =
          (library && JELLYFIN_RESULTS[op]) ||
          (options.spotify ? SPOTIFY_RESULTS[op] : undefined) ||
          (options.forms ? FORM_RESULTS[op] : undefined) ||
          (options.cases ? CASE_RESULTS[op] : undefined) ||
          RESULTS[op];
        const result = typeof found === "function" ? (found as (args: Json) => unknown)((msg.args ?? {}) as Json) : found;
        ws.send(
          JSON.stringify(
            result !== undefined && result !== null
              ? { type: "result", id: msg.id, ok: true, result }
              : { type: "result", id: msg.id, ok: false, error: { code: "not_found", message: op } },
          ),
        );
      }
    });
  });
  await page.route(/\/plugins\/([a-z0-9_]+)\/ui\/(.+)$/, (route, request) => {
    const [, plugin, file] = /\/plugins\/([a-z0-9_]+)\/ui\/(.+)$/.exec(new URL(request.url()).pathname)!;
    if (plugin === GALLERY) return void route.fulfill({ contentType: "text/javascript", body: GALLERY_MODULE });
    void route.fulfill({ path: join(REPO, UI_DIRS[plugin!]!, "dist", file!) });
  });
  await page.route(NEWS_IMAGES, (route, request) => void route.fulfill(newsImage(request.url())));
  await page.routeWebSocket(/\/api\/video\/[^/]+\/mse$/, (ws) => void ws.close());
  await page.route(/\/api\/(?!ws$).*/, (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/pair")
      return route.fulfill({ json: { request_id: "r1", secret: "s", code: "482913", expires_at: NOW + 600, approve_url: null } });
    if (path === "/api/pair/check") return route.fulfill({ json: { status: "pending" } });
    if (/^\/api\/video\/[^/]+\/(snapshot\.jpg|mjpeg)$/.test(path)) return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
    if (path.startsWith(`/api/media/${LIB}/stream/`)) return route.fulfill({ path: join(REPO, "web", "e2e", "film.webm"), contentType: "video/webm" });
    if (path.startsWith(`/api/media/${SPOTIFY_LIB}/image/`)) return route.fulfill({ contentType: "image/svg+xml", body: COVER });
    if (path.startsWith("/api/media/")) return route.fulfill({ contentType: "image/svg+xml", body: artwork(path) });
    return route.fulfill({ status: 404, json: { code: "not_found", message: path } });
  });
  await page.goto(path);
}
