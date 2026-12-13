import type { Page, WebSocketRoute } from "@playwright/test";
import type {
  CallMessage,
  ChannelMessage,
  ClientMessage,
  ConnectionOut,
  HubMessage,
  JsonValue,
  PairStartOut,
  PendingOut,
  Role,
} from "../../../packages/ui/src/wire.gen";
import { answerAdmin, CLIENT, NOW } from "./admin";
import { AGENT_CHANNEL, FakeAgent } from "./agent";
import type { AgentRunOut } from "../src/core/agent.gen";
import {
  FIXTURE_CONNECTION,
  FIXTURE_MODULE,
  FIXTURE_UI,
  FIXTURES,
  SIZED,
  type Fixture,
  type SizedFixture,
} from "./fixture";
import { answerAutomation, AUTOMATION_FIXTURES } from "./automations";
import {
  artwork,
  MEDIA_ART,
  GALLERY_CONNECTION,
  GALLERY_FIXTURES,
  GALLERY_MODULE,
  GALLERY_UI,
  MEDIA_CONNECTION,
} from "./gallery";
import {
  answerJellyfin,
  FILM,
  JELLYFIN_CONNECTIONS,
  JELLYFIN_FIXTURES,
  JELLYFIN_STREAM,
} from "./jellyfin";
import { NEWS_IMAGES, newsFixtures, newsImage } from "./news";
import {
  AUTOMATION_CONNECTION,
  BLUETOOTH_FIXTURES,
  CLUSTER_CONNECTION,
  CLUSTER_FIXTURES,
  CLUSTER_RESULTS,
  PLUG_RESULTS,
  livePicture,
  LIVE_ROUTES,
  NEWS_CONNECTION,
  PLUGIN_CONNECTIONS,
  PLUGIN_SIZED,
  SPOTIFY_CONNECTION,
  uiFile,
  WEBCAM_CONNECTION,
} from "./plugins";
import { FakeScreen, SCREEN_CHANNEL, webPlayerFixtures } from "./player";
import {
  BACK_DOOR_DEVICE,
  BACK_DOOR_SENSOR,
  PANTRY_SENSORS,
  SimulatedPairing,
  ZIGBEE_DEVICES,
  HELD,
  ZIGBEE_RESULTS,
} from "./zigbee";
import { answerSpotify, COVER, SPOTIFY_ART, SPOTIFY_FIXTURES } from "./spotify";
import {
  GROUP_NETWORK,
  SimulatedBindings,
  SimulatedGroups,
} from "./zigbeeGroups";

function connection(id: string, name: string): ConnectionOut {
  return {
    id,
    plugin: id,
    plugin_name: name,
    name,
    status: "running",
    health: { level: "ok", problem: null },
    ui: null,
  };
}

const NOTES = connection("notes", "Notes");
const SHOPPING: Fixture = {
  entity: {
    id: "notes.shopping",
    connection: "notes",
    name: "Shopping list",
    types: ["notes.list"],
    guests: true,
  },
  value: { items: 3 },
};
const AGENT = connection("agent", "Assistant");
const NOTIFY = connection("notify", "Notifications");

export interface HubOptions {
  role?: Role;
  unpaired?: boolean;
  cards?: boolean;
  /** With `cards` or `zigbeeGroups`: a change waits for Zigbee2MQTT to restart, as the
   * simulator starts. */
  restartWaits?: boolean;
  /** Add the simulator's lights and switches, their devices, its group and its remote, and
   * answer the group operations, `bind` and `unbind` (`zigbeeGroups.ts`). */
  zigbeeGroups?: boolean;
  pending?: PendingOut[];
  forms?: boolean;
  cases?: boolean;
  cluster?: boolean;
  /** Add the Bluetooth entity with paired outputs and a scan's find. */
  bluetooth?: boolean;
  gallery?: boolean;
  news?: boolean;
  /** Add the Spotify connection, its library and players, the Spotify page and the media
   * connection for its covers. */
  spotify?: boolean;
  /** Add the Jellyfin library with its page, two screens to play on and the media
   * connection for its art. */
  jellyfin?: boolean;
  agent?: boolean;
  runs?: AgentRunOut[];
  runningClock?: boolean;
  /** Add the automation connection with a scene, an automation with triggers and the
   * Automations page. */
  automations?: boolean;
  /** This client is a screen of the media connection, with Spotify's desk speakers playing;
   * `film`: the media connection plays a film on it at once. */
  webPlayer?: boolean | "film";
  /** Each call the client sends, kept here in order for the test to read. */
  calls?: SentCall[];
}

