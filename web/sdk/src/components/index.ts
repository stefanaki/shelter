// The components plugin UIs get (docs/ui.md §6, §7). A plugin sets their props; it styles its
// own components, and the layout ones, with the shell's Tailwind classes (U5).
export {
  Alert,
  AlertTitle,
  AlertDescription,
} from "./ui/alert";
export {
  Avatar,
  AvatarImage,
  AvatarFallback,
} from "./ui/avatar";
export {
  Badge,
} from "./ui/badge";
export {
  Button,
} from "./ui/button";
export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "./ui/card";
export {
  Checkbox,
} from "./ui/checkbox";
export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
export {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "./ui/empty";
export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
} from "./ui/field";
export {
  Input,
} from "./ui/input";
export {
  Kbd,
} from "./ui/kbd";
export {
  Label,
} from "./ui/label";
export {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "./ui/popover";
export {
  Progress,
} from "./ui/progress";
export {
  RadioGroup,
  RadioGroupItem,
} from "./ui/radio-group";
export {
  ScrollArea,
  ScrollBar,
} from "./ui/scroll-area";
export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectLabel,
} from "./ui/select";
export {
  Separator,
} from "./ui/separator";
export {
  Skeleton,
} from "./ui/skeleton";
export {
  Spinner,
} from "./ui/spinner";
export {
  Switch,
} from "./ui/switch";
export {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableCaption,
} from "./ui/table";
export {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "./ui/tabs";
export {
  Textarea,
} from "./ui/textarea";
export {
  Toggle,
} from "./ui/toggle";
export {
  ToggleGroup,
  ToggleGroupItem,
} from "./ui/toggle-group";
export {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
  TooltipContent,
} from "./ui/tooltip";
export { IconButton, type IconButtonProps } from "./shelter/IconButton";

export { Breadcrumbs, type Crumb } from "./shelter/Breadcrumbs";
export { Choices, type ChoicesProps } from "./shelter/Choices";
export { ColourInput, type ColourInputProps } from "./shelter/ColourInput";
export { ColourSwatches, type ColourSwatchesProps } from "./shelter/ColourSwatches";
export { ConfirmDialog, type ConfirmDialogProps } from "./shelter/ConfirmDialog";
export { DataTable, type DataTableProps } from "./shelter/DataTable";
export { DPad, type DPadKey, type DPadProps } from "./shelter/DPad";
export { FOCUS_RING } from "./shelter/focus";
export { Icon, type IconSize, type IconTone } from "./shelter/Icon";
export { Grid, Inline, Stack, Text, type Align, type FlexProps, type Gap, type Justify, type StackProps, type TextRole } from "./shelter/layout";
export { List, ListRow, type ListRowProps } from "./shelter/List";
export { Markdown } from "./shelter/Markdown";
export { MediaArt, shapeOf, type ArtShape, type ArtSize, type MediaArtProps } from "./shelter/MediaArt";
export { MediaHero, type MediaHeroProps } from "./shelter/MediaHero";
export { MediaGrid, MediaRow, MediaTile, type MediaGridProps } from "./shelter/MediaTiles";
export { MediaSearch, HITS_AFTER_MS, HITS_FROM, RECENT_SEARCHES, type MediaSearchProps } from "./shelter/MediaSearch";
export { SearchHit, SearchHits } from "./shelter/SearchHit";
export { MediaDetailSkeleton, MediaHeroSkeleton, MediaRowSkeleton } from "./shelter/skeletons";
export type { Paging } from "./shelter/paging";
export {
  MediaToolbar,
  ToolbarSearchContext,
  type MediaToolbarProps,
  type ToolbarSearch,
  type ToolbarSection,
} from "./shelter/MediaToolbar";
export { MD_UP, useMediaQuery } from "./shelter/media-query";
export { Page, PageHeader, Section, type PageHeaderProps } from "./shelter/Page";
export { Photo } from "./shelter/Photo";
export { NowPlaying, type NowPlayingProps } from "./shelter/NowPlaying";
export { PlayerCard } from "./shelter/PlayerCard";
export { Spectrum, type SpectrumProps } from "./shelter/Spectrum";
export { PlayerControls, type PlayerControlsProps } from "./shelter/PlayerControls";
export { PlayerList, PlayerPicker, usePlayerPick, type PlayerPickerProps } from "./shelter/PlayerPicker";
export { RangeBars, type RangeRow } from "./shelter/RangeBars";
export { RangeSlider, type RangeSliderProps } from "./shelter/RangeSlider";
export { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "./shelter/repeat";
export { ResponsiveDialog, type DialogSize, type ResponsiveDialogProps } from "./shelter/ResponsiveDialog";
export { Rocker, type RockerKey, type RockerProps } from "./shelter/Rocker";
export { ScrollRegion } from "./shelter/ScrollRegion";
export { SearchField, type SearchFieldProps } from "./shelter/SearchField";
export { SeekBar } from "./shelter/SeekBar";
export { EmptyState, ErrorState, LoadingState } from "./shelter/states";
export { Stat, ValueRow, type StatProps } from "./shelter/values";
export { TimeSeriesChart, type TimeSeriesChartProps } from "./shelter/TimeSeriesChart";
export { TrackList, type TrackListProps } from "./shelter/TrackList";
export {
  IDLE as IDLE_PLAYBACK,
  StreamPlayer,
  type Playback,
  type PlaybackState,
  type StreamPlayerHandle,
  type StreamPlayerProps,
} from "./shelter/StreamPlayer";
export { STILL_EVERY_MS, VideoView, type VideoViewProps } from "./shelter/VideoView";
export { VolumeControl } from "./shelter/VolumeControl";
