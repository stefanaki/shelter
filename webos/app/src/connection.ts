// The WebSocket to the hub. Reconnects with backoff; stops when the hub says this client isn't
// paired (close code 4401). The TV calls no operations: it says hello and plays on channels.
import type {
  ChannelMessage,
  ConnectionMessage,
  HelloMessage,
  StateMessage,
  SyncMessage,
} from "./api.gen";

export type ConnStatus = "connecting" | "online" | "offline" | "unpaired";

/** What the TV reads of the hub's messages; it passes over the others. */
export type HubMessage =
  | HelloMessage
  | SyncMessage
  | ConnectionMessage
  | StateMessage
  | ChannelMessage
  | { type: "event" | "result" };

interface Handlers {
  message(msg: HubMessage): void;
  status(status: ConnStatus): void;
}

const UNPAIRED = 4401;
/** The hub answers every message on this channel; the answer proves the socket works. */
const PING_CHANNEL = "ping";
const PING_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
/** After waking up, a socket that can't answer a ping this fast is treated as dead. */
const WAKE_PONG_TIMEOUT_MS = 4_000;
/**
 * How long a connection attempt may hang. Short at first: after the TV wakes, the first
 * attempt often goes out before the network is back and never answers, and a fresh attempt
 * a moment later works. Longer on later tries, for a slow network.
 */
const CONNECT_TIMEOUTS_MS = [3_000, 6_000, 10_000];
const MAX_BACKOFF_MS = 15_000;

export class Connection {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;

  constructor(
    private readonly handlers: Handlers,
    private readonly url = defaultUrl(),
    private readonly makeSocket: (url: string) => WebSocket = (u) =>
      new WebSocket(u),
  ) {}

  start(): void {
    this.stopped = false;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.ws?.close(1000);
    this.cleanup();
  }

  /**
   * The TV woke up, the page became visible or the network came back: reconnect now. A
   * socket that looks open may have died meanwhile (the browser often doesn't notice), so
   * it has to answer a ping quickly or it's replaced.
   */
  nudge(): void {
    if (this.stopped) return;
    const ws = this.ws;
    if (ws?.readyState === WebSocket.OPEN) {
      this.ping(WAKE_PONG_TIMEOUT_MS);
      return;
    }
    clearTimeout(this.retryTimer);
    if (ws) this.discard(ws);
    this.attempt = 0;
    this.open();
  }

  /** False when not connected. */
  send(msg: object): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }

  private open(): void {
    this.handlers.status("connecting");
    const ws = this.makeSocket(this.url);
    this.ws = ws;
    const timeout =
      CONNECT_TIMEOUTS_MS[
        Math.min(this.attempt, CONNECT_TIMEOUTS_MS.length - 1)
      ];
    this.connectTimer = setTimeout(() => this.abandon(ws), timeout);
    ws.onopen = () => {
      clearTimeout(this.connectTimer);
      this.attempt = 0;
      this.handlers.status("online");
      this.pingTimer = setInterval(() => this.ping(), PING_MS);
    };
    ws.onmessage = (ev: MessageEvent<string>) => {
      let msg: HubMessage;
      try {
        msg = JSON.parse(ev.data) as HubMessage;
      } catch {
        return;
      }
      if (msg.type === "channel" && msg.channel === PING_CHANNEL) {
        clearTimeout(this.pongTimer);
        return;
      }
      this.handlers.message(msg);
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.cleanup();
      if (ev.code === UNPAIRED) {
        this.stopped = true;
        this.handlers.status("unpaired");
        return;
      }
      this.retryLater();
    };
  }

  private retryLater(): void {
    if (this.stopped) return;
    this.handlers.status("offline");
    const delay = Math.min(1000 * 2 ** this.attempt, MAX_BACKOFF_MS);
    this.attempt++;
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  /**
   * Give up on a socket that stopped working. Closing a dead connection can take minutes
   * to fire `close` (or never, after a sleep), so don't wait for it.
   */
  private abandon(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.discard(ws);
    this.retryLater();
  }

  private discard(ws: WebSocket): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    this.cleanup();
  }

  private ping(timeoutMs = PONG_TIMEOUT_MS): void {
    const ws = this.ws;
    if (ws?.readyState !== WebSocket.OPEN) return;
    const ping: ChannelMessage = { type: "channel", channel: PING_CHANNEL };
    ws.send(JSON.stringify(ping));
    clearTimeout(this.pongTimer);
    // A socket can stay "open" through sleep or a network change without working.
    this.pongTimer = setTimeout(() => this.abandon(ws), timeoutMs);
  }

  private cleanup(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    clearTimeout(this.connectTimer);
    this.ws = null;
  }
}

function defaultUrl(): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/api/ws`;
}
