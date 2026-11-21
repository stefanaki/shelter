// A scripted hub: the WebSocket answers with fixture `hello`, `sync` and call results; plugin
// UIs are the repository's builds; other /api requests fail as a hub without data would.
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..");
const NOW = Date.UTC(2026, 10, 20, 10, 30) / 1000;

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
  screen: "hub/src/shelter/screen/ui",
  automation: "hub/src/shelter/automation/ui",
};

function ui(plugin: string): { entry: string; css: string[] } {
  const dist = join(REPO, UI_DIRS[plugin]!, "dist");
  const m = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8")) as { entry: string; css: string[] };
  const base = `/plugins/${plugin}/ui/`;
  return { entry: base + m.entry, css: m.css.map((c) => base + c) };
}

function connection(id: string, plugin: string, name: string): Json {
  return { id, plugin, name, status: "running", health: { level: "ok", problem: null }, ui: ui(plugin) };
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

const SET_LIGHT = {
  id: "tapo.set_light",
  description: "Change a light: on or off, brightness, white or colour.",
  args: {
    type: "object",
    required: ["entity"],
    properties: {
      entity: { type: "string", title: "Entity", enum: ["tapo_desk.light"] },
      on: { anyOf: [{ type: "boolean" }, { type: "null" }], default: null, title: "On" },
      brightness: { anyOf: [{ type: "integer", minimum: 1, maximum: 100 }, { type: "null" }], default: null, title: "Brightness" },
    },
  },
};

/** The camera's picture: a still and its "MJPEG" stream (WebRTC and MSE are refused). */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<rect width="1280" height="720" fill="#2b3a4a"/><rect x="0" y="480" width="1280" height="240" fill="#4a3b2b"/>
<circle cx="980" cy="200" r="90" fill="#e8c86a"/></svg>`;

/** Every media item's artwork. */
const COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
<rect width="300" height="300" fill="#1f3b5c"/><circle cx="150" cy="150" r="96" fill="#2f5d8a"/><circle cx="150" cy="150" r="18" fill="#e8c86a"/></svg>`;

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
  { id: "automation.automations", connection: "automation", title: { en: "Automations" }, icon: "workflow", entities: [], queries: [] },
];

