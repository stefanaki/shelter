// What the fake hub's kernel operations answer for the settings spec: paired clients, the
// connections an owner manages with their plugins and forms, suggestions, and a setup action.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ClientOut, ConnectionAdminOut, FormSpec, JsonValue, OpenUrl, PluginOut, Role, SuggestionOut } from "../sdk/src/wire.gen";

export const NOW = Date.UTC(2026, 10, 20, 10, 30) / 1000;

export const CLIENT = (role: Role): ClientOut => ({ id: "c1", name: "Test device", role, created_at: NOW - 86400, last_seen_at: NOW });

type Settings = Record<string, JsonValue>;
type Results = Record<string, JsonValue>;

/** Each plugin's settings form and stored values, as typegen writes them for the SDK's tests. */
const CORPUS = JSON.parse(readFileSync(join(import.meta.dirname, "..", "sdk/src/forms/corpus.gen.json"), "utf8")) as Record<
  "plugins" | "cases",
  Record<string, { form: FormSpec; values: Settings[] }>
>;
const FORMS = CORPUS.plugins;

const plugin = (id: string, name: string): PluginOut => ({ id, name, form: FORMS[id]!.form });

function admin(id: string, name: string, extra: Partial<ConnectionAdminOut> = {}): ConnectionAdminOut {
  return {
    id,
    plugin: id.split("_")[0]!,
    name,
    status: "running",
    health: { level: "ok", problem: null },
    ui: null,
    enabled: true,
    settings: { values: {}, secrets_set: [] },
    guests: {},
    setup: [],
    ...extra,
  };
}

/** A plugin's fullest stored settings from the corpus, as the hub sends them: its secrets held. */
function storedSettings(id: string): ConnectionAdminOut["settings"] {
  const { form, values } = FORMS[id]!;
  const fields = form.root.kind === "object" ? form.root.fields : [];
  const secrets = new Set(fields.filter((f) => f.node.kind === "secret").map((f) => f.name));
  const value = values.at(-1)!;
  return {
    values: Object.fromEntries(Object.entries(value).filter(([key]) => !secrets.has(key))),
    secrets_set: Object.keys(value).filter((key) => secrets.has(key)),
  };
}

export const CONNECT_SPOTIFY = { op: "spotify.connect", description: "Connect your Spotify account" };
export const SPOTIFY_LOGIN: OpenUrl = { url: "https://accounts.example/authorize?state=s1" };

const SUGGESTIONS: SuggestionOut[] = [
  { value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:5.2:1.0-video-index0", label: "C270 HD WEBCAM", detail: "USB 5.2" },
  { value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:6.1:1.0-video-index0", label: "Logitech BRIO", detail: "USB 6.1" },
];

/** Results by operation. */
export const RESULTS: Results = {
  "clients.list": [CLIENT("owner"), { id: "c2", name: "Living room TV", role: "guest", created_at: NOW - 3 * 86400, last_seen_at: NOW - 600 }],
  "connections.list": [
    admin("tapo_desk", "TP-Link Tapo", {
      settings: { values: { hosts: ["10.0.0.31", "10.0.0.32"], poll_seconds: 15 }, secrets_set: ["username", "password"] },
      guests: { light: true },
    }),
    admin("weather", "Weather", { health: { level: "degraded", problem: "Open-Meteo did not answer; showing the last forecast" } }),
    admin("spotify", "Spotify", { setup: [CONNECT_SPOTIFY] }),
    admin("k8s", "Kubernetes", { enabled: false, status: "stopped" }),
  ],
  "connections.plugins": [
    plugin("tapo", "TP-Link Tapo"),
    plugin("weather", "Weather"),
    plugin("spotify", "Spotify"),
    plugin("k8s", "Kubernetes"),
    plugin("webcam", "Webcam"),
  ],
  "connections.suggest": SUGGESTIONS,
  [CONNECT_SPOTIFY.op]: SPOTIFY_LOGIN,
};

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

/** A connection of each plugin a person adds, with its fullest stored settings. */
export const FORM_RESULTS: Results = {
  "connections.list": Object.entries(ADDED).map(([id, name]) => admin(id, name, { settings: storedSettings(id) })),
  "connections.plugins": Object.entries(ADDED).map(([id, name]) => plugin(id, name)),
};

/** The corpus's `Unions` and `Collections` models as plugins, each with a connection that
 * holds its fullest values. */
function caseOf(name: string): { connection: ConnectionAdminOut; plugin: PluginOut } {
  const { form, values } = CORPUS.cases[name]!;
  const id = name.toLowerCase();
  return { connection: admin(id, name, { settings: { values: values.at(-1)!, secrets_set: [] } }), plugin: { id, name, form } };
}
const CASES = ["Unions", "Collections"].map(caseOf);

export const CASE_RESULTS: Results = {
  "connections.list": CASES.map((c) => c.connection),
  "connections.plugins": CASES.map((c) => c.plugin),
};