export interface SentCall {
  target: string;
  op: string;
  args: Record<string, unknown>;
}

export const CARDS: SizedFixture[] = [...SIZED, ...PLUGIN_SIZED];

/** What a client of `role` sees: a guest gets the entities for guests, and the connections
 * it sees through one of them or, while the connection runs, a page for guests; with only
 * those pages and the health's level. */
function viewFor(
  role: Role,
  connections: ConnectionOut[],
  fixtures: Fixture[],
): { connections: ConnectionOut[]; fixtures: Fixture[] } {
  if (role === "owner") return { connections, fixtures };
  const shown = fixtures.filter((f) => f.entity.guests);
  const seen = connections.flatMap((c) => {
    const pages = (c.ui?.pages ?? []).filter((p) => p.guests);
    const throughPage = c.status === "running" && pages.length > 0;
    if (!throughPage && !shown.some((f) => f.entity.connection === c.id))
      return [];
    return [
      {
        ...c,
        health: { level: c.health.level, problem: null },
        ui: c.ui && { ...c.ui, pages },
      },
    ];
  });
  return { connections: seen, fixtures: shown };
}

class FakeHub {
  private readonly states = new Map<string, Record<string, JsonValue>>();
  private readonly lights = new Set<string>();
  private readonly agentChannel: ((message: ChannelMessage) => void) | null;
  private readonly screen: FakeScreen | null;
  private names = new Map<string, string>();
  private readonly pairing: SimulatedPairing;
  private readonly groups = new SimulatedGroups();
  private readonly bindings = new SimulatedBindings();
  private view: { connections: ConnectionOut[]; fixtures: Fixture[] } = {
    connections: [],
    fixtures: [],
  };

  constructor(
    private readonly ws: WebSocketRoute,
    private readonly role: Role,
    private readonly options: HubOptions,
    private readonly agent: FakeAgent | null,
  ) {
    this.pairing = new SimulatedPairing(options.restartWaits ?? false);
    this.agentChannel =
      agent &&
      agent.socket(
        (message) => this.send(message),
        () => void ws.close(),
      );
    this.screen = options.webPlayer
      ? new FakeScreen(
          (message) => this.send(message),
          options.webPlayer === "film",
          (id) => this.names.get(id) ?? id,
        )
      : null;
  }

  open(connections: ConnectionOut[], fixtures: Fixture[]): void {
    const view = viewFor(this.role, connections, fixtures);
    this.view = { connections: view.connections, fixtures: [...view.fixtures] };
    this.names = new Map(
      view.fixtures.map((f) => [f.entity.id, f.entity.name]),
    );
    this.send({
      type: "hello",
      client: CLIENT(this.role),
      version: "3.0.0",
      locale: "en",
    });
    this.send({
      type: "sync",
      connections: view.connections,
      entities: view.fixtures.map((f) => f.entity),
    });
    for (const { entity, value } of view.fixtures) {
      if (entity.types.includes("fixture.light")) this.lights.add(entity.id);
      this.setState(entity.id, value);
    }
    this.ws.onMessage((raw) =>
      this.receive(JSON.parse(String(raw)) as ClientMessage),
    );
  }

