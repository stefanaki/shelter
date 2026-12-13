// @shelter/media: the media interfaces' UI. The shell serves it beside
// @shelter/sdk; it registers the entries of `media.player` and `media.stream_source`, and
// holds the media parts plugin pages draw.
export type * from "./types.gen";
export { mediaUi, STREAM_SOURCE } from "./ui";
export {
  MediaClientContext,
  useMediaConnection,
  useOwnPlayer,
  type MediaClient,
} from "./client";
export { media } from "./operations";
export { imageUrl, liveUrl, useImageUrl, type LivePart } from "./routes";
export { outputTone, playerTone } from "./tone";
export { useMediaT } from "./messages";
export {
  LIST_CACHE_MS,
  LIST_CACHE_SIZE,
  ListCache,
  ListCacheContext,
  type CachedList,
} from "./cache";
export {
  useHubQuery,
  useMediaBrowse,
  useMediaDetail,
  useMediaHome,
  useMediaSearch,
  type BrowseOrder,
  type MediaList,
  type MediaQuery,
} from "./queries";
export {
  liveStream,
  snapshotUrl,
  useLive,
  useOnScreen,
  type PictureStatus,
  type PlayerStream,
  type StreamMethod,
  type StreamState,
  type StreamStatus,
} from "./stream";
export { HLS_MIME, setAudio, setSubtitle, type TrackedVideo } from "./file";
export { isInUse, outputsOf, usePlayerOutputs, whereItPlays } from "./audio";
export {
  clock,
  isActive,
  isPlayer,
  livePosition,
  PLAYER,
  playersFor,
  playerValue,
  screensOf,
} from "./media";

export { DPad, type DPadKey, type DPadProps } from "./components/DPad";
export {
  MediaArt,
  shapeOf,
  type ArtShape,
  type ArtSize,
  type MediaArtProps,
} from "./components/MediaArt";
export {
  MediaBackdrop,
  MediaHero,
  type MediaHeroProps,
} from "./components/MediaHero";
export { MediaPeople } from "./components/MediaPeople";
export {
  MediaGrid,
  MediaRow,
  MediaShelf,
  MediaTile,
  type MediaGridProps,
} from "./components/MediaTiles";
export {
  HITS_AFTER_MS,
  HITS_FROM,
  MediaSearch,
  RECENT_SEARCHES,
  type MediaSearchProps,
} from "./components/MediaSearch";
export { SearchHit, SearchHits } from "./components/SearchHit";
export {
  MediaDetailSkeleton,
  MediaHeroSkeleton,
  MediaRowSkeleton,
} from "./components/skeletons";
export type { Paging } from "./components/paging";
export {
  MediaToolbar,
  ToolbarSearchContext,
  type MediaToolbarProps,
  type ToolbarSearch,
  type ToolbarSection,
} from "./components/MediaToolbar";
export { NowPlaying, type NowPlayingProps } from "./components/NowPlaying";
export { PlayerCard } from "./components/PlayerCard";
export {
  PlayerControls,
  type PlayerControlsProps,
} from "./components/PlayerControls";
export {
  PlayerList,
  PlayerPicker,
  usePlayerPick,
  type PlayerPickerProps,
} from "./components/PlayerPicker";
export { Rocker, type RockerKey, type RockerProps } from "./components/Rocker";
export { SeekBar } from "./components/SeekBar";
export { Spectrum, type SpectrumProps } from "./components/Spectrum";
export {
  IDLE as IDLE_PLAYBACK,
  StreamPlayer,
  type Playback,
  type PlaybackState,
  type StreamPlayerHandle,
  type StreamPlayerProps,
} from "./components/StreamPlayer";
export { TrackList, type TrackListProps } from "./components/TrackList";
export {
  STILL_EVERY_MS,
  VideoView,
  type VideoViewProps,
} from "./components/VideoView";
export { VolumeControl } from "./components/VolumeControl";
