// @shelter/sdk: what a plugin UI may import (architecture §8, docs/ui.md §7). The shell
// serves it as a shared module, versioned by major: a UI built for v3 imports /sdk/v3/.
export type * from "./wire.gen";
export {
  isLive,
  stateOf,
  useEntities,
  useEntity,
  useEvent,
  useOpenPage,
  usePageRoute,
  useRole,
  useTopic,
} from "./hooks";
export {
  hostState,
  OpenPageContext,
  PageRouteContext,
  provideHost,
  useHost,
  type CallOptions,
  type Entity,
  type EntityState,
  type HostState,
  type HostStore,
  type OpenPage,
  type PageRoute,
} from "./host";
export {
  call,
  operations,
  type Operation,
  type Operations,
} from "./operations";
export { useQuery } from "./query";
export { routeUrl } from "./routes";
export type {
  CardSize,
  CardSizes,
  Cells,
  EntityUi,
  IconType,
  PageUi,
  PluginUi,
} from "./plugin-ui";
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
  type Translate,
  type Vars,
} from "./i18n";
export { useNow } from "./time";
export { hexTone, kelvinTone, type Tone } from "./tone";
export {
  FormDialog,
  SchemaForm,
  useNestedScreen,
  type Stored,
  type Suggest,
} from "./forms";
export { stepLabel, type LabelledStep } from "./steps";
export { plainText } from "./ui/markdown";
export { Qr } from "./ui/Qr";
export { cn } from "./lib/utils";
export * from "./components";
