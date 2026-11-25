// The fake hub's own operations and setup actions for the settings spec, answered as the
// hub does (architecture §5.3): paired clients, the connections an owner manages with their
// plugins and forms, suggestions, pending pairings, and a setup action.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ClientOut,
  ConnectionAdminOut,
  ErrorOut,
  FormSpec,
  JsonValue,
  OpenUrl,
  PendingOut,
  PluginOut,
  Role,
  SuggestionOut,
} from "../../../packages/ui/src/wire.gen";

export const NOW = Date.UTC(2026, 10, 20, 10, 30) / 1000;

export const CLIENT = (role: Role): ClientOut => ({
  id: "c1",
  name: "Test device",
  role,
  created_at: NOW - 86400,
  last_seen_at: NOW,
});

type Settings = Record<string, JsonValue>;

type Forms = Record<string, { form: FormSpec; values: Settings[] }>;
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, "..", path), "utf8"));

/** Each plugin's settings form and stored values, as typegen writes them for the SDK's tests. */
const CORPUS = readJson(
  "../../packages/ui/src/forms/corpus.gen.json",
) as Record<"plugins" | "cases", Forms>;
const FORMS = CORPUS.plugins;

const plugin = (id: string, name: string): PluginOut => ({
  id,
  name,
  form: FORMS[id]!.form,
});

function admin(
  id: string,
  name: string,
  extra: Partial<ConnectionAdminOut> = {},
): ConnectionAdminOut {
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
  const secrets = new Set(
    fields.filter((f) => f.node.kind === "secret").map((f) => f.name),
  );
  const value = values.at(-1)!;
  return {
    values: Object.fromEntries(
      Object.entries(value).filter(([key]) => !secrets.has(key)),
    ),
    secrets_set: Object.keys(value).filter((key) => secrets.has(key)),
  };
}

export const CONNECT_SPOTIFY = {
  op: "spotify.connect",
  description: "Connect your Spotify account",
};
export const SPOTIFY_LOGIN: OpenUrl = {
  url: "https://accounts.example/authorize?state=s1",
};

const SUGGESTIONS: SuggestionOut[] = [
  {
    value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:5.2:1.0-video-index0",
    label: "C270 HD WEBCAM",
    detail: "USB 5.2",
  },
  {
    value: "/dev/v4l/by-path/pci-0000:00:14.0-usb-0:6.1:1.0-video-index0",
    label: "Logitech BRIO",
    detail: "USB 6.1",
  },
];

const CLIENTS: ClientOut[] = [
  CLIENT("owner"),
  {
    id: "c2",
    name: "Living room TV",
    role: "guest",
    created_at: NOW - 3 * 86400,
    last_seen_at: NOW - 600,
  },
];

/** The connections and plugins of the hub, as `connections.list` and `connections.plugins`
 * give them. */
interface Admin {
  connections: ConnectionAdminOut[];
  plugins: PluginOut[];
}

const HOME: Admin = {
  connections: [
    admin("tapo_desk", "TP-Link Tapo", {
      settings: {
        values: { hosts: ["10.0.0.31", "10.0.0.32"], poll_seconds: 15 },
        secrets_set: ["username", "password"],
      },
      guests: { light: true },
    }),
    admin("weather", "Weather", {
      health: {
        level: "degraded",
        problem: "Open-Meteo did not answer; showing the last forecast",
      },
    }),
    admin("spotify", "Spotify", { setup: [CONNECT_SPOTIFY] }),
    admin("k8s", "Kubernetes", { enabled: false, status: "stopped" }),
  ],
  plugins: [
    plugin("tapo", "TP-Link Tapo"),
    plugin("weather", "Weather"),
    plugin("spotify", "Spotify"),
    plugin("k8s", "Kubernetes"),
    plugin("webcam", "Webcam"),
  ],
};

