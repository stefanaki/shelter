// @shelter/sdk: everything a plugin UI may import (plugin-ui-plan decision 7).
//
// A plugin UI is one module whose default export draws a slot:
//
//     export default function TapoUi(props: UiProps) {
//       return props.slot === "card" ? <LightCard entity={props.entity} /> : null;
//     }
//
// Versioned by major: plugins built for v1 import it from /sdk/v1/.
import type { EntityOut } from "./api.gen";
import type { ReactNode } from "react";
import type { Surface } from "./host";

export const SDK_MAJOR = 1;

/** What the shell asks a plugin UI to draw:
 * - `card`: an entity's card, wherever it shows (home, a page, the assistant's replies).
 * - `page`: one of the plugin's pages (Python `Page`), by id; `usePage` gives its `PageOut`.
 * - `idle`: the TV's idle screen, beside the clock, for an entity (e.g. the forecast).
 *   Return null for entities you have nothing to show for. TV only.
 * Return null for a slot the plugin doesn't draw: the shell shows its fallback. */
export type UiProps = { surface: Surface } & (
  | { slot: "card"; entity: EntityOut }
  | { slot: "page"; page: string }
  | { slot: "idle"; entity: EntityOut }
);

/** A plugin UI module's default export. */
export type PluginUi = (props: UiProps) => ReactNode;

export type * from "./api.gen";
export { useBackHandler, handleBack } from "./back";
export {
  isLive,
  matches,
  stateOf,
  useAction,
  useBack,
  useClient,
  useDataSource,
  useEntities,
  useEntity,
  useNow,
  usePage,
  usePageRoute,
  useRole,
  useSurface,
  type EntityFilter,
} from "./hooks";
export {
  hostState,
  PageRouteContext,
  provideHost,
  SurfaceContext,
  useHost,
  type HostState,
  type HostStore,
  type Optimistic,
  type PageRoute,
  type Surface,
} from "./host";
export { ApiFailure, http } from "./http";
export {
  defineMessages,
  intlTag,
  isLocale,
  LOCALES,
  text,
  translator,
  useLocale,
  useText,
  type Locale,
  type Text,
  type Translate,
  type Vars,
} from "./i18n";
export {
  fieldText,
  parseField,
  setupChange,
  setupFields,
  type FieldKind,
  type SetupField,
} from "./setupForm";
export { type DataSource, type QueryData, type SourceState } from "./source";
export { stepLabel } from "./steps";
export { CardShell, FallbackCard, mainValue, type CardShellProps } from "./ui/CardShell";
export {
  Chips,
  cx,
  Pressable,
  REPEAT_DELAY_MS,
  REPEAT_EVERY_MS,
  reveal,
  Slider,
  Switch,
  type Choice,
} from "./ui/controls";
export { Icon, type IconName } from "./ui/icons";
export { IdleArea, IdleSky, type Sky } from "./ui/idle";
export { parseMarkdown, plainText, type Block, type Inline } from "./ui/markdown";
export { PageTitle, Row } from "./ui/layout";
export { Panel } from "./ui/Panel";
export { Qr, qrPath } from "./ui/Qr";
export { RichText } from "./ui/RichText";
export { MediaBrowser } from "./media/MediaBrowser";
export { MediaPlayerCard, NowPlayingBar } from "./media/NowPlaying";
export {
  snapshotUrl,
  useOnScreen,
  useStream,
  VideoView,
  type StreamMethod,
  type StreamState,
  type StreamStatus,
  type VideoViewProps,
} from "./media/VideoView";
export { streamUrl } from "./media/webrtc";
export { isInUse, outputsOf, usePlayerOutputs, whereItPlays } from "./media/audio";
export {
  clock,
  imageUrl,
  isActive,
  livePosition,
  playersFor,
  playerValue,
  progressOf,
} from "./media/media";
export { FocusContext, setFocus, useFocusable } from "@noriginmedia/norigin-spatial-navigation";
