/* v1's generated hub types, frozen (shelter v1 at 4dc737e). For the parts of the shell that
 * the v2 hub does not offer yet: each slice that moves a part to v2 removes its types here.
 * Import them from "@shelter/sdk/v1". */

/**
 * `GET /api/data/{source_id}`: what a data source returned.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "DataOut".
 */
export type DataOut = SeriesData | TableData;
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentConversationDetailOut".
 */
export interface AgentConversationDetailOut {
  conversation: AgentConversationOut;
  runs: AgentRunOut[];
}
/**
 * A conversation as listed in Settings.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentConversationOut".
 */
export interface AgentConversationOut {
  client_id: string;
  client_name: string | null;
  created_at: number;
  id: string;
  last_at: number;
  runs: number;
  title: string;
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentRunOut".
 */
export interface AgentRunOut {
  client_id: string;
  duration: number;
  error: string;
  id: string;
  input_tokens: number;
  model: string;
  outcome: "ok" | "limit" | "cancelled" | "error";
  output_tokens: number;
  reply: string;
  request: string;
  role: "owner" | "guest";
  session: string;
  shown: AgentShownOut[];
  spoken: boolean;
  started_at: number;
  steps: AgentStepOut[];
}
/**
 * Entities the assistant put in its reply, drawn as their plugins' cards.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentShownOut".
 */
export interface AgentShownOut {
  entities: string[];
}
/**
 * One tool call of a run.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentStepOut".
 */
export interface AgentStepOut {
  action: string;
  args: {
    [k: string]: unknown | undefined;
  };
  call: string;
  duration: number;
  error: string | null;
  result: string | null;
  status: "running" | "ok" | "failed" | "denied";
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentFactOut".
 */
export interface AgentFactOut {
  created_at: number;
  id: number;
  text: string;
}
/**
 * Whether this client may use the assistant, and its conversation so far.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentInfoOut".
 */
export interface AgentInfoOut {
  available: boolean;
  model: string | null;
  reason: ("disabled" | "not_configured" | "guests") | null;
  runs: AgentRunOut[];
  session: string | null;
}
/**
 * A step of an assistant run this client started (see `AgentEvent`). A message that
 * couldn't start (busy, not available) gets one `done` with outcome `error`, an empty
 * `run` and the `request` id.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AgentMsg".
 */
export interface AgentMsg {
  action: string | null;
  args: {
    [k: string]: unknown | undefined;
  } | null;
  call: string | null;
  description: string | null;
  entities: string[] | null;
  error: string | null;
  event: "started" | "text" | "tool" | "confirm" | "show" | "done";
  input_tokens: number | null;
  outcome: ("ok" | "limit" | "cancelled" | "error") | null;
  output_tokens: number | null;
  reply: string | null;
  request: string | null;
  run: string;
  session: string | null;
  status: ("running" | "ok" | "failed" | "denied") | null;
  text: string | null;
  type: "agent";
}
/**
 * Speakers or a headset that a machine's sound can go to.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "AudioOutputValue".
 */
export interface AudioOutputValue {
  /**
   * The sound goes here now
   */
  active: boolean;
  /**
   * Reachable now: Bluetooth connected, or cable present
   */
  connected: boolean;
  /**
   * Which of the output's connections is in use, e.g. wired
   */
  connection?: string | null;
  muted?: boolean | null;
  volume?: number | null;
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "ScreenReport".
 */
export interface ScreenReport {
  audio_track?: string | null;
  duration?: number | null;
  error?: string | null;
  position?: number | null;
  state: "idle" | "buffering" | "playing" | "paused";
  subtitle?: string | null;
}
/**
 * One configured copy of a plugin (`tapo`, `tapo_office`).
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "ConnectionOut".
 */
export interface ConnectionOut {
  account: ("connected" | "disconnected") | null;
  editable: boolean;
  enabled: boolean;
  health: PluginHealthOut;
  id: string;
  name: string;
  plugin: string;
  secrets: string[];
  settings: {
    [k: string]: unknown | undefined;
  };
  status: "starting" | "running" | "error" | "stopped";
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "PluginHealthOut".
 */
export interface PluginHealthOut {
  message: string;
  status: "ok" | "degraded" | "error";
}
/**
 * Series sharing one time axis (unix seconds).
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "SeriesData".
 */
export interface SeriesData {
  kind: "series";
  series: Series[];
  times: number[];
  unit: string | null;
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "Series".
 */
export interface Series {
  name: string;
  values: (number | null)[];
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "TableData".
 */
export interface TableData {
  columns: TableColumn[];
  kind: "table";
  rows: {
    [k: string]: string | number | null | undefined;
  }[];
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "TableColumn".
 */
export interface TableColumn {
  align: "start" | "end";
  key: string;
  label:
    | string
    | {
        [k: string]: string | undefined;
      };
}
/**
 * Media settings a client needs. Only sources and players it may see are listed.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "MediaInfoOut".
 */
export interface MediaInfoOut {
  default_players: {
    [k: string]: string | undefined;
  };
}
/**
 * Something in a media source: playable (a movie, a track), browsable (a series, a
 * playlist), or both (an album).
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "MediaItem".
 */
export interface MediaItem {
  browsable?: boolean;
  /**
   * Seconds
   */
  duration?: number | null;
  /**
   * '<source entity id>:<native id>'; pass to media.play/browse
   */
  id: string;
  /**
   * Artwork ref for the image proxy
   */
  image?: string | null;
  kind:
    | "movie"
    | "series"
    | "season"
    | "episode"
    | "video"
    | "folder"
    | "collection"
    | "album"
    | "track"
    | "playlist"
    | "artist"
    | "podcast";
  playable?: boolean;
  played?: boolean;
  /**
   * Seconds to resume from, if started
   */
  resume?: number | null;
  /**
   * Source entity id
   */
  source: string;
  /**
   * Year, artist, 'S1 E3', …
   */
  subtitle?: string | null;
  title: string;
}
/**
 * One page of a browse or search result.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "MediaPage".
 */
export interface MediaPage {
  items: MediaItem[];
  /**
   * Cursor for the next page, if any
   */
  next?: string | null;
  /**
   * Item id browsed; None for the root
   */
  node?: string | null;
  source: string;
  title?: string | null;
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "MediaPlayerValue".
 */
export interface MediaPlayerValue {
  audio_track?: string | null;
  audio_tracks?: MediaTrack[];
  duration?: number | null;
  item?: MediaItem | null;
  muted?: boolean | null;
  position?: number | null;
  position_at?: number | null;
  /**
   * Source's playback session, opaque
   */
  session?: string | null;
  state: "off" | "idle" | "buffering" | "playing" | "paused";
  /**
   * Subtitle track shown; None for off
   */
  subtitle?: string | null;
  subtitles?: MediaTrack[];
  volume?: number | null;
}
/**
 * An audio or subtitle track of what's playing.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "MediaTrack".
 */
export interface MediaTrack {
  id: string;
  label: string;
  language?: string | null;
}
/**
 * A page in the app's navigation, drawn by its plugin's UI. `id` is
 * `<connection>.<local id>` (`ctx.id_of(local id)`).
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "Page".
 */
export interface Page {
  entities: string[];
  icon: string | null;
  id: string;
  roles: ("owner" | "guest")[];
  sources: string[];
  title:
    | string
    | {
        [k: string]: string | undefined;
      };
}
/**
 * An installed plugin: code that connections are made from.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "PluginOut".
 */
export interface PluginOut {
  connections: string[];
  id: string;
  name: string;
  oauth: boolean;
  secret_fields: string[];
  setup: {
    [k: string]: unknown | undefined;
  };
  version: string;
}
/**
 * A plugin's UI module: the shell imports `ui` and loads `css` with it.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "PluginUiOut".
 */
export interface PluginUiOut {
  css: string[];
  ui: string;
}
/**
 * Web Push: the hub's key to subscribe with, and this device's subscriptions.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "PushInfoOut".
 */
export interface PushInfoOut {
  public_key: string;
  subscribed: number;
}
/**
 * To a screen: do something with its video. Answer with `screen_done` and this id.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "ScreenCommandMsg".
 */
export interface ScreenCommandMsg {
  command: "play" | "pause" | "resume" | "stop" | "seek" | "volume" | "select_track";
  id: number;
  kind: ("audio" | "subtitle") | null;
  level: number | null;
  muted: boolean | null;
  position: number | null;
  stream: Stream | null;
  track: string | null;
  type: "screen_command";
}
/**
 * How a stream player plays an item. `kind` leaves room for WebRTC (screen casting).
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "Stream".
 */
export interface Stream {
  audio_track?: string | null;
  audio_tracks?: MediaTrack[];
  duration?: number | null;
  /**
   * What's playing, for display
   */
  item?: MediaItem | null;
  kind?: "url";
  mime?: string | null;
  /**
   * Source's playback session, opaque
   */
  session?: string | null;
  start?: number;
  subtitle?: string | null;
  subtitles?: SubtitleTrack[];
  /**
   * Encoded for this player: another audio track needs a reload
   */
  transcoded?: boolean;
  url: string;
}
/**
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "SubtitleTrack".
 */
export interface SubtitleTrack {
  id: string;
  label: string;
  language?: string | null;
  /**
   * External WebVTT; None if burned in
   */
  url?: string | null;
}
/**
 * Answer to `screen_hello`: the media player entity this client now is, or None if it
 * may not be a screen (it isn't at the address of a TV the hub controls). A client refused
 * while the TV's plugin was still starting gets a second answer once it runs.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "ScreenMsg".
 */
export interface ScreenMsg {
  player: string | null;
  type: "screen";
}
/**
 * A live picture (shelter/core/streams.py). Kept by the hub, never by the plugin.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "VideoValue".
 */
export interface VideoValue {
  /**
   * It has sound
   */
  audio?: boolean;
  /**
   * How it's encoded, e.g. h264
   */
  codec?: string | null;
  /**
   * Why it doesn't work, in plain words
   */
  error?: string | null;
  /**
   * Picture size, e.g. 1280x720
   */
  size?: string | null;
  /**
   * On: someone is watching
   */
  streaming?: boolean;
  /**
   * How many are watching
   */
  viewers?: number;
}