/** What each setup action returns, by operation. */
const SETUP_RESULTS: Record<string, OpenUrl | null> = {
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
const FORMS_ADMIN: Admin = {
  connections: Object.entries(ADDED).map(([id, name]) =>
    admin(id, name, { settings: storedSettings(id) }),
  ),
  plugins: Object.entries(ADDED).map(([id, name]) => plugin(id, name)),
};

/** The corpus's `Unions` and `Collections` models as plugins, each with a connection that
 * holds its fullest values. */
function caseOf(name: string): {
  connection: ConnectionAdminOut;
  plugin: PluginOut;
} {
  const { form, values } = CORPUS.cases[name]!;
  const id = name.toLowerCase();
  return {
    connection: admin(id, name, {
      settings: { values: values.at(-1)!, secrets_set: [] },
    }),
    plugin: { id, name, form },
  };
}
const CASES = ["Unions", "Collections"].map(caseOf);
const CASES_ADMIN: Admin = {
  connections: CASES.map((c) => c.connection),
  plugins: CASES.map((c) => c.plugin),
};

/** Which connections the hub has, and who asks. */
export interface Asking {
  role: Role;
  forms?: boolean;
  cases?: boolean;
  pending?: PendingOut[];
}

export type Answer = { result: JsonValue } | { error: ErrorOut };

const HUB_NAMESPACES = ["connections", "clients", "pairing"];

const fail = (code: string, message: string): Answer => ({
  error: { code, message, issues: [] },
});
const ok = (result: JsonValue): Answer => ({ result });

/** The answer to a hub operation or a setup action; null for any other operation. */
export function answerAdmin(
  target: string,
  op: string,
  args: Record<string, JsonValue>,
  asking: Asking,
): Answer | null {
  const hub = asking.forms ? FORMS_ADMIN : asking.cases ? CASES_ADMIN : HOME;
  const namespace = op.split(".")[0]!;
  if (HUB_NAMESPACES.includes(namespace)) {
    if (asking.role !== "owner")
      return fail("permission_denied", `${op} is for owners`);
    if (target !== namespace)
      return fail("not_found", `${target} has no ${op}`);
    return answerHubOperation(op, args, hub, asking.pending ?? []);
  }
  const setup = hub.connections.find((c) => c.setup.some((s) => s.op === op));
  if (setup === undefined) return null;
  if (asking.role !== "owner")
    return fail("permission_denied", `${op} is for owners`);
  const connection = hub.connections.find((c) => c.id === target);
  if (connection === undefined)
    return fail("not_found", `no connection ${target}`);
  if (connection.plugin !== namespace)
    return fail(
      "invalid_arguments",
      `${target} is not a connection of ${namespace}`,
    );
  if (!connection.enabled || connection.status !== "running")
    return fail("unavailable", `${target} is not running`);
  return ok(SETUP_RESULTS[op] ?? null);
}

function settingsOf(value: JsonValue): Settings {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? { ...value }
    : {};
}

function answerHubOperation(
  op: string,
  args: Record<string, JsonValue>,
  hub: Admin,
  pending: PendingOut[],
): Answer {
  const id = String(args.id ?? "");
  const connection = hub.connections.find((c) => c.id === id);
  const request = pending.find((r) => r.code === args.code);
  switch (op) {
    case "connections.list":
      return ok(hub.connections);
    case "connections.plugins":
      return ok(hub.plugins);
    case "connections.suggest":
      return ok(SUGGESTIONS);
    case "connections.add": {
      const added = hub.plugins.find((p) => p.id === args.plugin);
      if (added === undefined)
        return fail(
          "invalid_arguments",
          `plugin ${String(args.plugin)} is not installed`,
        );
      return ok(
        admin(id || added.id, added.name, {
          settings: { values: settingsOf(args.settings), secrets_set: [] },
        }),
      );
    }
    case "connections.change":
      if (connection === undefined)
        return fail("not_found", `no connection ${id}`);
      return ok({
        ...connection,
        settings: { ...connection.settings, values: settingsOf(args.settings) },
      });
    case "connections.set_enabled":
      if (connection === undefined)
        return fail("not_found", `no connection ${id}`);
      return ok({
        ...connection,
        enabled: args.enabled === true,
        status: args.enabled === true ? "running" : "stopped",
      });
    case "connections.remove":
      return connection === undefined
        ? fail("not_found", `no connection ${id}`)
        : ok(null);
    case "connections.set_guests":
      return ok(null);
    case "clients.list":
      return ok(CLIENTS);
    case "clients.revoke":
      return CLIENTS.some((c) => c.id === id)
        ? ok(null)
        : fail("not_found", `no client ${id}`);
    case "pairing.pending":
      return ok(pending);
    case "pairing.approve":
      if (request === undefined)
        return fail("not_found", `no request ${String(args.code)}`);
      return ok({
        ...request,
        name: typeof args.name === "string" ? args.name : request.name,
      });
    case "pairing.deny":
      return request === undefined
        ? fail("not_found", `no request ${String(args.code)}`)
        : ok(request);
    default:
      return fail("not_found", op);
  }
}
