// The components plugin UIs get (docs/ui.md §6, §7). A plugin sets their props; it styles its
// own components, and the layout ones, with the shell's Tailwind classes (U5). The shell also
// imports any of them by path (`@shelter/sdk/ui/*`, `@shelter/sdk/shelter/*`).
export { Badge } from "./ui/badge";
export { Button } from "./ui/button";
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
export {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
} from "./ui/field";
export { Input } from "./ui/input";
export { Label } from "./ui/label";
export { ScrollArea, ScrollBar } from "./ui/scroll-area";
export {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
export { Skeleton } from "./ui/skeleton";
export { Spinner } from "./ui/spinner";
export { Switch } from "./ui/switch";
export { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
export { Toggle } from "./ui/toggle";

export { type Crumb } from "./shelter/Breadcrumbs";
export { Choices } from "./shelter/Choices";
export { ColourInput } from "./shelter/ColourInput";
export { ColourSwatches } from "./shelter/ColourSwatches";
export { ConfirmDialog } from "./shelter/ConfirmDialog";
export { DataTable } from "./shelter/DataTable";
export { FOCUS_RING } from "./shelter/focus";
export { Icon, type IconTone } from "./shelter/Icon";
export { IconButton } from "./shelter/IconButton";
export { Grid, Inline, Stack, Text } from "./shelter/layout";
export { List, ListRow } from "./shelter/List";
export { Markdown } from "./shelter/Markdown";
export { MD_UP, useMediaQuery } from "./shelter/media-query";
export { Page, PageHeader, Section } from "./shelter/Page";
export { Photo } from "./shelter/Photo";
export { RangeBars } from "./shelter/RangeBars";
export { RangeSlider } from "./shelter/RangeSlider";
export { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "./shelter/repeat";
export { ResponsiveDialog } from "./shelter/ResponsiveDialog";
export { ScrollRegion } from "./shelter/ScrollRegion";
export { EmptyState, ErrorState, LoadingState } from "./shelter/states";
export { Stat } from "./shelter/values";
export { TimeSeriesChart } from "./shelter/TimeSeriesChart";