  private send(message: HubMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  private setState(id: string, value: Record<string, JsonValue>): void {
    this.states.set(id, value);
    this.send({ type: "state", id, value, status: "live", at: NOW });
  }

  /** New entities of one connection in view, as the hub sends them: the connection again
   * with every entity it has, then their states. */
  private add(added: Fixture[]): void {
    const connection = this.view.connections.find(
      (c) => c.id === added[0]?.entity.connection,
    );
    if (!connection) return;
    for (const fixture of added) {
      this.view.fixtures.push(fixture);
      this.names.set(fixture.entity.id, fixture.entity.name);
    }
    this.send({
      type: "connection",
      id: connection.id,
      connection,
      entities: this.view.fixtures
        .filter((f) => f.entity.connection === connection.id)
        .map((f) => f.entity),
    });
    for (const fixture of added)
      this.setState(fixture.entity.id, fixture.value);
  }

  private receive(message: ClientMessage): void {
    if (message.type === "call") return this.call(message);
    if (message.channel === "ping")
      return this.send({ type: "channel", channel: "ping" });
    if (message.channel === AGENT_CHANNEL && this.agentChannel)
      return this.agentChannel(message);
    if (message.channel === SCREEN_CHANNEL && this.screen)
      return this.screen.channel(message);
    if (message.channel === "pairing" && this.role === "owner") {
      this.send({
        type: "channel",
        channel: "pairing",
        pending: this.options.pending ?? [],
      });
    }
  }

  /** `fixture.light.set` on a light merges its arguments into the light's state, which
   * arrives before the result; with `automations`, its queries answer from `automations.ts`,
   * with `cluster` from `plugins.ts`, with `spotify` (or `webPlayer`, for its desk speakers)
   * the library's queries and the players' queue from `spotify.ts`, with `jellyfin` the
   * library's queries and the screens' play from `jellyfin.ts`, and with `webPlayer` this
   * client's player from `player.ts`, and with `zigbeeGroups` the group operations and
   * `bind` and `unbind` from `zigbeeGroups.ts`; `admin.ts` answers the hub's operations and the
   * setup actions, `agent.ts` the agent connection's; any other call is not found. */
  private call({ id, target, op, args = {} }: CallMessage): void {
    this.options.calls?.push({ target, op, args });
    const state = this.states.get(target);
    if (op === "fixture.light.set" && state && this.lights.has(target)) {
      this.setState(target, { ...state, ...args });
      return this.send({
        type: "result",
        id,
        ok: true,
        result: null,
        error: null,
      });
    }
    const screen = this.screen?.call(target, op, args);
    if (screen !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: screen,
        error: null,
      });
    const automation = this.options.automations
      ? answerAutomation(target, op)
      : undefined;
    if (automation !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: automation,
        error: null,
      });
    const groups = this.options.zigbeeGroups
      ? (this.groups.answer(op, args as Record<string, JsonValue>) ??
        this.bindings.answer(op, args as Record<string, JsonValue>))
      : undefined;
    if (groups !== undefined) {
      this.send({
        type: "result",
        id,
        ok: true,
        result: groups.result,
        error: null,
      });
      if (groups.added.length > 0) this.add(groups.added);
      for (const changed of groups.states)
        this.setState(changed.id, changed.value);
      return;
    }
    const pairing =
      this.options.cards || this.options.zigbeeGroups
        ? this.pairing.answer(op, args as Record<string, JsonValue>, (result) =>
            this.send({ type: "result", id, ok: true, result, error: null }),
          )
        : undefined;
    if (pairing === HELD) return;
    if (pairing !== undefined) {
      this.send({ type: "result", id, ok: true, result: pairing, error: null });
      if (this.pairing.takeDevice())
        this.add([BACK_DOOR_DEVICE, BACK_DOOR_SENSOR]);
      return;
    }
    const cardResult = this.options.cards
      ? (PLUG_RESULTS[op] ?? ZIGBEE_RESULTS[op])
      : undefined;
    if (cardResult !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: cardResult,
        error: null,
      });
    const cluster =
      this.options.cluster && target === CLUSTER_CONNECTION.id
        ? CLUSTER_RESULTS[op]
        : undefined;
    if (cluster !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: cluster,
        error: null,
      });
    const jellyfin = this.options.jellyfin
      ? answerJellyfin(target, op, args)
      : undefined;
    if (jellyfin !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: jellyfin,
        error: null,
      });
    const spotify =
      this.options.spotify || this.options.webPlayer
        ? answerSpotify(target, op, args)
        : undefined;
    if (spotify !== undefined)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: spotify,
        error: null,
      });
    const answer =
      target === AGENT.id
        ? (this.agent?.call(op, this.role) ?? null)
        : answerAdmin(target, op, args, { ...this.options, role: this.role });
    if (answer && "result" in answer)
      return this.send({
        type: "result",
        id,
        ok: true,
        result: answer.result,
        error: null,
      });
    if (answer)
      return this.send({
        type: "result",
        id,
        ok: false,
        result: null,
        error: answer.error,
      });
    this.send({
      type: "result",
      id,
      ok: false,
      result: null,
      error: { code: "not_found", message: `${target} ${op}`, issues: [] },
    });
  }
}