/** The Cluster page (slice 27d): its numbers, its alerts and its queries' answers. */
const CLUSTER_PAGE: Json = {
  id: "k8s.cluster",
  connection: "k8s",
  title: { en: "Cluster" },
  icon: "server",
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

/** The Spotify page and the library's card (slice 28f): its library, a second player, and
 * the answers of its queries. Artwork is one picture for every cover. */
const LIB = "spotify.library";
const SPOTIFY_PAGE: Json = {
  id: "spotify.music",
  connection: "spotify",
  title: "Spotify",
  icon: "music",
  entities: [LIB, "spotify.pc", "spotify.pixel_8"],
  queries: ["media.home", "media.browse", "media.search", "media.detail", "spotify.queue"],
};
const SPOTIFY_ENTITIES: Json[] = [
  entity(LIB, "spotify", "media_source", "Spotify", { server: "Giorgos" }, { capabilities: ["browse", "search"] }),
  entity("spotify.pixel_8", "spotify", "media_player", "Pixel 8", { state: "idle", volume: 70 }, {
    capabilities: ["play", "pause", "seek", "volume", "next_previous"],
  }),
];

function music(native: string, kind: string, title: string, extra: Json = {}): Json {
  return { id: `${LIB}:${native}`, source: LIB, kind, title, image: "cover", playable: true, browsable: kind !== "track", ...extra };
}
const ALBUMS = ["Kind of Blue", "A Love Supreme", "Blue Train", "Mingus Ah Um", "Time Out", "Moanin'", "Somethin' Else", "Speak No Evil"].map(
  (title, i) => music(`spotify:album:a${i}`, "album", title, { subtitle: ["Miles Davis", "John Coltrane", "Charles Mingus", "Art Blakey"][i % 4], saved: true }),
);
const PLAYLISTS = ["Late night", "Sunday morning", "Focus", "Dinner with friends", "Rainy days", "Road trip"].map((title, i) =>
  music(`spotify:playlist:p${i}`, "playlist", title, { subtitle: "Giorgos" }),
);
const KIND_OF_BLUE = ["So What", "Freddie Freeloader", "Blue in Green", "All Blues", "Flamenco Sketches with a title long enough to be cut"].map(
  (title, i) =>
    music(`spotify:album:a0|spotify:track:t${i}`, "track", title, { subtitle: "Miles Davis", duration: [562, 589, 337, 693, 566][i], saved: i === 1 }),
);
const MILES = music("spotify:artist:r0", "artist", "Miles Davis");
const RECENT = KIND_OF_BLUE.slice(0, 3).map((t, i) => ({ ...t, id: `${LIB}:spotify:track:t${i}`, saved: null }));
const SPOTIFY_RESULTS: Record<string, unknown> = {
  "media.home": [
    { id: "recent", title: "Recently played", items: RECENT, node: `${LIB}:folder:recent` },
    { id: "playlists", title: "Your playlists", items: PLAYLISTS, node: `${LIB}:folder:playlists` },
    { id: "albums", title: "Saved albums", items: ALBUMS, node: `${LIB}:folder:albums` },
  ],
  "media.detail": (args: Json) =>
    String(args.item).includes("artist")
      ? { item: MILES, genres: ["jazz", "cool jazz"], people: [], sections: [
          { id: "top", title: "Popular", items: RECENT },
          { id: "albums", title: "Albums", items: ALBUMS.slice(0, 5), node: MILES.id },
        ] }
      : { item: ALBUMS[0], year: 1959, genres: ["jazz"], people: [], sections: [
          { id: "tracks", title: "Tracks", items: KIND_OF_BLUE, node: ALBUMS[0]!.id },
          { id: "artists", title: "Artists", items: [MILES] },
        ] },
  "media.browse": (args: Json) => ({ source: LIB, node: args.node, title: "Your playlists", items: [...PLAYLISTS, ...PLAYLISTS.map((p) => ({ ...p, id: `${String(p.id)}x` }))], next: "50" }),
  "media.search": (args: Json) => ({ source: LIB, title: args.query, items: [MILES, ...ALBUMS.slice(0, 4), ...PLAYLISTS.slice(0, 2), ...RECENT] }),
};

const CLIENT = (role: "owner" | "guest") => ({ id: "c1", name: "Test device", role, created_at: NOW - 86400, last_seen_at: NOW });

const TAPO_SETTINGS = {
  type: "object",
  required: ["username", "password", "mac"],
  properties: {
    username: { description: "Tapo account email", title: "Username", type: "string", writeOnly: true },
    password: { description: "Tapo account password", title: "Password", type: "string", writeOnly: true },
    mac: { description: "The device's MAC address, as the Tapo app shows it", title: "Mac", type: "string" },
    host: { anyOf: [{ type: "string" }, { type: "null" }], default: null, description: "The device's address, to try when broadcast misses it", title: "Host" },
    poll_seconds: { default: 15, maximum: 300, minimum: 5, title: "Poll Seconds", type: "integer" },
  },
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
      settings: { values: { mac: "AA:BB:CC:DD:EE:01", poll_seconds: 15 }, secrets_set: ["username", "password"] },
      guests: { light: true },
    }),
    admin("weather", "weather", "Weather", { health: { level: "degraded", problem: "Open-Meteo did not answer; showing the last forecast" } }),
    admin("spotify", "spotify", "Spotify"),
    admin("k8s", "k8s", "Kubernetes", { enabled: false, status: "stopped" }),
  ],
  "connections.plugins": [
    { id: "tapo", name: "TP-Link Tapo", single: false, oauth: false, settings: TAPO_SETTINGS },
    { id: "weather", name: "Weather", single: false, oauth: false, settings: { type: "object", properties: {} } },
    { id: "spotify", name: "Spotify", single: false, oauth: true, settings: { type: "object", properties: {} } },
    { id: "k8s", name: "Kubernetes", single: false, oauth: false, settings: { type: "object", properties: {} } },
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
  "spotify.queue": { source: LIB, title: "Queue", items: KIND_OF_BLUE.slice(1) },
};

