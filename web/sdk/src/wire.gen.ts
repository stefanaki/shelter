/* Written by hand to docs/architecture-v3.md §5.4 until `make typegen` generates it from the kernel's wire models (slice 14). */

export type JsonValue = unknown;
export type Role = "owner" | "guest";
export type Locale = "en" | "el";
export type EntityStatus = "live" | "offline" | "restored";
export type RunStatus = "starting" | "running" | "error" | "stopped";
/**
 * Every message the hub sends on the socket.
 */
export type HubMessage =
  | HelloMessage
  | SyncMessage
  | ConnectionMessage
  | StateMessage
  | EventMessage
  | ResultMessage
  | ChannelMessage;
/**
 * Every message a client sends on the socket.
 */
export type ClientMessage = CallMessage | ChannelMessage;

export interface HelloMessage {
  type: "hello";
  client: ClientOut;
  version: string;
  locale: Locale;
}
export interface ClientOut {
  id: string;
  name: string;
  role: Role;
  created_at: number;
  last_seen_at: number | null;
}
/**
 * Everything this client may see, once, right after `hello`. Each entity's state follows
 * as a `state` message.
 */
export interface SyncMessage {
  type: "sync";
  connections: ConnectionOut[];
  entities: EntityOut[];
}
export interface ConnectionOut {
  id: string;
  plugin: string;
  name: string;
  status: RunStatus;
  health: Health;
  /**
   * Its plugin's UI bundle; null draws the shell's fallback.
   */
  ui: UiOut | null;
  /**
   * The ids of its setup operations.
   */
  setup: string[];
}
export interface Health {
  level: "ok" | "degraded" | "error";
  problem: string | null;
}
/**
 * A plugin's built UI: the URLs of its entry and its CSS, and its pages from its manifest.
 */
export interface UiOut {
  entry: string;
  css: string[];
  pages: PageOut[];
}
export interface PageOut {
  id: string;
  /**
   * One string, or one per locale.
   */
  title:
    | string
    | {
        [k: string]: string;
      };
  /**
   * A Phosphor icon's name in kebab-case.
   */
  icon: string | null;
  guests: boolean;
}
export interface EntityOut {
  id: string;
  connection: string;
  name: string;
  /**
   * Its type ids, most specific first.
   */
  types: string[];
  guests: boolean;
}
/**
 * Replaces what the client knows of one connection and its entities. `connection` is null
 * when it is gone, or no longer in this client's view.
 */
export interface ConnectionMessage {
  type: "connection";
  id: string;
  connection: ConnectionOut | null;
  entities: EntityOut[];
}
export interface StateMessage {
  type: "state";
  id: string;
  value: {
    [k: string]: JsonValue;
  } | null;
  status: EntityStatus;
  at: number;
}
export interface EventMessage {
  type: "event";
  entity: string;
  /**
   * The event's type id, such as `demo.pressed`.
   */
  event: string;
  data: {
    [k: string]: JsonValue;
  };
}
/**
 * The answer to a `call`. Its state changes arrive separately, before or after it.
 */
export interface ResultMessage {
  type: "result";
  id: number | string;
  ok: boolean;
  result: JsonValue;
  error: ErrorOut | null;
}
export interface ErrorOut {
  code: string;
  message: string;
  /**
   * Empty for every error but `invalid_arguments` from a validated value.
   */
  issues: IssueOut[];
}
/**
 * One problem at its place in the arguments or settings.
 */
export interface IssueOut {
  loc: (string | number)[];
  type: string;
  message: string;
  ctx: {
    [k: string]: JsonValue;
  };
}
/**
 * A message on a channel, both ways. Its body is the extra fields. `id` marks a request from
 * the hub; the client's answer names it as `reply`.
 */
export interface ChannelMessage {
  type: "channel";
  channel: string;
  id?: number | null;
  reply?: number | null;
  [k: string]: unknown;
}
export interface CallMessage {
  type: "call";
  id: number | string;
  /**
   * An entity id or a connection id.
   */
  target: string;
  /**
   * The operation id, such as `tapo.light.set`.
   */
  op: string;
  args?: {
    [k: string]: JsonValue;
  };
  confirmed?: boolean;
}
