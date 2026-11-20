// @shelter/sdk: everything a plugin UI may import (plugin-ui-plan decision 7, docs/ui.md §7).
//
// A plugin UI is one module whose default export is a `PluginUi`:
//
//     export default {
//       sizes: { "tapo.light": { min: [2, 2], default: [3, 2], max: [4, 4] } },
//       icon: () => Lightbulb,
//       card: ({ entity, size }) => <LightBody entity={entity} size={size} />,
//       detail: ({ entity }) => <LightControls entity={entity} />,
//     } satisfies PluginUi;
//
// Versioned by major: plugins built for v1 import it from /sdk/v1/.
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { EntityOut } from "./api.gen";
import type { Surface } from "./host";

export const SDK_MAJOR = 1;

/** Width and height in dashboard grid cells. */
export type Cells = readonly [w: number, h: number];

/** A card's sizes for one entity type. */
export interface CardSizes {
  min: Cells;
  default: Cells;
  max: Cells;
}

/** The size a card is drawn at, in cells. */
export interface CardSize {
  w: number;
  h: number;
}

/** What a plugin UI draws. A slot left out, or one that returns null, gets the shell's
 * fallback. The shell owns the card's frame: name, icon, status, expand (U6). */
export interface PluginUi {
  /** Per entity type; a type left out is not offered on the dashboard. */
  sizes?: Readonly<Record<string, CardSizes>>;
  /** The icon of an entity, for the card frame and the catalog. */
  icon?(entity: EntityOut): LucideIcon | null;
  /** A card's body at `size`. Taller content scrolls inside the frame's body (docs/ui.md §5). */
  card?(props: { entity: EntityOut; size: CardSize; surface: Surface }): ReactNode;
  /** The entity's full controls, in the shell's ResponsiveDialog. Its presence adds the
   * expand button. */
  detail?(props: { entity: EntityOut; surface: Surface }): ReactNode;
  /** One of the plugin's pages (Python `Page`), by id; `usePage` gives its `PageOut`. */
  page?(props: { page: string; surface: Surface }): ReactNode;
  /** The TV's idle screen, beside the clock, for an entity (e.g. the forecast). */
  idle?(props: { entity: EntityOut }): ReactNode;
}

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
  inputText,
  parseText,
  SchemaForm,
  schemaFields,
  settingsToSend,
  type FieldKind,
  type FieldSpec,
  type JsonSchema,
  type SchemaFormProps,
  type Values,
} from "./forms";
export {
  fieldText,
  parseField,
  setupChange,
  setupFields,
  type FieldKind as SetupFieldKind,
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
export { IdleArea, IdleSky, type Sky } from "./ui/idle";
export { parseMarkdown, plainText, type Block, type Inline } from "./ui/markdown";
export { PageTitle, Row } from "./ui/layout";
export { Panel } from "./ui/Panel";
export { Qr, qrPath } from "./ui/Qr";
export { MediaBrowser } from "./media/MediaBrowser";
export { MediaPlayerCard, NowPlayingControls } from "./media/NowPlaying";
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
export * from "./components";
export { FocusContext, setFocus } from "@noriginmedia/norigin-spatial-navigation";