export interface HubOptions {
  role?: "owner" | "guest";
  /** The hub says this device is not paired. */
  unpaired?: boolean;
  pending?: Json[];
  /** The TV: the hub sends this screen a film to play (it never loads, so it stays on its
   * first frame's overlay). */
  play?: boolean;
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
  /** Add the Spotify library, a second player and the Spotify page. */
  spotify?: boolean;
}

const FILM = {
  url: "/media/film.mkv",
  start: 0,
  duration: 5940,
  audio_tracks: [],
  subtitles: [{ id: "3", label: "English", url: null }],
  subtitle: null,
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
};

/** Answer the shell as a hub would, then open `path`. */
export async function openShell(page: Page, path: string, options: HubOptions = {}): Promise<void> {
  const role = options.role ?? "owner";
  await page.clock.setFixedTime(NOW * 1000);
  await page.routeWebSocket(/\/api\/ws$/, (ws) => {
    if (options.unpaired) {
      void ws.close({ code: 4401, reason: "unpaired" });
      return;
    }
    ws.send(JSON.stringify({ type: "hello", client: CLIENT(role), version: "0.1.0", locale: "en" }));
    const connections = options.cards
      ? [...CONNECTIONS, connection("pipewire", "pipewire", "PipeWire"), connection("screen", "screen", "Screens"), connection("lgtv", "lgtv", "LG TV"), connection("webcam", "webcam", "Webcam")]
      : CONNECTIONS;
    const entities = [
      ...ENTITIES,
      ...(options.cards ? CARD_ENTITIES : []),
      ...(options.cluster ? CLUSTER_ENTITIES : []),
      ...(options.automations ? [MORNING] : []),
      ...(options.spotify ? SPOTIFY_ENTITIES : []),
    ];
    const pages = [
      ...(role === "owner" ? PAGES : []),
      ...(options.cluster ? [CLUSTER_PAGE] : []),
      ...(options.spotify ? [SPOTIFY_PAGE] : []),
    ];
    ws.send(JSON.stringify({ type: "sync", connections, entities, pages }));
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as Json;
      if (msg.type === "channel" && msg.channel === "screen" && options.play && "profile" in msg) {
        ws.send(JSON.stringify({ type: "channel", channel: "screen", player: "screen.tv" }));
        ws.send(JSON.stringify({ type: "channel", channel: "screen", id: 1, command: "play", stream: FILM }));
      } else if (msg.type === "channel" && msg.channel === "agent" && options.agent && !("do" in msg)) {
        ws.send(JSON.stringify({ type: "channel", channel: "agent", event: "status", available: true, reason: null, model: "qwen3:14b", session: options.runs ? "s1" : null, runs: options.runs ?? [] }));
      } else if (msg.type === "channel" && msg.channel === "pairing") {
        ws.send(JSON.stringify({ type: "channel", channel: "pairing", pending: options.pending ?? [] }));
      } else if (msg.type === "call") {
        const op = String(msg.op);
        const found = (options.spotify ? SPOTIFY_RESULTS[op] : undefined) ?? RESULTS[op];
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
    void route.fulfill({ path: join(REPO, UI_DIRS[plugin!]!, "dist", file!) });
  });
  await page.route(/\/media\/film\.mkv$/, () => undefined); // never answers: the film stays loading
  await page.routeWebSocket(/\/api\/video\/[^/]+\/mse$/, (ws) => void ws.close());
  await page.route(/\/api\/(?!ws$).*/, (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/pair")
      return route.fulfill({ json: { request_id: "r1", secret: "s", code: "482913", expires_at: NOW + 600, approve_url: null } });
    if (path === "/api/pair/check") return route.fulfill({ json: { status: "pending" } });
    if (/^\/api\/video\/[^/]+\/(snapshot\.jpg|mjpeg)$/.test(path)) return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
    if (/^\/api\/media\/[^/]+\/image\//.test(path)) return route.fulfill({ contentType: "image/svg+xml", body: COVER });
    return route.fulfill({ status: 404, json: { code: "not_found", message: path } });
  });
  await page.goto(path);
}
