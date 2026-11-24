/* Written by hand to docs/architecture-v3.md §5.4 until `make typegen` generates it from the kernel's wire models (slice 14);
   the form spec and the query data are core's models (slices 12 and 25); the admin results are the kernel's
   (`shelter.admin.models`) and `OpenUrl` core's. */

export type JsonValue = unknown;
export type Role = "owner" | "guest";
export type Locale = "en" | "el";
export type EntityStatus = "live" | "offline" | "restored";
export type RunStatus = "starting" | "running" | "error" | "stopped";
export type HealthLevel = "ok" | "degraded" | "error";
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
}
export interface Health {
  level: HealthLevel;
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
/**
 * What owners get on the `pairing` channel: every pending request.
 */
export interface PairingNotice {
  pending: PendingOut[];
}
export interface PendingOut {
  code: string;
  name: string;
  created_at: number;
  expires_at: number;
}
export type PairingStatus = "pending" | "approved" | "denied";
/**
 * The answer to `POST /api/pair`: the code an owner approves, and what the device checks
 * its request with.
 */
export interface PairStartOut {
  request_id: string;
  secret: string;
  code: string;
  expires_at: number;
  /**
   * Where an owner approves it, when the hub knows its public URL.
   */
  approve_url: string | null;
}
/**
 * The answer to `POST /api/pair/check`.
 */
export interface PairCheckOut {
  status: PairingStatus;
  client?: ClientOut | null;
  token?: string | null;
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
/**
 * An operation call that runs later: an automation's step, or what `capture` gives.
 */
export interface Call {
  /**
   * An entity id or a connection id
   */
  target: string;
  /**
   * The operation id, such as tapo.light.set
   */
  op: string;
  args: {
    [k: string]: JsonValue;
  };
}
/**
 * Integer bounds that differ per device, such as a light's color temperatures.
 */
export interface Range {
  min: number;
  max: number;
}
/**
 * One string, or one per locale.
 */
export type LocalText =
  | string
  | {
      [k: string]: string | undefined;
    };
/**
 * Values over time: an `@query` operation's result for a chart.
 */
export interface SeriesData {
  kind: "series";
  series: Series[];
  times: number[];
  unit: string | null;
}
/**
 * One named line of a chart.
 */
export interface Series {
  name: string;
  values: (number | null)[];
}
/**
 * Rows keyed by column: an `@query` operation's result for a table.
 */
export interface TableData {
  columns: TableColumn[];
  kind: "table";
  rows: {
    [k: string]: string | number | null | undefined;
  }[];
}
/**
 * A table's column: the rows' `key`, its heading and its alignment.
 */
export interface TableColumn {
  align: "start" | "end";
  key: string;
  label: LocalText;
}
/**
 * A value a plugin suggests for a settings field.
 */
export interface SuggestionOut {
  detail: string | null;
  label: string;
  value: string;
}
/**
 * What an owner manages of a connection.
 */
export interface ConnectionAdminOut {
  id: string;
  plugin: string;
  name: string;
  status: RunStatus;
  health: Health;
  /**
   * Its plugin's UI bundle; null draws the shell's fallback.
   */
  ui: UiOut | null;
  enabled: boolean;
  settings: SettingsOut;
  guests: {
    [k: string]: boolean;
  };
  setup: SetupOut[];
}
/**
 * A connection's settings for its form. Secret values never leave the hub.
 */
export interface SettingsOut {
  values: {
    [k: string]: JsonValue;
  };
  secrets_set: string[];
}
/**
 * A setup action of a connection: a button whose text is the description.
 */
export interface SetupOut {
  op: string;
  description: string;
}
export interface PluginOut {
  id: string;
  name: string;
  form: FormSpec;
}
/**
 * A setup action's result: the shell opens `url` in the browser.
 */
export interface OpenUrl {
  url: string;
}
export type FormNode =
  | TextNode
  | NumberNode
  | BooleanNode
  | ChoiceNode
  | SecretNode
  | ObjectNode
  | ListNode
  | TupleNode
  | MapNode
  | UnionNode
  | RefNode
  | ConstNode
  | JsonNode;
export type Bound = number;
export type Choice = string | number | boolean;
export type JsonReason = "any" | "unknown" | "failed";
export type TextFormat =
  | "plain"
  | "multiline"
  | "code"
  | "url"
  | "email"
  | "ip"
  | "path"
  | "date"
  | "time"
  | "datetime"
  | "duration";
/**
 * A form: its root object and the nodes of the recursive models it holds, by name.
 */
export interface FormSpec {
  defs: {
    [k: string]: FormNode | undefined;
  };
  root: ObjectNode | JsonNode;
}
export interface TextNode {
  format: TextFormat;
  help: string | null;
  kind: "text";
  label: string | null;
  max_length: number | null;
  min_length: number | null;
  nullable: boolean;
  pattern: string | null;
  /**
   * The plugin's suggestion source
   */
  suggest: string | null;
}
export interface NumberNode {
  exclusive_maximum: Bound | null;
  exclusive_minimum: Bound | null;
  help: string | null;
  integer: boolean;
  kind: "number";
  label: string | null;
  maximum: Bound | null;
  minimum: Bound | null;
  multiple_of: Bound | null;
  nullable: boolean;
  unit: string | null;
}
export interface BooleanNode {
  help: string | null;
  kind: "boolean";
  label: string | null;
  nullable: boolean;
}
export interface ChoiceNode {
  help: string | null;
  kind: "choice";
  label: string | null;
  nullable: boolean;
  options: ChoiceOption[];
}
export interface ChoiceOption {
  label: string;
  value: Choice;
}
export interface SecretNode {
  help: string | null;
  kind: "secret";
  label: string | null;
  /**
   * Set by the plugin's own flow; nobody types it
   */
  managed: boolean;
  multiline: boolean;
  nullable: boolean;
}
export interface ObjectNode {
  fields: Slot[];
  help: string | null;
  kind: "object";
  label: string | null;
  nullable: boolean;
}
/**
 * A field of an object.
 */
export interface Slot {
  /**
   * None: no default
   */
  default: Default | null;
  group: SlotGroup | null;
  /**
   * The wire key: the field's alias
   */
  name: string;
  node: FormNode;
  /**
   * The first of the field's examples
   */
  placeholder: string | null;
  required: boolean;
}
/**
 * A slot's default, which may be null.
 */
export interface Default {
  value: JsonValue;
}
export interface SlotGroup {
  collapsed: boolean;
  title: string;
}
export interface ListNode {
  help: string | null;
  item: FormNode;
  kind: "list";
  label: string | null;
  max_items: number | null;
  min_items: number | null;
  nullable: boolean;
  unique: boolean;
}
export interface TupleNode {
  help: string | null;
  items: FormNode[];
  kind: "tuple";
  label: string | null;
  nullable: boolean;
}
export interface MapNode {
  help: string | null;
  key: TextNode;
  kind: "map";
  label: string | null;
  nullable: boolean;
  value: FormNode;
}
export interface UnionNode {
  help: string | null;
  kind: "union";
  label: string | null;
  nullable: boolean;
  /**
   * The discriminator's key, if the union has one
   */
  tag: string | null;
  variants: UnionVariant[];
}
export interface UnionVariant {
  label: string;
  node: FormNode;
  /**
   * The tag's value; None in a union without a tag
   */
  tag: Choice | null;
}
export interface RefNode {
  help: string | null;
  kind: "ref";
  label: string | null;
  /**
   * The key of its node in the form's defs
   */
  name: string;
  nullable: boolean;
}
/**
 * Not shown; sent when its slot has a value (stored, or required).
 */
export interface ConstNode {
  help: string | null;
  kind: "const";
  label: string | null;
  nullable: boolean;
  value: JsonValue;
}
/**
 * The fallback: a JSON editor for this part, with its own JSON Schema.
 */
export interface JsonNode {
  help: string | null;
  kind: "json";
  label: string | null;
  nullable: boolean;
  reason: JsonReason;
  schema: {
    [k: string]: JsonValue | undefined;
  };
}
