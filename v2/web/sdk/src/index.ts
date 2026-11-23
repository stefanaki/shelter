// @shelter/sdk: everything a plugin UI may import (plugin-ui-plan decision 7, docs/ui.md §7).
//
// A plugin UI is one module whose default export is a `PluginUi`:
//
//     export default {
//       sizes: { "tapo.light": { min: [2, 2], default: [3, 2], max: [4, 4] } },
//       icon: () => Lightbulb,
//       tone: (entity) => lightTone(entity),
//       card: ({ entity, size }) => <LightBody entity={entity} size={size} />,
//       detail: ({ entity }) => <LightControls entity={entity} />,
//     } satisfies PluginUi;
//
// Versioned by major: plugins built for v2 import it from /sdk/v2/.
import type { Icon as IconType } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { EntityOut } from "./api.gen";
import type { DialogSize } from "./components/shelter/ResponsiveDialog";
import type { Tone } from "./tone";

export const SDK_MAJOR = 2;

/** An icon: a Phosphor component. A plugin imports the ones it draws from
 * `@phosphor-icons/react` and bundles them. */
export type { IconType };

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
  icon?(entity: EntityOut): IconType | null;
  /** What the entity is doing, as a colour and a level, for the card frame (docs/ui.md U19);
   * null when it does nothing to show. `hexTone`, `kelvinTone` and `playerTone` make one. */
  tone?(entity: EntityOut): Tone | null;
  /** A card's body at `size`. Taller content scrolls inside the frame's body (docs/ui.md §5). */
  card?(props: { entity: EntityOut; size: CardSize }): ReactNode;
  /** The entity's full controls, in the shell's ResponsiveDialog. Its presence adds the
   * expand button. */
  detail?(props: { entity: EntityOut }): ReactNode;
  /** The detail's size (ResponsiveDialog's `size`): `fixed` when its content loads or
   * changes while it shows, such as lists; `fit` by default. */
  detailSize?: DialogSize;
  /** One of the plugin's pages (Python `Page`), by id; `usePage` gives its `PageOut`. */
  page?(props: { page: string }): ReactNode;
}

export type * from "./api.gen";
export {
  isLive,
  matches,
  stateOf,
  useAction,
  useClient,
  useDataSource,
  useEntities,
  useEntity,
  useNow,
  useOpenPage,
  useOwnPlayer,
  usePage,
  usePageRoute,
  useRole,
  useTopic,
  type EntityFilter,
} from "./hooks";
export {
  hostState,
  OpenPageContext,
  PageRouteContext,
  provideHost,
  useHost,
  type HostState,
  type HostStore,
  type OpenPage,
  type Optimistic,
  type PageRoute,
} from "./host";
export { CallFailed } from "./errors";
export { ApiFailure, http } from "./http";
export {
  defineMessages,
  formatNumber,
  intlTag,
  isLocale,
  LOCALES,
  text,
  translator,
  useLocale,
  useText,
  type Locale,
  // Named apart from the Text component.
  type Text as HubText,
  type Translate,
  type Vars,
} from "./i18n";
export { FormDialog, SchemaForm, useNestedScreen, type FormDialogProps, type Loc, type SchemaFormProps, type Stored, type Suggest, type Values } from "./forms";
export { type DataSource, type QueryData, type SourceState } from "./source";
export { stepLabel } from "./steps";
export { hexTone, kelvinTone, playerTone, type Tone } from "./tone";
// Named apart from the Inline component.
export { parseMarkdown, plainText, type Block as MarkdownBlock, type Inline as MarkdownInline } from "./ui/markdown";
export { Qr } from "./ui/Qr";
export { LIST_CACHE_MS, LIST_CACHE_SIZE, ListCache, ListCacheContext, type CachedList } from "./media/cache";
export {
  useHubQuery,
  useMediaBrowse,
  useMediaDetail,
  useMediaHome,
  useMediaSearch,
  type BrowseOrder,
  type MediaList,
  type MediaQuery,
} from "./media/queries";
export {
  liveStream,
  snapshotUrl,
  useLive,
  useOnScreen,
  useStream,
  type StreamMethod,
  type StreamState,
  type StreamStatus,
} from "./media/stream";
export { HLS_MIME, setAudio, setSubtitle, type TrackedVideo } from "./media/file";
export { streamUrl } from "./media/webrtc";
export { isInUse, outputsOf, usePlayerOutputs, whereItPlays } from "./media/audio";
export {
  clock,
  imageUrl,
  isActive,
  livePosition,
  playersFor,
  playerValue,
  screensOf,
} from "./media/media";
export * from "./components";
export { cn } from "./lib/utils";
