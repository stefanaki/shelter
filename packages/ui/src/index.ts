// @shelter/sdk: what a plugin UI may import. The shell
// serves it as a shared module, versioned by major: a UI built for v3 imports /sdk/v3/.
export type * from "./wire.gen";
export {
  isLive,
  stateOf,
  useEntities,
  useEntity,
  useOpenPage,
  usePageRoute,
  useRole,
  useTopic,
} from "./hooks";
export {
  DetailRouteContext,
  hostState,
  OpenPageContext,
  PageRouteContext,
  provideHost,
  useHost,
  type CallOptions,
  type DetailPlace,
  type DetailRoute,
  type Entity,
  type EntityState,
  type HostState,
  type HostStore,
  type ItemPatch,
  type OpenPage,
  type Optimistic,
  type PageRoute,
} from "./host";
export {
  call,
  operations,
  type Operation,
  type Operations,
} from "./operations";
export { useQuery } from "./query";
export { sameValue } from "./sameValue";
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
  formatAge,
  formatAgo,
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
export {
  colourName,
  kelvinGradient,
  LIGHT_COLOURS,
  sameColour,
  type ColourName,
  type NamedColour,
} from "./colours";
export {
  hexTone,
  kelvinTone,
  powerTone,
  signalTone,
  type ColourTone,
  type Signal,
  type SignalTone,
  type Tone,
} from "./tone";
export {
  FormDialog,
  SchemaForm,
  useNestedScreen,
  type Stored,
  type Suggest,
} from "./forms";
export { fieldLabel, labelOf, type SchemaLabel } from "./labels";
export { stepLabel, type LabelledStep, type StepLabelOptions } from "./steps";
export { plainText } from "./ui/markdown";
export { Qr } from "./ui/Qr";
export { cn } from "./lib/utils";
export * from "./components";