const PAIR_START: PairStartOut = {
  request_id: "r1",
  secret: "s",
  code: "482913",
  expires_at: NOW + 600,
  approve_url: null,
};

export async function openShell(
  page: Page,
  path: string,
  options: HubOptions = {},
): Promise<void> {
  if (options.runningClock) await page.clock.setSystemTime(NOW * 1000);
  else await page.clock.setFixedTime(NOW * 1000);
  const agent = options.agent ? new FakeAgent(options.runs ?? []) : null;
  const connections = [
    FIXTURE_CONNECTION,
    ...PLUGIN_CONNECTIONS,
    ...(options.cluster ? [CLUSTER_CONNECTION] : []),
    ...(options.news ? [NEWS_CONNECTION] : []),
    ...(options.automations || options.cards ? [AUTOMATION_CONNECTION] : []),
    ...(options.cards ? [WEBCAM_CONNECTION] : []),
    NOTES,
    AGENT,
    NOTIFY,
    ...(options.gallery ? [GALLERY_CONNECTION] : []),
    ...(options.spotify || options.webPlayer ? [SPOTIFY_CONNECTION] : []),
    ...(options.jellyfin ? JELLYFIN_CONNECTIONS : []),
    ...(options.gallery ||
    options.spotify ||
    options.jellyfin ||
    options.cards ||
    options.webPlayer
      ? [MEDIA_CONNECTION]
      : []),
  ];
  const fixtures = [
    ...FIXTURES,
    ...(options.cards ? CARDS.map((s) => s.fixture) : []),
    ...(options.cards ? [...ZIGBEE_DEVICES, ...PANTRY_SENSORS] : []),
    ...(options.zigbeeGroups ? GROUP_NETWORK : []),
    ...(options.cluster ? CLUSTER_FIXTURES : []),
    ...(options.bluetooth ? BLUETOOTH_FIXTURES : []),
    ...(options.news ? newsFixtures(NOW) : []),
    ...(options.automations ? AUTOMATION_FIXTURES : []),
    SHOPPING,
    ...(options.gallery ? GALLERY_FIXTURES : []),
    ...(options.spotify ? SPOTIFY_FIXTURES : []),
    ...(options.jellyfin ? JELLYFIN_FIXTURES : []),
    ...(options.webPlayer ? webPlayerFixtures(options.spotify ?? false) : []),
  ];
  await page.routeWebSocket(/\/api\/ws$/, (ws) => {
    if (options.unpaired)
      return void ws.close({ code: 4401, reason: "not paired" });
    new FakeHub(ws, options.role ?? "owner", options, agent).open(
      connections,
      fixtures,
    );
  });
  await page.route(/\/plugins\/[a-z0-9_]+\/ui\/.+$/, (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === FIXTURE_UI.entry)
      return route.fulfill({
        contentType: "text/javascript",
        body: FIXTURE_MODULE,
      });
    if (path === GALLERY_UI.entry)
      return route.fulfill({
        contentType: "text/javascript",
        body: GALLERY_MODULE,
      });
    const [, plugin, file] =
      /^\/plugins\/([a-z0-9_]+)\/ui\/([^/]+)$/.exec(path) ?? [];
    const built = plugin && file ? uiFile(plugin, file) : null;
    return built
      ? route.fulfill({ path: built })
      : route.fulfill({ status: 404 });
  });
  await page.route(MEDIA_ART, (route, request) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: artwork(new URL(request.url()).pathname),
    }),
  );
  await page.route(SPOTIFY_ART, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: COVER }),
  );
  await page.route(NEWS_IMAGES, (route, request) =>
    route.fulfill(newsImage(request.url())),
  );
  await page.route(JELLYFIN_STREAM, (route) =>
    route.fulfill({ path: FILM, contentType: "video/webm" }),
  );
  await page.route(LIVE_ROUTES, (route, request) =>
    route.fulfill(livePicture(request.url())),
  );
  await page.routeWebSocket(LIVE_ROUTES, (ws) => void ws.close());
  await page.route(/\/api\/(?!ws$).*/, (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/pair") return route.fulfill({ json: PAIR_START });
    if (path === "/api/pair/check")
      return route.fulfill({ json: { status: "pending" } });
    return route.fulfill({
      status: 404,
      json: { code: "not_found", message: path },
    });
  });
  await page.goto(path);
}
