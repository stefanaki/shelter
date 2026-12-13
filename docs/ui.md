# Shelter — UI

UI contract for the web shell (`apps/web/`), `@shelter/sdk` (`packages/ui/`), and plugin UIs. Keep this document in sync with code changes.

## 1. Decisions

| # | Decision |
|---|---|
| U1 | **shadcn/ui is the design system.** Its token names, its components (on Radix) and its registry. A component comes from the registry before anyone writes one. |
| U2 | **One look, in the system's scheme.** shadcn tuned: a surface ramp, one "on" colour, tinted borders. Dark, and light where the system is light. No theme switch, setting, build flag or per-look branch. |
| U3 | **Tailwind CSS 4**, configured in CSS (§4). Tokens are whole colours in the registry's form; opacity modifiers mix them. |
| U4 | **Styling lives in the SDK, the shell and plugin UIs.** No CSS files apart from the theme (`packages/ui/src/theme.css`, custom properties only, with the light scheme's media query), the preset (`packages/ui/src/tailwind.css`), the Tailwind entry, the dashboard grid's sheet and `GraphView`'s (§4), the plugin and interface UIs' own sheets (`plugins/*/ui/src/`, `packages/<i>/ui/src/`, U5) and the TV app's own sheet (§8.4). No hex, px or arbitrary values (`[13px]`) outside registry components; the TV app's sheet is plain CSS for the TV alone, outside these rules. The SDK, the shell and plugin UIs set `style` only for values that come from data (a size, a position, an opacity, a colour), including custom properties that carry data for the theme to read (a card's `--tone`, U19). `apps/web/scripts/check-styling.ts` (in `make check`) refuses any other stylesheet in the repository, a declaration in the theme that is not a custom property, and in a plugin sheet a selector that does not start with its own class (`<plugin>-…` in a plain sheet), a hex or px value, or an at-rule but media, supports, container and keyframes. |
| U5 | **A plugin styles its own components with the shell's tokens.** A plugin UI composes SDK components and layout primitives through their props, and gives a one-off look of its own (a headline row) Tailwind classes on the theme's tokens, or a CSS file of its own (`*.module.css` for scoped classes). It never restyles an SDK component's insides. Each selector of a plugin sheet starts with a class of its own: a plain sheet is global and outside Tailwind's layers, so it beats every utility. A look several plugins share goes into the SDK. |
| U6 | **The shell owns the card frame.** Name, icon, status, the expand button and the edit handles are the shell's. A plugin draws the card's body and its detail view. |
| U7 | **Composable dashboard on pointer devices.** A grid of entity cards that a person places and resizes, one layout per breakpoint, stored in the device's `localStorage`. |
| U8 | **No TV surface; the TV is a screen.** The shell and plugin UIs serve phones and desktops: no remote, no spatial navigation, no Chromium 87 build. The TV runs its own app (`apps/tv/app/`), which plays what a phone sends it; the phone is its remote. It has no home, pages or plugin UIs, and shares nothing with `apps/web/` at run time (§8.4). |
| U9 | **Tile plus detail.** A card shows the main state and one primary action. Its full controls open in a detail view: a Drawer on a phone, a Dialog on wider screens. A plugin writes a `detail` only for what its largest card cannot hold, or to give its smaller cards the expand button; without one, the detail view draws that card. |
| U10 | **Phosphor is the only icon set.** `@phosphor-icons/react` in the shell, the SDK and plugins, at the `regular` weight. `fill` marks what is on: the active nav item (phone tabs, sidebar) and the player's round Play, and a glyph that shows a state while it is on (a sensor's detection, a sounding siren, a running fan, a climate at work, an open valve); a toned card frame's icon is `duotone`, so its tone reads at 1rem. A device's glyph, a status and a button's icon stay `regular`. No `IconContext`: a plugin's copy of the library would not see it. No hand-drawn SVG: the styling check refuses `<svg` in TSX and a `lucide-react` import. A picture drawn from data (the pairing QR code) is an `<img>` of SVG generated in a `.ts` module. The brand tile is the one drawn mark, an `<img>` of `apps/web/public/brand.svg` (§8.4), so it never doubles the Home item's `house`. |
| U11 | **Icon buttons carry a tooltip**, not a label. Text buttons are for the main action of a dialog or form. |
| U12 | **Forms are shadcn Form, react-hook-form and zod.** Zod schemas come from the hub's form spec (architecture §4.1): each node kind gives one. |
| U13 | **The chat uses AI Elements** (Vercel's shadcn registry), adapted to the `agent` channel. |
| U14 | **Charts are shadcn Chart** (Recharts). |
| U15 | **Geologica and JetBrains Mono**, self-hosted (Fontsource, variable). Both cover Greek, so one face sets a mixed Greek and Latin line, and Geologica has tabular figures for `tabular-nums`. `src/mobile/main.tsx` and the TV app's `main.tsx` import them. |
| U16 | **Media plugins get a page each** (Spotify, Jellyfin) for browse, search, detail, queue and devices. Their cards stay compact. |
| U18 | **Screenshot tests** with Playwright at phone and desktop sizes guard layout, spacing and scrollbars. The baselines are local to each checkout and are not committed. |
| U19 | **Entity tone.** A plugin gives an entity a tone, `PluginUi.tone(entity) → {rgb, level?} \| {signal, level?} \| null`: the colour of what it is doing (a light's colour, a player that plays, fainter while it is paused) and how strongly, 0–1; or a signal, `alarm` or `warning` (a leak, a tampered sensor), which the theme draws in its own `destructive` or `warning` token so that it reads on each scheme and never as something that is on. `hexTone`, `kelvinTone`, `powerTone` and `signalTone` make one. A tone tints only a card: the dashboard's and the same frame in a chat answer. The detail dialog, the mini player, search, pages, sheets and lists draw no tone, since they show an entity among other things, not as a tile whose colour says its state at a glance; a page's status colours (a link's quality, a status dot or badge) encode data and are not a tone. A tone is given only where a state maps plainly to a colour; off, idle or not known gives none (§8.2 lists the cards that tint). The card frame sets it as data (`data-tone`, empty for a colour and the signal's name for a signal; for a colour `--tone` and the tone as it reads at 3:1 on each scheme's card, `--tone-on-dark` and `--tone-on-light`; `--tone-level`) and draws its border in it; the theme decides the rest, through properties on `[data-tone]`, `[data-tone="alarm"]` and `[data-tone="warning"]` (§4). An offline entity has no tone. |
| U20 | **Primitives draw the contract; plugins draw their own concepts.** An SDK primitive draws what the media contract means for every source: art, titles, shelves, grids, tracks, players, places. A concept of one plugin (Jellyfin's watched marks, Spotify's saved state and its devices) is that plugin's component, which it puts into a primitive's slot (`MediaArt`'s `overlay`, `MediaHero`'s children). The SDK draws no plugin's concept, so no other plugin has to turn it off. |
| U25 | **Three page widths.** `Page width="prose"` (42rem: forms, editors), `"content"` (80rem: lists, tables, ops pages), `"full"` (media, dashboard, maps). Every page names its width. Media shelves bleed to the main column's edge with a fade. |
| U26 | **Cards fill their cells.** Each card declares its sizes and a default, and a card is its cell's height whatever it shows, so a card that turns on or off leaves no hole in the grid. A body taller than its card scrolls inside the frame, on a phone and a desktop alike: one rule for every card. Weather and now-playing are heroes (the forecast, or the artwork as background). |
| U29 | **Solid buttons are few.** A primary (solid) button is only for a dialog's or a page's main action; in a card, outline. |

## 4. Tokens

The theme, `packages/ui/src/theme.css` (`@shelter/sdk/theme.css`), sets the tokens. It sets
custom properties only: the dark set on `:root`, and the light set in
`@media (prefers-color-scheme: light)` on `:root`; a toned card's properties sit on
`[data-tone]` in each (U19). The light set names only tokens the dark set
has; the chart colours read on both and are not repeated. The preset imports the theme, and
the Tailwind entry sets `color-scheme: light dark`. Colour tokens are whole colours in the
registry's form (`--background: rgb(9 9 11)`); an opacity modifier mixes one with
`transparent`.

| Group | Variables |
|---|---|
| Surfaces | `background`, `foreground`, `card`, `card-foreground`, `popover`, `popover-foreground` |
| Roles | `primary`, `secondary`, `muted`, `accent`, `destructive` (each with `-foreground`) |
| Lines | `border`, `input`, `ring` |
| Charts | `chart-1` … `chart-5` |
| Sidebar | `sidebar`, `sidebar-foreground`, `sidebar-primary`, `sidebar-accent`, `sidebar-border`, `sidebar-ring` (with `-foreground` pairs) |
| Status | `success`, `warning`, `info` (with `-foreground`): added, for device state and health |
| State | `on` (with `on-foreground`), the colour of what is on; `on-untoned`, the scheme's `on` that a toned card does not set again (an activity in a card that signals an alarm); `offline`; `heat` and `cool`, a climate that heats or cools, apart from `warning` and `info` |
| Shape | `radius` (0.75rem); `rounded-sm/md/lg/xl` derive from it |
| Fonts | `font-sans`, `font-mono` (U15) |
| Tone | On `[data-tone]` (U19), from `tone` (`r g b`), `tone-on-dark`, `tone-on-light` and `tone-level` that the card frame sets: `tone-wash` (a whole background, a faint wash from the top, in the tone itself), and `tone-ink` and `on` set again to the tone as it reads on the scheme's card, so a toned card's border, icon, switch and slider take its colour and a pale or deep tone still reads. `on-foreground` turns black (dark) or white (light) to hold 3:1 on it. On `[data-tone="alarm"]` and `[data-tone="warning"]` the wash, `tone-ink`, `on` and `on-foreground` come from `destructive` and `warning` instead, after the light scheme's rules so they hold on both. A property that reads `--tone` is declared on the element that sets it, not on `:root` |
| Shadow | `shadow-popover`, and `shadow-lift` for a dragged card: borders, not shadows, so nothing else casts one |

- **Build.** The shell builds with Tailwind 4 through `@tailwindcss/vite` (U3), with no
  JavaScript config; its build makes the SDK's classes too. One entry,
  `apps/web/src/styles/app.css`, serves the shell: it imports Tailwind, then the preset.
  `apps/web/src/dashboard/grid.css` and the SDK's
  `packages/ui/src/components/shelter/graph.css` (for `GraphView`) are the sheets besides
  the theme, the preset and the entry: they restyle react-grid-layout's and React Flow's own
  class names and variables, which no Tailwind class reaches, and load after the library's
  sheet so that their rules win.
- `@shelter/sdk/tailwind.css` is the preset. Its `@theme inline` maps every colour to its
  token and **drops** Tailwind's colour palette, so `bg-red-500` does not exist. Spacing,
  type sizes and shadows are Tailwind's scales; the radii derive from `radius`; nothing else
  is added but the utilities below. It names the SDK's sources, so any build that imports
  it sees their classes, whatever its root.
- The entry also names the plugin UIs' and the shared modules' sources (`plugins/*/ui/src`,
  `packages/*/ui/src`, their tests left out), so a plugin's Tailwind classes are in
  the shell's one sheet, in Tailwind's order. A plugin's own copy of a utility would load
  after the shell's and beat its variants: a plugin's `.hidden` over the sidebar's
  `md:flex`.
- **Utilities.** A `dark:` class follows the system's scheme, Tailwind 4's default. The
  preset adds `grid-fill-<n>` (as many grid columns as fit, each at least `n` spacing
  units wide, that share the row's room: a media grid), `shadow-popover`, the tone's
  `bg-tone-wash`, `opacity-tone` (`--tone-level`)
  and the `tone` colour (`--tone-ink`: `text-tone`, `border-tone/30`), and the fonts from the
  font properties. Card is `bg-card` with a border and no shadow; the frame is
  `bg-background`, with the header, the sidebar, the tab bar and the phone's mini-player
  `bg-sidebar`; the header's mini-player pill is `bg-secondary` with an `input` border, to
  stand off the header; a checked Switch and a Slider's range are `bg-on`, with the Switch's
  thumb `on-foreground`; Popover, Dialog, AlertDialog and Sheet are `shadow-popover`; the
  dashboard's catalog is `bg-sidebar`. Buttons keep the pointer cursor, which Tailwind 4's
  preflight drops.
- **Type.** `font-sans` for text, `font-mono` for numbers that change in place (times,
  percentages, `tabular-nums`). Sizes: `text-xs` meta, `text-sm` body and controls,
  `text-base` card values, `text-lg`/`text-xl` titles, `text-3xl`+ only for a card's hero
  value.
- **Buttons (U29).** A Button is `default` (solid) only for a dialog's or a page's main
  action; in a card it is `outline`.
- **Spacing.** Page padding `p-4` (phone) and `p-6` (wider). Gaps between cards and sections
  `gap-4`; inside a card `gap-2`/`gap-3`; between a label and its control `gap-1.5`. Nothing
  else without a reason written in `docs/ui.md`.
- **Motion.** `tw-animate-css` for shadcn's enter and exit. `prefers-reduced-motion`
  turns them off.
- **Focus.** One ring for keyboard focus: `ring-2 ring-ring ring-offset-2
  ring-offset-background` (`FOCUS_RING`). A registry component's own halo
  (`ring-[3px]`) is `ring-ring` whole on light and at 50% on dark: at 50% on white it came to
  2:1, where a focus indicator needs 3:1 (WCAG 1.4.11).
- **Light scheme contrast.** Each light token is checked against the card (white), the page
  and an accent row: `on` (a deep amber, rgb(182 120 0)) at 3:1, and its dark thumb at 5:1;
  `input`, a control's edge and an unchecked switch's track, at 3:1, with a white thumb
  (`bg-card`, `shadow-sm`) at 3.5:1 on it; `offline` at 3:1 and lighter than
  `muted-foreground`; `warning` an orange (rgb(184 78 0)) at 4.5:1 for text, at least 15° of OKLCH hue from
  `destructive`'s red and 20° from `on`'s amber, and darker than `on`. Small words never take `on` (under 4.5:1): an
  activity's word is in the foreground and its glyph in amber. A chosen outline toggle is
  edged in the foreground (the accent fill alone is 1.1:1 beside the others). An overlay's
  scrim dims the page on both schemes (`bg-foreground/25` on light, `bg-background/80` on
  dark), so a sheet stands apart from it.

## 5. Layout rules

These stop the drift and the stray scrollbars.

- **One scroll region per view.** The main column scrolls; the shell frame, the sidebars and
  the tab bar do not. Lists that scroll on their own (a chat, a long table) use `ScrollArea`.
- **Nothing scrolls sideways** except an explicit horizontal shelf (`MediaShelf`: media
  rows, an item's people), which shows no scrollbar, so none covers its titles: a fine
  pointer pages it with its back and forward buttons, a finger swipes it, and an end with
  more past it fades out. Flex and grid children that hold
  text get `min-w-0`; long text truncates or wraps, never pushes.
- **A card fills its cell, and scrolls only inside its body.** A card is its cell's
  height whatever it shows, so a card turning on or off leaves no hole in the grid. Content
  taller than the cell scrolls vertically inside the card's body (the header stays), never
  sideways, on every pointer and width: a wheel over it, or a finger's swipe on a phone,
  scrolls the body until its end, then the page. A card the agent shows in an answer (§7.1
  of the architecture) is the same frame, capped at its default size's cells, so it follows
  the same rule. The body is a column at least the cell's height, so content can fill it
  (`VideoView`'s `fill`). The full controls still belong in the detail view.
- **Widths come from `Page` (U25).** Each view of the main column is a `Page` of one of
  three widths: `prose` (42rem: a form, an editor, a confirmation, a page that is not
  there), `content` (80rem: lists, tables, ops pages: Settings, Cluster, Zigbee's Devices,
  Pairing and Groups, Bluetooth, News, the Automations list) or `full` (the dashboard,
  media pages, the network map). It names its width; there is no default. A plugin page's
  view draws its own `Page`, so a list and its editor differ (an automation is `prose`).
  The chat and the system map are not pages: each fills the main column's height with its
  own layout. The chat's column keeps to the `prose` width (`PAGE_WIDTH.prose`); the
  system map takes the full column. Dialogs and Sheets use shadcn's sizes.
- **Heights.** The app frame is `h-dvh` with `overflow-hidden`, so it fills the visible area
  between a phone's browser toolbars. Not `h-screen`: on phones `100vh` is the height with
  the toolbars hidden. The page's viewport asks the browser to resize it for the on-screen
  keyboard (`interactive-widget=resizes-content`), so where the browser honours that, `dvh`
  ends above the keyboard.
- **Layers.** Only shadcn's portalled layers (Popover, Tooltip, Dialog, Sheet, Drawer,
  toasts) stack above content, and the media toolbar over its own page. No `z-index` in
  plugin code.
- **The media toolbar stays at the top** of the main column while its page scrolls
  (`MediaToolbar`, sticky, a layer over the page's positioned content such as artwork
  marks). It spans the main column, flush with its top: its background and border reach
  past the page's max width (`bleed-bar`). Its sections that do not fit
  fold into a menu, so the bar never scrolls sideways.

## 6. Components

Shared components live in `@shelter/sdk`, under `packages/ui/src/components/`. `ui/` holds
registry components as the shadcn CLI writes them (its `components.json` lives in
`packages/ui/`); `shelter/` holds compositions of them. Plugins get them through the SDK, so
there is one copy at runtime (the `/sdk/v3/` shims). The SDK's root module exports the
components that the shell or a plugin UI uses (architecture §8); the shell imports any of
them by path (`@shelter/sdk/ui/*`, `@shelter/sdk/shelter/*`). The media compositions in
the table (`MediaToolbar`, `MediaSearch`, `SearchHit`, `MediaArt`, `MediaRow`, `MediaGrid`,
`TrackList`, `MediaShelf`, `MediaHero`, `MediaBackdrop`, `MediaPeople`, `NowPlaying`, `PlayerControls`, `SeekBar`, `VolumeControl`,
`PlayerCard`, `Spectrum`, `PlayerPicker`, `StreamPlayer`, `VideoView`, the media skeletons,
`DPad` and `Rocker`) are in `@shelter/media` (architecture §8). It imports by path the SDK
parts that the root module does not export (`ui/command`, `ui/popover` with `PopoverAnchor`,
`ui/drawer`, `ui/toggle-group`, `useSdkT` from `@shelter/sdk/i18n`); the shell builds it, so there is still one copy of each.
The media parts read the device facts of architecture §6: a player's `features` (`seek`,
`skip`, `stop`, `streams`, `spectrum`), and its `volume` and `muted`, which are null without
them. They read two facts of this client from `MediaClientContext`, which the shell
provides: the running connection of the `media` plugin, whose routes serve artwork
(`image/<library>/<ref>`) and live pictures (`live/<source>/<way>`), and the player this
client is (`useOwnPlayer()`).
With no media connection, art draws its kind's icon and a picture stays blank.
`@shelter/media/testing` gives `MediaRoute` (`MemoryRoute` with a page's list cache) and
`mediaClient()`, a `render` wrapper with a media connection.

From the Tailwind 4 registry (`new-york-v4`): Alert, AlertDialog, Badge, Breadcrumb,
Button, Card, Chart, Checkbox, Collapsible, Command, Dialog, Drawer, DropdownMenu,
Empty, Field, Form, Input, InputGroup, Kbd, Label, Popover, Progress, RadioGroup, ScrollArea,
Select, Separator, Sheet, Sidebar, Skeleton, Slider, Sonner, Spinner, Switch, Table, Tabs,
Textarea, Toggle, ToggleGroup, Tooltip. They import Radix from `radix-ui` and draw charts
with Recharts 3.

Compositions in `shelter/`:

| Component | What it is |
|---|---|
| `Stack`, `Inline`, `Grid` | Layout for plugins: vertical, horizontal and grid arrangement with `gap`, `align` and `justify` props bound to the spacing scale (§4), `grow` to fill the parent and `wrap` (Inline); `Grid` takes 1–6 columns, and `narrow` columns below `md`. A form keeps to a readable width by its page's width (`Page width="prose"`), not by its own |
| `Text` | Text by role: `title`, `body`, `muted`, `meta`, `value`, `hero` (a card's hero value, §4), `mono`; `truncate`; `as` for the element (`p`, `span`, `h2`, `h3`, `div`) |
| `IconButton` | Button `size="icon"` with a Phosphor icon (`IconType`), a Tooltip and an `aria-label` (U11); `repeat` keeps clicking while held. The tooltip shows on hover and on the keyboard's focus, not on a focus that follows a click (a dialog that opens on its first button, or gives the focus back on close) |
| `Icon` | A Phosphor icon shown as content (a weather condition), at `sm` to `xl`; its tone is `default`, `muted` or a status (`info`, `warning`, `destructive`) |
| `Choices` | One of a few named choices (an effect, a connection), or with `multiple` any of them (an automation's days): ToggleGroup items that wrap; a choice's `name` is read out in place of a short label, and a `disabled` one shows but cannot be picked (a router that is away); `labelledBy` and `describedBy` tie the group to a visible label and help (a form field). However many there are (a light's twenty effects, a TV's apps), they are chips that wrap, every one in view and picked with one press, never a Select. Every fixed list of options in the SDK, the shell and the plugins is `Choices` at any count (a filter, a sort, an operator, a device's setting); a dropdown (a Select, or a searchable Combobox) is only for a long or open-ended list (devices, entities, actions, an entity's events and fields, the plugin to add, a form choice past 15 options). |
| `ResponsiveDialog` | Drawer below `md`, Dialog from `md`; one API. Either takes the keyboard's focus as it opens and holds it inside until it closes: the Dialog on its first control, the Drawer on the sheet itself, since a field would bring up a phone's keyboard (vaul leaves the focus behind the sheet, where Tab walked the hidden page). The title and the `footer` stay in place; the body scrolls between them, in a `ScrollRegion` on the Dialog. The Dialog keeps 2rem from the screen's edges. `size`: `fit` (the default) takes the content's height; `fixed` keeps one size whatever it holds (46rem by 42rem on the Dialog, 80% of the screen's height on the Drawer), for content that loads or changes while it shows. `initialFocus` names what takes the focus on open, which may be a link: Radix passes links over. When `scrollKey` changes, the body scrolls back to its top (a sheet that steps to another item). `back` (a callback) goes back one step inside the content (a form's nested screen): a back button before the title, which takes the focus when `scrollKey` changes (before the content's effects, so a step's content may place the focus and the scroll itself: a `Place`, a `DetailLink` come back to), and Escape goes back instead of closing, also while a tooltip in the dialog shows. `backWaits` (a reason, while a call on its way holds the step) keeps Back in place but `aria-disabled`, so it keeps a focus it has, describes it with the reason, and Escape does nothing. `useDialogEscape(onEscape)` gives Escape to the content while `onEscape` is not null (a field edited in place cancels the edit), before `back` and closing; the last to take it gets it |
| `FormDialog` | The `ResponsiveDialog` around a `SchemaForm`, `size="fixed"`: the form gives it each screen's title and way back and puts Save and Cancel in its footer (§8.5). `useNestedScreen()` tells the caller's own inputs beside the form that a nested screen shows |
| `ScrollRegion` | A vertical `ScrollArea` that keeps its width: a thin scrollbar on hover, not the browser's. A card's body, the main column, the catalog and a dialog's body scroll in one |
| `DetailLink`, `Place` | A detail's way to another entity's detail at a place in it (§7): a button that opens it, and shows nothing while the entity is not one this client sees; come back, it takes the focus again. A `Place` is the element there (a field, or a group of fields named by its label): when the detail opens `at` it, once (mounted again, as a section folds and unfolds, it leaves the focus alone), it scrolls to the top of the view (at once where motion is reduced), takes the focus, and lights up in `accent` with a `ring` for 2 s (the light goes out early when the place unmounts or is no longer the one opened). It sets its child's ref, class and `tabIndex`; the light is a ring offset by 0.5rem, so nothing moves |
| `ConfirmDialog` | AlertDialog for operations with `confirm` (architecture §4.3): it calls `target`'s `op` with `args` as confirmed through the package's `operations` (`operations<Ops>()`, §7), which types `op`, `args` and the result `onDone` gets as its `call` does, shows its `optimistic` patch at once (rolled back if the call fails), and stays open with a spinner on its button until the call settles (Escape too: it does not close a dialog whose call is on its way); its `children` sit between the question and the buttons, for choices the call takes (a removal's options). A call that runs long (a restart) takes `onCall` in place of the spinner and `onDone`: the dialog closes once the person agrees and hands the call over as `quiet`, and the caller shows its progress and how it ended |
| `Page`, `PageHeader`, `Section` | The page container at its `width` (`prose`, `content`, `full`, §5; `data-page-width`) with the page's padding, its title row (title, actions) and titled sections. The shell's header holds the view's one `h1`, so a `PageHeader`'s title is an `h2`, and a `Section` heads a level under where it is (`HeadingLevel`): `h2` in a page, `h3` under a `PageHeader` or a dialog's title, one more inside another section. A sub-view's `PageHeader` takes `crumbs` (its `Breadcrumbs`, above the title) and `back` (the fallback path of a Back `IconButton` before the title, through `PageRoute.back`) |
| `Breadcrumbs` | The places on the way to a sub-view (`{label, path}`), as links through `PageRoute.href`; the last is the current place. With more than three, the middle ones fold into a menu behind an ellipsis |
| `MediaToolbar` | A media page's bar (§5): its `sections` (`{id, label, path}`) on the left as links, the `current` one underlined (`aria-current`); `search` (the field) and `end` (the player picker) on the right. Sections that do not fit go into a menu, which names the current one when it is there. Below `md` the search is an `IconButton` that opens the field across the bar, with a button and Esc to close it, giving the focus back to the button; the field reads `ToolbarSearchContext` (`compact`, `close`). `/` goes to the search from anywhere but another field |
| `MediaSearch`, `SearchHit`, `SearchHits` | The toolbar's search field, on the registry's Command and Popover: a search icon, the text, a clear button and a search button. Typed text of two characters or more, 250 ms after the last key, shows the plugin's `hits` component for it in a popover, with "See all results"; focused and empty, it shows the last 8 searches on this page and device (`localStorage`, read and written in `try`, so a refused storage keeps them for the visit), each with a remove button. No row is chosen until the arrow keys choose one, so Enter sends the text (`onSubmit`); on a chosen row it opens it. `SearchHit` is one row: small art (`MediaArt` `xs`), title, subtitle and kind; `SearchHits` draws a list's first items as hits, skeleton rows while it loads and a line when it found nothing |
| `List`, `ListRow` | Rows in a bordered list (connections, scenes, steps): a title (cut to one line, or `wrap`), muted lines, actions on the right, a link (`href`) or a button with a chevron (`onOpen`, described by `describedBy`), and anything below |
| `Stat` | A labelled value: bare in a card's body (no label: the frame names it), or with `card` one tile of a page's headline numbers, the one tile look of every page (Cluster's, Zigbee's): an optional glyph (`icon`) and the label, the value in tabular sans numerals with its unit, a hint. `tone` (`info`, `success`, `warning`, `destructive`) colours the value and the glyph, for a count of what is wrong; `onPress` makes the tile a toggle (`pressed`) that filters what is below it |
| `Hint` | Its children in a focusable trigger whose tooltip says `text`: on hover, the keyboard's focus, a click and a tap; a value shown as a mark whose figure is in words (Zigbee's link bars, "76 of 255, fair") |
| `RangeSlider`, `ColourSwatches` | Slider bounded by the `Range` in the entity's state field `range`, or from 0 to 100 (a percent) when it names none or the state has none, narrowed by `min` and `max`; its `fill` is the theme's `on`, or `heat` or `cool` for a setpoint, or `idle` (grey) for what is off, a light's brightness while it is off or a speaker not in use, since amber means on (U29), named in `data-fill`; `track` draws the track in colours of what it sets in place of a fill (a white's warm to cool, `kelvinGradient(min, max)`). Swatches, a radio group with one Tab stop whose arrow keys move the choice (Radix's), each named (`colourName`: "Blue", not its hex; two of one name are numbered, "Red 1" and "Red 2", by `colour.nth`): a light's colours (`LIGHT_COLOURS`, hues a bulb renders well, softer than a screen's primaries), or those of its state field `list` (V5); one near the shown colour is chosen (`sameColour`: a bulb reports back a colour near the one it was sent); `custom` adds a swatch that opens the system's colour picker for any colour and shows it while no swatch is it (D5). The swatches are one Tab stop whose arrows pick as they move, as a radio group's do: each swatch on the way is a call (a bulb's colour steps through them). |
| `RangeBars` | Rows of low-to-high ranges on one scale (a forecast's days), each with an optional glyph named by its `iconLabel` (the day's weather in words), so a screen reader hears it |
| `DPad`, `Rocker` | A remote's round direction pad with OK, and its vertical up/down rocker (§11) |
| `MediaArt`, `MediaShelf`, `MediaRow`, `MediaGrid`, `TrackList` | Artwork through the image route, at a fixed width by size (`xs` for a search hit) or its cell's (`fill`), at the shape's `aspect-ratio` (poster 2:3, square, wide 16:9), with an `overlay` drawn in a layer the size of the artwork, over it, for the plugin's own marks (U20); a titled row that scrolls sideways (§5) with "See all" (`onMore`), and with a fine pointer, while it holds more than it shows, back and forward `IconButton`s that scroll it by its width and turn off at its ends, its ends fading while there is more past them, and with `bleed` reaching the main column's edges past the page's padding (U25: a media page's shelves; a card's and a dialog's keep inside), and with `label`, for a shelf whose children take no focus, a named region the keyboard reaches and scrolls; a shelf of tiles in one (`MediaRow`); a CSS grid of as many columns as fit at the tile's width (`grid-fill-<n>`), each art filling its cell, so a row has no ragged end (both take `overlay(item)` for each tile); a track table (number, title, length, the page's row actions) whose titles play and which marks the track playing. A tile's title takes two lines, so the films of a series differ, and its subtitle one; with `onPlay`, a playable item's tile has a round Play `IconButton` over its art's corner that shows on hover and focus, and not for a coarse pointer, which opens the tile instead. `MediaGrid` and `TrackList` page a list (`Paging`: `more`, `loading`, `total`): the next page loads as the list's end comes within one screen of the view (`IntersectionObserver` on the nearest scroll region), and a page that failed waits for Retry (the list's `more` is null until then), "Load more" stays under it for the keyboard and the TV, skeletons fill the grid's last row and one more (three rows while it is empty; rows of a track table), and a count reads "120 of 1,432", or "120" with no total, when `total` is given. A tile reports its item; the page decides what opening it does |
| `MediaHero`, `MediaBackdrop`, `MediaPeople` | One item's wide artwork across the page (4:3 on a phone, 16:9, 21:9 from `md` and at most 30rem tall), kept from its top, where a backdrop's faces sit, faded into the page under its text: its title (`h2`), its subtitle, its `children` (U20: the plugin's marks) and its `actions` (the page's Resume or Play, and More info), a home's first Continue watching item; an item detail's head over the item's wide art, which reaches the main column's edges and fades into the page at its top, its foot and, from `md`, its start (the head alone when the item has no wide art); an item's people as a shelf of faces (`MediaShelf`, named by its title so the keyboard reaches it), each a round picture through the image route, else a glyph, with the name and the role under it |
| `NowPlaying`, `PlayerControls`, `SeekBar`, `VolumeControl` | Player pieces from a `media.player` entity, each showing only what its state allows (`features`, `volume`, `muted`): the full view (§10.2) with the plugin's own part (its queue) as children; the transport, with stop, shuffle and repeat unless `compact`; the position, a slider when the player can seek, else a progress bar; the level with mute |
| `PlayerCard` | A `media.player`'s card body by size (§10.3) |
| `Spectrum` | Live bars from a plugin topic's frames (`{bands: [0–255, …]}`, low to high, through `useTopic`), drawn on a canvas in the `on` colour (a toned card's tone, read again whenever it starts drawing after a still spell), eased between frames, with peaks that fall slowly; it stops drawing once still, and draws again at a new size. A narrow one gives neighbouring bands one bar, at their loudest; `fill` takes the height its parent leaves; `paused` watches nothing and leaves the bars at rest in their place (a row at rest before any frame) |
| `PlayerPicker`, `PlayerList` | Choose a player among `players`: with `usePlayerPick(library)`, the players that can play the library's items (its own connection's, and any with `features.streams` when the library's `features.streams`), this client's own player first as "This device" (`useOwnPlayer()`), the first chosen until the person picks another; or any list. The picker is a button that names the chosen player and its state ("Living room · playing"; the state from `md`); it opens a Popover (a Drawer below `md`) of `PlayerList`: each player with its state and what plays, the chosen one checked, and `rowAction(player)`, the plugin's slot for an action on one row ("Play here"). The player's "Play on…" (§8.6) holds a `PlayerList` |
| `StreamPlayer` | Plays any `PlayerStream` into one `<video>`: a library's file (`FileStream`, its URLs the media connection's `stream/` routes), natively or through `hls.js` for an HLS transcode where the browser has no HLS (loaded only then), with its subtitles as `<track>`s; or a stream source's live picture (`liveStream(entity)`), by WebRTC, then MSE, then MJPEG, only while `active`. One `Playback` out (state, position, duration, error, the live method, and `blocked` when the browser waits for a tap) and one handle (`video`, play, pause, seek, retry), whichever engine plays |
| `DataTable`, `TimeSeriesChart` | A query's `TableData` and `SeriesData` (`useQuery`'s state) in a titled Card (its title a heading a level under where it sits, as a `Section`'s), with its loading, failed and empty states; a result of another kind, or one that is not data, is a failure, said in words ("It got data it can't show") while what came goes to the console once. The table scrolls inside its own area, at most `max-h-96` tall; long text wraps, other cells keep to one line. `DataHead` is a column's heading in the one look of every table (this one, Zigbee's devices, `TrackList`): `text-xs`, `muted-foreground`, sentence case, `align="end"` for numbers (`center` where a markdown table asks for it); with `onSort` a button that sorts by the column, `sort` giving `aria-sort` and its caret. The chart draws lines or stacked areas in the five chart tokens (so a query returns at most five named series), the series named `other` (the summed rest) as "Other" in the person's language and in `muted-foreground`, with a legend of each series' latest value; its tooltip is a popover's layer (`bg-popover`, `shadow-popover`) |
| `VideoView` | A `media.stream_source` entity's picture where it sits, drawn by `StreamPlayer`: live while on screen, muted, with its LIVE badge and a failure note with "Try again"; while it starts, a snapshot under "Starting…" (a poster frame), and after 15 s without a picture (`START_TIMEOUT_MS`) the failure note, so an MJPEG picture that never sends a frame does not say "Starting…" forever; `still` shows a snapshot renewed every 30 s while on screen instead. It only shows: a click plays the source on this device's player (`media.player.play` with the source's id), whose full-screen view (§8.6) has the sound, full screen and "Play on…"; with no player of its own it is no button. `fill` takes the parent's height (a card's body) and letterboxes the picture; otherwise the frame has the picture's shape, at most 75vh tall |
| `Photo` | A picture at its parent's width (a photo taken from a camera) |
| `Markdown` | The SDK's markdown parser drawn with tokens (chat, plugin text); a table's headings are `DataHead`s, aligned as the table says |
| `GraphView`, `GraphPanel` | A graph of nodes and links in lanes (React Flow, laid out by dagre, `layoutGraph`), left to right or top to bottom, that pans and zooms, with zoom in, zoom out and fit `IconButton`s at its bottom left. Each node has its size (`width`, `height`), by which the layout places it, and a `label` for a screen reader; `view(node, {selected, active})` draws its body. A node carries its size, its measure and its handles, so React Flow never hides it to measure it again: a node handed anew stays drawn (the system map's e2e failed now and then while React Flow measured each node in the page). A link runs from the source's side to the target's and makes a lane, so its target sits in a lane after its source's; a `loose` one runs straight between the nodes' middles and places nothing (two routers that hear each other); each takes a status `tone`, a `weight` and `dashed`. A node is a focusable group: a click, Enter or Space opens it (`onNodeClick`); hovered or focused it is `active`, its links stand out and the rest fade, and from `md` `info(node)` shows at the top right (a phone has no hover, and the panel would cover its view). The view fits the graph whenever nodes come or go, until the person pans or zooms it; Fit fits it again. From `md` the fit leaves a narrow margin (4%) and goes up to 125%, so a small graph fills its view; React Flow's attribution does not show. A phone shows a part at a size it can read: the middle, or with `phoneFit="start"` the first node near the edge its lanes leave from (the left, or the top top to bottom), with the lanes after it filling the view. A node's `radius` (`lg`, `xl`, `full`; `lg` by default, as `radiusOf(node)` gives it) shapes its focus ring, and its body takes the same corners from `GRAPH_RADIUS`. `GraphPanel` puts the caller's own panel over it (the system map's facts) |
| `EmptyState`, `ErrorState`, `LoadingState` | Empty, Alert and Skeleton presets for slots and queries |
| `MediaRowSkeleton`, `MediaHeroSkeleton`, `MediaDetailSkeleton` | A media page's places while they load, in place of `LoadingState`, at the size of what comes: a shelf, a hero, an item's detail (art beside lines). A grid and a track list draw their own while `loading` |

Rules:

- A registry component is added with the shadcn CLI, then edited only for the icon set, a
  name or a value screen readers miss (Slider names its thumb, Progress passes its value),
  the one focus ring, the theme's tokens and utilities (§4: no palette, no card shadow, an
  undimmed destructive, `on`, `shadow-popover`), light's contrast (§4: the focus halo, the
  switch's thumb, a chosen toggle, the scrim) or the system's scheme (Sonner without
  `next-themes`). Each edit has a one-line comment saying why.
- Imports need no comment. The SDK has no `@/` alias, so the CLI runs in a scratch project
  with this `components.json` and its output is copied in: imports become relative, `cn`
  comes from `lib/utils` in place of the `cn` package, and Phosphor icons replace lucide's.
- A composition or the shell styles a registry component through `className` only: it never
  edits the component for its own layout. `Stack`, `Inline`, `Grid` and `Text` take
  `className` too, merged last (`cn`, which the SDK exports), so a plugin's class wins over
  theirs. On any other SDK component a plugin's `className` only places and sizes it (width,
  margin, flex), never its colour, type or padding.

## 7. Plugin UIs

A plugin UI's default export is an object of type `PluginUi` (architecture §8): an entry per
entity type, and the plugin's pages. The shell reads `sizes` and which slots exist (a
`detail` means an expand button) without drawing anything. Every plugin UI is in this
repository and is rebuilt with the SDK, so there is no compatibility path. The shared modules
are React, `@shelter/sdk` and `@shelter/media`: the shell builds them, puts them on
`window.__shelter`, and serves a shim of each under `/sdk/v3/`, which a built UI imports in
their place. The SDK major versions them; the hub refuses a UI built for another major.

```tsx
export default {
  entities: {
    "tapo.light": {
      // Its cards' sizes in grid cells; leave them out to keep the type off the dashboard.
      sizes: { min: [2, 2], default: [3, 2], max: [4, 4] },
      icon: (entity) => LightbulbIcon,       // Phosphor component for the frame and the catalog
      tone: (entity) => lightTone(entity),   // optional: what it is doing, as a colour or a signal (U19)
      fill: true,                            // optional: the body fills its space, with no height of its own (a camera)
      card: ({ entity, size }) => …,         // the body only (U6); size is {w, h} in cells
      detail: ({ entity, close, at }) => …,  // optional: full controls in the ResponsiveDialog; close() closes it; at: its Place opened at
      detailSize: "fixed",                   // optional: the detail's `size`; `fit` by default
    },
  },
  pages: [{ id: "library", view: ({ connection }) => <Page width="full">…</Page> }],
} satisfies PluginUi;
```

- `satisfies` types the object; there is no runtime helper.
- **Per type.** The shell draws an entity with the entry of its first type (most specific
  first) that a loaded UI registers, so a plugin that implements an interface gets the
  interface's card when it registers none of its own. It looks through the interfaces' UIs
  first (`@shelter/media`'s `mediaUi`, built into the shell and always ready), then the UI
  of every plugin in view, which it loads, in the hub's order of their connections; while a
  UI that could register a type first is still loading, the slot draws nothing.
- `pluginUi(root, {pages})` is the plugin's whole Vite config: shared modules from the
  shell, the manifest, the plugin's sheet. It builds for the browsers Vite targets by
  default. The manifest lists the plugin's pages with their `id`, `title` (a string, or one
  per locale), `icon` (a Phosphor name in kebab-case) and `guests`; the hub passes them to
  clients in the connection's `ui`. `PluginUi.pages` gives each page's view by the same id.
  A page shows once for each connection of its plugin that runs, and its view gets that
  connection's id. The shell routes it as `<connection>.<page>`; when more than one
  connection shows it, its title names the connection ("Library: Den"). A guest sees only
  the pages marked `guests`.
- **A page draws its `Page`.** The shell draws a page's view as it is, in the main column;
  the view wraps what it shows in `Page` at its width (§5, U25), so each place in it may
  take its own (the Automations list `content`, an automation `prose`). While its module
  loads the page shows nothing; a page that fails shows the shell's line in a `prose` page.
- **Dev server.** `npm run -w apps/web dev` imports each plugin's `ui/src/index.tsx` from source,
  found by its folder (`plugins/<plugin id>/ui`), so editing it hot-reloads.
- The shell calls each slot as a function. A slot left out, or one that returns null, gets
  the shell's placeholder: a plain message, "{name}: no view". The detail tries `detail`,
  then `card` at the type's `max` size, then the placeholder. A card with no `detail` has
  no expand button. While the module loads, a slot draws nothing.
- `size` lets a card show more as it grows. The card picks what to show from `w` and `h`;
  what is taller than its cell scrolls inside the body (§5).
- **The host.** The SDK reaches the shell's store through one module-level slot,
  `provideHost(store)`: the shell fills it once at start, before any plugin UI loads, and
  `@shelter/sdk/testing`'s `fakeHost` fills it in a test. It is the SDK's one allowed
  singleton (CLAUDE.md keeps module-level state to constants): `call`, `operations()` and
  `hostState()` run outside React (a handler, a promise's callback), where no context
  reaches. `useHost(selector)` reads the store in a component and `hostState()` outside
  one.
- **Testing.** `@shelter/sdk/testing` holds what a test needs and a plugin UI does not:
  `fakeHost`, `entity`, `fakeScreen`, `MemoryRoute`, `Card` and `Detail`, and the SDK's
  internals a test measures against, kept out of the root module: `layoutGraph` (where
  `GraphView` places each node) and `REPEAT_DELAY_MS`/`REPEAT_EVERY_MS` (when a held
  `IconButton` with `repeat` starts and repeats).
- **Entities and calls.** `useEntity`, `useEntities` (by type, a type below it counting, by
  connection, by a predicate, which must be a stable function, or by a list of ids, in its
  order, leaving out those this client does not see; a change to another entity draws
  nothing again) and `stateOf` read what the hub sent; `isLive(entity)` says its state is the plugin's own, not one restored after
  a restart. `operations<Ops>()` gives `call` and
  `useQuery` typed by the package's generated operations map (`types.gen.ts`, written by
  `make typegen`): an operation id with its arguments and its result, so a wrong argument is
  a type error. `call(target, op, args, {optimistic, confirmed, quiet})` shows a failure to
  the person and rejects; with `quiet` it only rejects, for a caller that shows the failure
  in place with its reason (an install code the hub refused); `optimistic` is a patch of the
  entity's state value (`patch`), a patch of one item of a list in it (`item: {key, index, patch}`: a device's `config[3]`
  gets a new `value`, and the other items keep theirs), or a rename's new `name`. Each
  call's change shows at once, on its own: it is rolled back alone if its call fails, and
  goes once the call succeeded and the hub sent a state that ends it, or 3 s after the
  answer when none comes. Any state ends a patch of the value; an item's patch ends once its
  item has the patched keys (`stateEnds`), as other items of the list report on their own;
  the entity listed with its new name ends a rename. An item is found by its place, so a
  list it patches keeps its order. `withOptimistic(value, change)` is a value as a change
  has it; `sameValue(a, b)` compares two JSON values, objects whatever their keys' order.
  `@shelter/sdk/overlays` holds these rules once, `withOptimistic` and `stateEnds` among
  them, outside the root `@shelter/sdk`: the shell's store and `@shelter/sdk/testing`'s
  `fakeHost` both keep their changes through it, so the two cannot drift. A plugin passes
  its change to `call` and needs none of it. `fakeHost`'s `setValue` is the hub's state,
  and it has no clock, so an answered change whose state never comes stays.
  `useQuery(target, op, args, {refresh})` calls while the page is visible, again every `refresh` seconds (at least 5)
  when given, keeps its last data when a call fails, asks again when the hub comes back
  after a failure, and makes no call while `target` is unset. It never gives another
  query's data, not even for the render before a new target's or args' call: that state is
  loading. Its `reload()` asks again (a Retry), keeping the data until the answer. `ConfirmDialog` (§6) takes the map's `operations` and calls through it, typed the
  same way. The untyped `call` is for an
  operation id known only at run time (a setup action, an automation's step). A map's
  `useQuery` is a member (`tapo.useQuery(…)`), not a name of its own, so the rules of hooks
  hold for it by convention only: call it at the top of a component, never in a condition.
- **Labels.** `fieldLabel(schema, path)`
  gives the field at a dotted `path` (a list's items by index: `days.0.high`) of a JSON
  Schema (an event's, an operation's arguments) as a person reads it: `label`, its own
  `title`, else its key as a label (a title Pydantic generated from the key, "Rain Prob",
  counts as none), `trail` (the labels on the way to it), `unit` (`x-shelter-unit`) and
  `description`; it follows `$ref`s, lists and unions, and never names a field by its
  model's title. `labelOf(key)` is a key in sentence case with acronyms in capitals
  (`ca_cert` gives "CA cert"), as the hub's form labels are.
- **Language.** A plugin's strings are `defineMessages({en, el})`, which gives its `useT()`:
  the type checker asks for every key in both locales, and `{name}` placeholders are filled
  from the `vars` it is given (`Translate`, `Vars`). `translator(catalogs, locale)` is the
  same lookup outside React; `useLocale()` gives the person's locale, one of `LOCALES`
  (`isLocale` checks a value), and `intlTag(locale)` its BCP 47 tag for `Intl` and speech
  ("el-GR"). `text(value, locale)` reads the hub's `LocalText` (a string, or one per
  locale), falling back to English. `formatNumber(value, locale, unit)` gives fewer
  decimals as a number grows (two below 1, one below 10, none from 10), "—" for none, and
  the unit after a space. `plainText(markdown)` is markdown's text alone (a notification),
  and `Qr` draws a code as an `<img>` of SVG (U10).
- **Screen and role.** `useMediaQuery(query)` follows a media query (`MD_UP`, the width
  from `md`, the one the SDK and the shell switch at), and `useRole()` the person's role
  (owner or guest), null before the shell knows it.
- **Times.** `useNow(everyMs)` gives the time, renewed on each boundary of `everyMs`, so
  a "5 minutes ago" moves on; `formatAgo(seconds, locale)` says how long ago an epoch time
  was ("just now", "5 minutes ago", "yesterday"), and `formatAge(seconds, locale)` the
  same short, for a table's cell or a tile's hint ("now", "5 min", "3 h", "2 d"; "τώρα",
  "5 λεπ.", "3 ώρ.", "2 ημ."). Neither ever says a time is ahead: a device's clock that runs
  fast reads "just now" (or "now"), never "in 33 days".
- **Routes.** `routeUrl(connection, path, params)` is the URL of a connection's route
  (`/c/<connection>/<path>`), each segment encoded.
- **Styling (U5).** A plugin UI arranges SDK components with `Stack`, `Inline` and `Grid`
  and sets their props (`variant`, `size`, `gap`, `align`). Its own elements take Tailwind
  classes on the theme's tokens (`bg-muted`, `text-muted-foreground`, `line-clamp-2`), and
  it may import CSS files of its own from `src/` (`*.module.css` for scoped classes). Its
  classes are built into the shell's sheet (§4), so `pluginUi()` runs no Tailwind. Its own
  CSS files become its sheet, which the manifest lists and the loader adds; a plugin with no
  CSS files has none. A plugin sheet selects its own classes only (a module class, or in a
  plain sheet a class and keyframes named `<plugin>-…`), uses the theme's custom properties
  (`var(--muted)`) and rem, and holds no Tailwind at-rules (`@apply`, `@import
  "tailwindcss"`): its build runs no Tailwind. A rule of its own beats a Tailwind class on
  the same element, whatever the `cn` order.
- **Growing the SDK.** A look that only one plugin needs stays in that plugin. When several
  plugins need it, or it is a control a person learns once (a slider, a player's transport),
  the slice adds a component or a prop to the SDK, with its own test, and the plugins use
  it.
- **Icons.** A plugin imports `@phosphor-icons/react` and bundles the icons it uses; their type,
  `IconType`, comes from the SDK. Phosphor is not a shared module.
- **Tone (U19).** `tone(entity)` gives `{rgb: [r, g, b], level?: 0–1}`, `{signal: "alarm" |
  "warning", level?: 0–1}` or null; only the card frame reads it. The SDK makes one with
  `hexTone(hex, level?)`, `kelvinTone(kelvin, level?)` (a white light's colour from its
  temperature), `powerTone(watts?)` (a switched outlet that is on: the dark scheme's `on`
  amber, at 0.3 drawing nothing up to full at 2 kW on a log scale, full when its draw is not
  known) and `signalTone(signal, level?)` (the theme's `destructive` or `warning`);
  `@shelter/media` adds `playerTone(entity)` (one fixed violet while a player plays or loads,
  at level 0.4 while it is paused, so pausing keeps the card's colour; else null) and
  `outputTone(entity)` (an audio output the sound goes to: that violet, full while a player
  sends it sound, 0.4 while it is only chosen; a connected Bluetooth output that is not
  chosen, a faint Bluetooth blue). The cards that tint, and why:

  | Card | When | Colour |
  |---|---|---|
  | Tapo and Zigbee light, Zigbee group of lights | on | its colour or white, at its brightness |
  | Tapo plug, Zigbee switch and group of switches | on | `powerTone`, by its power when metered |
  | Tapo plug | overloaded | `warning` |
  | Media player, Spotify, the screen | playing or loading; paused | `playerTone`; fainter while paused |
  | PipeWire output | the sound goes there; a Bluetooth one connected | `outputTone` |
  | LG TV | on | a screen's cold blue, 0.6 |
  | Webcam | an error (it cannot send its picture) | `warning` |
  | News group | has items this device has not shown or read | the `info` blue, 0.35 |
  | Weather | its current condition is known | the sky's colour for it |
  | Zigbee sensor | an alarm (leak, smoke); a warning (tamper) | `alarm`; `warning` at 0.6 |
  | Zigbee lock | a door forced open; jammed or a door in error | `alarm`; `warning` at 0.6 |
  | Zigbee siren | sounding | `alarm` |
  | Zigbee climate | heating; cooling | the theme's `heat`; `cool` |
  | Zigbee valve | its supply is dry | `warning` at 0.6 |
  | Cluster alerts | a critical alert fires; only warnings | `alarm`; `warning` |

  A live camera is not toned: its own card watches it, so it streams whenever the card
  shows. No tone, as any would be arbitrary or say nothing a glance needs: a cluster's numbers
  (`k8s.sensor`, no threshold), a cover, a fan, a remote, a Zigbee device, a library
  (Spotify's, Jellyfin's), an automation, a note and the agent. A news group's tone reads
  this device's record as the card draws, so it goes when the card next draws after the
  group is read.
- **Live streams.** `useTopic(channel, topic, onMessage)` gets the messages of a topic on a
  connection's channel (architecture §4.5) while both are set and the component is mounted.
  Frames come often: a component keeps them in a ref and draws outside React (`Spectrum`).
- **Opening a page from a card.** `useOpenPage()(page, path)` opens one of the plugin's
  pages, by its id, for the card's connection, at a place in it (a `usePageRoute` path), and
  closes the detail it was called from, through the hash route.
- **Opening a detail at a place.** `<DetailLink entity at>` in a detail opens another
  entity's detail over it, at its `Place` named `at` (a lock's note opens its device's
  form at `pin_code`). The detail gets `at` (null for its top) and gives it to the place's
  `Place` as `active`. The shell shows the new detail in the same dialog with a back
  button; Back and Escape go back to the one before, whose `DetailLink` takes the focus
  again. `DetailRouteContext` carries `open`, `returnedFrom` and `arrive` from the shell
  (`arrive()` is true once for each detail opened at a place, so a `Place` shows itself once);
  `@shelter/sdk/testing`'s `Detail` takes `at` and shows the detail a `DetailLink` opens in
  its place (its wrapper's `data-detail` names it, as `<entity>@<at>`); a new `id` or `at`
  opens that detail afresh. Its `isPlace(element)` says whether an element is a `Place`, and
  `isVisuallyHidden(element)` whether it is left to a screen reader (`sr-only`). Its
  `fakeScreen(matches)` answers `window.matchMedia`'s queries (a width, reduced motion, the
  scheme) until `vi.restoreAllMocks()`; `change` turns the screen and tells the
  listeners, and `listeners` counts them.
- **Places in a page.** `usePageRoute()` gives the page's `path`, `href(path)` for links,
  `navigate(path)` to a new place, `replace(path)` for another view of the same place (a
  sort, a filter, a tab) in place of the history entry, so Back does not step through each
  one, and `back(fallback)`: back through history while the
  entry before is the same page (also after a reload), else to `fallback`, the place's
  parent, in place of the entry, so a link from outside still has a way back. A page has one
  way back; it keeps no trail of its own. `@shelter/sdk/testing`'s `MemoryRoute` gives a
  test the same route in memory; `@shelter/media/testing`'s `MediaRoute` adds the page's
  list cache.

## 8. The shell

### 8.1 Frame and navigation

```
desktop / tablet (md and up)                 phone
┌──────┬──────────────────────────┬──────┐   ┌──────────────────┐
│ rail │ title  (mini-player) act.│      │   │ header           │
│      ├──────────────────────────┤ cat- │   ├──────────────────┤
│ Home │                          │ alog │   │                  │
│ Chat │      main (scrolls)      │(edit │   │  main (scrolls)  │
│ pages│                          │ mode)│   │                  │
│ ⚙    │                          │      │   ├──────────────────┤
│      │                          │      │   │ mini-player      │
└──────┴──────────────────────────┴──────┘   │ ⌂   💬   ☰   ⚙    │
                                             └──────────────────┘
```

- **Desktop and tablet:** shadcn Sidebar on the left, `collapsible="icon"`: an icon rail with
  tooltips, expandable to labels. It lists Home, Chat (owner, while an agent connection
  runs), each page the client sees (with its `icon`), and Settings (owner, with the
  pending-pairing count as a Badge).
- **Phone:** a bottom tab bar: Home, Chat (as on the rail), Pages (opens a Sheet listing the
  pages), Settings (owner).
- A page's `icon` is a Phosphor icon name in kebab-case (`flow-arrow`). The shell draws it
  through a map in `apps/web/src/host/PageIcon.tsx` of the names the plugins use, so it bundles
  only those; an unknown name draws `SquaresFour`.
- **Header:** the view's title and its actions as `IconButton`s (the dashboard's edit
  button, a page's own actions). The header is the view's only title; views draw none of
  their own. A plugin page's sub-view (one automation of the Automations page) is the
  exception: the header names the page, and a `PageHeader` names the item it shows, with
  a way back to the page. A hash no route matches shows a not-found state with a link home.
- **System bars.** The status bar takes the header's colour: the build writes the dark
  `sidebar` token as `theme-color`, and `apps/web/src/core/themeColor.ts` keeps the tag on the
  live token as the system's scheme changes. Chrome on Android paints an installed app's
  navigation bar and splash from the manifest, fixed at install; the page cannot reach
  them. They are dark (`sidebar` and `background`) in both schemes. Chrome does not draw an
  installed app edge to edge, and ignores a `theme-color` tag's `media` and the manifest's
  `user_preferences.color_scheme_dark` (Chrome 157, Android 15).
- **Installable app.** `apps/web/scripts/pwa.ts` builds the web app manifest (standalone, the
  theme's `sidebar` and `background` colours, the brand icons with a maskable one) and the
  service worker `sw.js` from `apps/web/src/sw.js`. The worker keeps the build's assets and the
  phone's page in a cache named by the build, loads the page from the network first and
  falls back to the kept one, and never touches `/api` or a connection's routes (`/c/`). It
  also shows push notifications.
  The shell registers it on a secure origin.
- **Mini-player:** shown while a media connection runs and any player the client sees is
  playing or paused: art, title, where it plays, play/pause, and a switcher when several
  play. Hidden in the chat. On the phone it is a line above the tab bar that opens that
  player's detail. From `md` it is a pill in the middle of the header; the two sides of the
  header grow alike, so it stays centred while the actions fit. The pill opens the same
  detail body (`EntityDetail`, whose `close` closes the popover) in a Popover under it,
  capped to the space below, which scrolls.
- **Command palette:** ⌘K (Ctrl K), or the header's search button: an icon on the phone,
  a search field look with the shortcut from `md`. shadcn Command over pages, entities
  (opens the detail, with the icon of the entry that draws it) and
  "Ask…" (starts a chat; for an owner while an agent connection runs). Guests get pages
  and the entities they see. On the phone it is `h-dvh` tall, so the on-screen
  keyboard does not cover the results where the browser resizes the page for it (§5); from
  `md` it is a dialog held near the top.
- **Toasts:** Sonner, for operation results and errors, pairing requests (owner) and push
  messages in the foreground. The connection banner stays a fixed line under the header.
- **History marks.** The shell marks each history entry in `history.state` with the plugin
  page it shows, how many entries of that page come right before it, and a key
  (`apps/web/src/core/history.ts`). A new entry takes its depth from the one the shell was on; a
  reload keeps the marks. `PageRoute.back` reads them (§7).
- **Scroll restore.** The shell keeps the main column's scroll position per history entry
  as the person scrolls, and puts it back once the view has drawn tall enough for it, for
  every view. A new entry starts at the top; a replaced one (`PageRoute.replace`) keeps
  its position. The person scrolling first, or 3 s, ends the wait.
- **List cache.** The shell gives each page a `ListCache` (`ListCacheContext`): the loaded
  pages of each `media.library.browse` and `media.library.search` list, with their total and cursor, so a
  list the person comes back to shows at once at the length it had, with no call. It keeps
  the last 20 lists used, each for 5 minutes after it was loaded; a list's `reload` drops
  it.

### 8.2 The dashboard (pointer devices)

- **Grid.** `react-grid-layout`, responsive by the main column's width: `lg` ≥ 1200px, 12
  columns; `md` ≥ 768px, 8 columns; `sm` below, 4 columns. Rows are 5rem; the margin is
  the `gap-4` length. Cards snap to cells and resize between their type's `min` and `max`.
- **Items** are entity cards, keyed by entity id. An entity whose entry gives no size is
  not offered. An entity whose types no loaded UI registers is offered at the
  placeholder's sizes (§8.3).
- **Edit mode.** The header's pencil button enters it. Cards show a ring, a grab cursor, a
  resize corner and a remove `IconButton` (no grip icon); their bodies go inert, and the
  empty cells show behind them. With a mouse or pen the whole card drags; with a finger only its header, so
  the page still scrolls. The dashed placeholder shows where a card lands. The right
  sidebar opens as the catalog. A reset button puts back the first-run layout of the
  breakpoint, with Undo in a toast. On a focused card an arrow key moves it one cell and
  Shift with an arrow key resizes it. Done, or leaving Home, ends it. Outside edit mode
  nothing moves, so touch scrolling and taps are safe.
- **Catalog.** A sidebar (a Sheet on the phone) listing every entity the client sees that
  has a size, grouped by plugin under the name of its first connection, with a search
  field. Placed entities are marked. Entities that appeared since the person last looked
  are marked new.
  An item is dragged onto the grid with `@dnd-kit/core` (pointer events; an overlay follows
  the pointer, and the cards make room for a placeholder as for a move) or added with its
  button at the first free spot. On touch and from the keyboard, the button is the way in.
- **First run.** With no stored layout, every entity with a size is placed at its default
  size, plugin by plugin in the hub's order, and all are marked known.
- **New entities** after that go to the catalog only, marked new. The layout changes only
  when the person adds them.
- **Missing entities** (connection removed, or no longer visible) are not drawn. Their place
  is kept, so they come back with their connection. In edit mode they show as placeholders
  the person can remove.
- **Breakpoints.** Each has its own layout. A breakpoint with no layout yet starts from the
  next wider one: cards in reading order, widths clamped to its columns, stacked.
- **Storage.** `localStorage["shelter.dashboard"]`:
  `{version: 1, layouts: {lg, md, sm: [{entity, x, y, w, h}]}, known: [entity ids]}`.
  A zod schema reads it; a value that does not parse or has another version is replaced by
  the first-run layout. Writes happen when edit mode ends. Owners and guests have their own,
  since a device is one client with one role.

### 8.3 Cards

- **Frame (shell).** shadcn Card: header with the entry's `icon`, the entity name and a
  status dot when it is not running (`warning` degraded, `offline` offline); the expand
  `IconButton` when the entry has a `detail`. Offline entities dim the body and disable its
  controls. A card keeps its entity's last state through a `sync` or `connection` message
  until the entity's next `state`, so it does not blink.
- **Tone (U19).** When the entry's `tone` gives a value and the entity is not offline, the
  frame sets `data-tone` (empty for a colour, `alarm` or `warning` for a signal) and
  `--tone-level` through `style`, and for a colour `--tone`, `--tone-on-dark` and
  `--tone-on-light` too; it draws its border in the tone at 30% (`border-tone/30`), the header icon
  at Phosphor's `duotone` weight in `text-tone`, and one `aria-hidden` wash layer
  (`bg-tone-wash opacity-tone`) between the card's surface and its content. The theme does
  the rest (§4). Nothing else in the shell reads a tone: a detail, the mini player, search
  and pages draw none.
- **Body (plugin).** The main state and one primary action at the smallest size: a light's
  switch, a player's play/pause, a scene's run, an automation's on/off switch (with when it
  runs; owners only). Larger sizes add controls.
- **Detail.** `ResponsiveDialog` titled with the entity's name, drawing the entry's `detail`
  slot, or its `card` at `max` size when it has none (§7). Its size is the entry's
  `detailSize`: `fixed` for a detail whose lists load or change (Spotify's shelves and
  queue, a news group), `fit` for controls. It opens once the UI that draws it is in, so it
  takes its size once. Swipe-down on the phone closes it. A detail opened from another
  (`DetailLink`, §7) shows in the same dialog, at its own size, with a back button; Back
  and Escape step back to the one before, and closing closes them all.
- **Placeholder.** An entity whose types no loaded UI registers, or a slot that draws
  nothing, gets the shell's placeholder (§7). The shell does not guess at an entity's
  controls.

### 8.4 The TV

- **The app.** `apps/tv/app/` is the TV's own npm workspace: React, its own Vite config for
  `chrome87` with the ES2021 check on the build, and one small stylesheet with the shell's
  dark tokens. No shadcn, Tailwind, norigin or `@shelter/sdk`; of `@shelter/media` it takes
  only the generated screen messages, type-only (`@shelter/media/types`). The hub serves its
  build at `/tv/`, the page the launcher opens. It holds the hub socket with the `ping`
  channel, pairing, the media connection's `media.screen` channel client, the player, the
  idle screen, the reload on a new build (only while nothing plays) and the screensaver
  block. It is the screen of the first media connection that runs, which `sync` and
  `connection` name. `make tv` builds it, not the shell, and packages the webOS launcher;
  `make tv-install` puts it on the TV.
- **Pairing.** Until an owner approves it: the code and its QR code, and "Get a new code"
  when the request is denied or expires.
- **Idle screen.** While nothing plays: the clock and the date in the hub's locale, dimmed
  at night. A key shows "Use the Shelter app on your phone" for a few seconds.
- **Player.** Full screen, with a controls bar: the title, the progress and the keys. The
  remote acts only on the player: OK pauses and resumes, left and right seek 10 s, Back
  stops. Back never closes the app. Audio and subtitles are chosen on the phone. A camera
  (`media.player.play` of a stream source, sent as a `LiveStream`) plays through the media
  connection's `live/<source>/mse` route (the body's chunks into a `SourceBuffer` of its
  `content-type`), marked live, with no progress; left and right do nothing, and paused, its
  request is aborted until it resumes at the live edge. A refusal fails the play with the
  hub's reason; a body that breaks off gives none, so the play fails with the stream
  source's `error` from its state, which it waits a second for. Paused for
  a minute, the idle screen covers the picture and names what is paused, so a still frame
  does not burn in; the next key uncovers the picture and does nothing else.
- **Brand.** The mark, Eaves, is two roofs over a lit point in the dark scheme's `on`
  amber, light on a dark rounded tile in both schemes: amber does not hold contrast on a
  light tile. `apps/web/public/brand.svg` draws it; the sidebar's brand tile shows that file.
  The launcher's `icon.png` (80px) and `largeIcon.png` (130px) are rendered from it at
  package time (`@resvg/resvg-js`), and so are the shell's favicon and PWA icons; the
  maskable icon squares the tile's corners, and the mark stays inside its safe zone.

### 8.5 Settings and forms

- Settings is a page with Tabs: Connections, Devices (paired clients), Pairing, Agent
  (memory facts, conversations), Language. The Agent tab shows from slice 23d, push on this
  device under Devices from slice 21.
- A connection's row, its settings' title and its removal are named by the hub's name for
  it (architecture §5.1): the one its owner gave it, else its plugin's name and the rest of
  its id ("TP-Link Tapo · Desk" for `tapo_desk`). The forms to add one and to change its
  settings have a "Connection name" field above the plugin's form, its default as the
  placeholder (`defaultName`, worded as the hub does); a changed name is sent with
  `connections.rename` before the settings, and an emptied one names it after its plugin
  again.
- A connection's row lists its setup actions (architecture §4.7) as buttons under its
  name, each labelled by the operation's description, while the connection runs. The shell
  calls one on its connection with no arguments; an `OpenUrl` result opens in the same tab,
  any other result gives a "Done" notice, and a failure a toast. The hub's own
  operations go to their namespace as target (`connections`, `clients`, `pairing`).
- `SchemaForm({form, stored, secretsSet, onSubmit, …})` (`packages/ui/src/forms/`) draws a
  `FormSpec`. Its registry has one module per node kind, a mapped type over `kind`: a kind
  without a module does not compile. A module is a draft, a zod schema from the draft to JSON,
  and a widget. Text is an input of its format's type (a URL, a date, a time), or a textarea
  that grows for multiline text and monospace code; the browser checks its lengths, pattern and
  format. Text with `suggest` keeps its input and gains a Suggestions button at its end, which
  opens a list (Popover and Command) that asks `SchemaForm`'s `suggest` each time it opens, with
  the field's loc (a map's row by its key; a union's variant adds nothing) and the values the
  form holds so far (a slot that fails its checks is left out); an answer to an earlier
  opening is dropped. A spinner shows meanwhile, and "No
  suggestions" for none or a failed call. The list takes the keys; a picked option's value goes
  into the input, and free text stays. Without `suggest` the field is a plain input. A number
  has its unit inside the input and its range under it. A boolean is a switch at the right of
  its row; `bool | None` is Default, None, On or Off (Default alone when null is the default;
  None alone without a default). A choice is wrapping chips (`Choices`) up to 15 options, never
  a Select, and a searchable Combobox above, where chips would fill the screen, with None for a nullable one unless null is its default; it
  sends the option's value with its type. A list of text or numbers is a chips input (Enter, a
  comma or leaving the input adds one); a list of choices is a checkbox group, or a multi-select
  Combobox above 15 options; the browser checks each item, the number of items and, for a set,
  that they differ. A list of anything else (models, nullable items, lists) is a row per item.
  An item drawn as one field (a plain value, a list, JSON), or a small model (two plain fields
  or fewer, not nullable), is a row of inputs with a remove button: a small model's fields sit
  side by side from `md` and stack on a phone, with a rule between items; Add below them adds a
  row and focuses it. Removing the last row of inputs gives the focus to the row before it, or
  to Add. A larger model is a row of a `List`: its title (its first required text field, else
  "Item 3"), a summary line (its next one or two plain values, or None), its own error and the
  count of those inside, and a chevron that opens its screen; the `List`'s last row, Add, adds
  one and opens its screen. An item stored in a shape its model cannot hold has no screen: its
  row says so and offers Remove, and the list's JSON edits it. Add and Duplicate are disabled at
  the list's most items. A const is not shown. A model of plain values is drawn in place, its
  fields under a legend; a model with lists or models in it is a `List` row (its name, its first
  two plain values, its error count and a chevron) that opens its screen. A ref is the model it
  names, one screen per level; a level with nothing stored is drafted when its screen opens.
  A map is a list of rows, each a small model of a Key and a Value, drawn as a list's items
  are; a larger value makes each row open its screen, titled by its key. A key given twice is
  refused; an empty key is a key, unless the key's own rules refuse it. A tuple is its items' inputs, side by side from `md` and stacked on a phone, each
  named by its label or its place ("Item 1"). A union of plain values (text, numbers, choices,
  consts) is one input, with a text member's suggestions, whose text each member tries in
  declared order; a stored value that its text does not give back ("80" for `int | str`) opens
  as JSON. Any other union is wrapping
  chips of its variants, however many, under its legend, then the picked variant in place:
  a model's help and fields, or a field. Each variant keeps its draft while another is picked.
  A stored value picks its variant by its tag. Without a tag, an object picks the model that
  has its required keys, whose consts match it and that lacks the fewest of its keys, the first
  declared on a tie; an object that no model fits opens as JSON, and any other value takes the
  first variant that is not a model and holds it. A tagged variant is sent with its tag. A
  model with a union that is not one input in it opens its screen.
- Screens: a form sits in a `FormDialog`, a `ResponsiveDialog` of `size="fixed"` that stays
  mounted while its form is swapped (a step's operation). A nested model opens as the next
  screen in it: the dialog's title becomes the model's name, with a back button; the body starts
  at the top and the back button takes the focus; Save and Cancel stay in the footer, and Save
  saves the whole form. Back, or Escape, goes back one screen, keeps the draft and gives the row
  the focus; Escape on the first screen closes the dialog. A list item's screen is titled by its
  title field as it is typed, and starts with its place ("Outputs: 2 of 3"), its actions and
  its own error. Its actions, buttons in view as every field's are, move it up or down (its screen stays, and so does the focus), duplicates
  it (the copy's screen opens), removes it (back to the list, which takes the focus), and sets a
  nullable item to None and back. The caller's inputs outside the form (a step's action) hide
  while a nested screen shows. Outside a `FormDialog` the form draws its back button, title and
  buttons itself.
- A compound field (a model, a list, a map, a tuple, a union) has its actions as small
  filled buttons beside its label, never behind a "…" menu (a group named "Actions for
  {name}"; one not for now is disabled, not hidden): "Edit as JSON" and back to the fields, which works when the JSON fits them (otherwise it stays JSON, with
  a note); and for a nullable one, "Set to None" and "Fill in", which keeps its draft. A
  model that is null, or unset with null as its default, shows None in place of its fields
  and in its row's line (with the Default badge, while unset). "Edit as JSON" on an
  unset model shows its default and sends nothing until the JSON is edited.
- A secret's draft is keep, set or clear. One the hub holds (`secretsSet`) is one line,
  "Password · Saved [Replace] [Clear]", and is not sent: the hub keeps it. Replace opens an
  input, with a button back to keeping it; left empty, it keeps it too. Clear (a nullable
  secret) sends null, even when null is the default, and Undo takes it back. A managed
  secret is "Account · Connected [Disconnect]" or "Not connected"; nobody types it. A secret
  shows its own state: no Default badge, dot or reset.
- Field states: the slot owns whether a value is there, its kind owns the value. Unset: the
  default applies, the field shows it with a "Default" badge, and it is not sent (not
  faded: a default's words faded fell under 4.5:1). A
  stored key, or an edit, gives a value; reset makes the field unset again. A required
  nullable field with no stored value starts null. Emptying a nullable field gives null, or
  unset when null is its default. A stored date or time that its input cannot show (a zone,
  microseconds) opens as JSON. An edit inside an unset or null object gives that object a
  value. A const is sent only when its slot has a value: a stored one, or a required one (a
  union's tag).
- Layout: one column, no box in a box, on shadcn Field (`Field`, `FieldLabel`,
  `FieldDescription`, `FieldError`, `FieldSet`, `FieldSeparator`). A field is its label
  (with a dot and a reset button when it has a value of its own and a default to go back
  to), its control, then one muted line with the help, the limits and the default ("1–600 s
  · default 10"; a choice's by its option's label), which an error replaces. A switch, and a
  held or managed secret's state and buttons, sit at the right of the label's row. Loose
  fields come first, in declared order; then groups under their headings, in the order of
  their first field, with a `FieldSeparator` between sections; collapsed groups last, each a
  heading row that opens in place and counts those fields while closed (a secret only once
  replaced or cleared). An object's fields sit in a `FieldSet` under its legend. The one
  bordered box is a `List` of text rows: inputs never sit in a bordered box, and no box holds
  another (a test draws every corpus form, and each screen it opens, to check).
- Fallbacks: a `json` node is a monospace editor with Format and a skeleton of its required
  keys as the placeholder; a parse error gives its line and column. A stored value that its
  kind cannot hold opens as JSON with a note and is sent as it is. A form whose root is JSON
  edits the whole value. Stored keys that the form has no slot for, a nested model's and a
  list item's too, show in a note ("Removed on save: first.extra, outputs.0.extra") and are
  not sent.
- Errors: a refused call rejects with the SDK's `CallFailed` (`code`, `message`, `issues`).
  When `onSubmit` rejects, `SchemaForm` puts each issue on its field, in place of the muted
  line; `locate(form, loc)` follows names into objects and refs, indexes into a list's and a
  tuple's items, a tagged union's tag into its variant, and a map's key into its row (the
  row's value, or its key after `[key]`); a union of plain values leaves out the member
  pydantic names. Any other kind (a list of plain values, a union without a tag, JSON) takes
  the rest of the loc ("Item 2: …", "0.sink: …"); so does a list for an item past its end, and
  a map for a key it has no row for. An issue at the
  root, at a name the form lacks or at a hidden const, and a refusal without issues, show in
  the form's alert ("Not saved") above Save. The message comes from pydantic's `type` and
  `ctx` through SDK keys (`string_too_short` gives `form.minLength`); a plugin's own
  `ValueError` shows as written; a type without a key shows pydantic's message. `issues`
  shows a refusal as the form opens; it is read once, so a new set needs a new `key`. The
  browser cannot check what the hub found, so a hub error stays until its field, a field
  inside it, or a field of an object it is on (a validator across fields) is edited, or the
  form is saved again; the other fields keep theirs. A failed save, in the browser or at the
  hub, opens the screens, the collapsed groups and the union variants on the way to the first
  error (in the order the fields show), and that field takes the focus. Closed, a group also counts its
  fields with errors.
- The Connections dialogs draw a plugin's `PluginOut.form`, in a `FormDialog`, with the
  connection's stored values and held secrets; the add dialog puts the plugin and the id
  above it as fields, outside the form and on its first screen only. Both ask
  `connections.suggest` for suggestions, from a field on any screen; the change dialog sends
  the connection's id, so its secrets fill in. A refused add or change shows in the form, not
  in a toast.
- The automation editor uses the same Form pieces (U12), at a form's width. A step's arguments
  (`StepOperation.form`) and a wait are a `SchemaForm` in a `FormDialog`, the action's
  choice and its target's (`StepOperation.targets`) on its first screen; an action with one
  target takes it. The name, triggers and conditions are labelled inputs on the draft, each
  trigger and condition a `ListRow` holding its fields. An event trigger picks an entity
  that emits events, one of its types' events (`automation.events`), and the fields it must
  match, from the paths of the event's schema. No id shows in the editor: an action is the
  first clause of its description ("Change a light"), an entity its name (with its kind when
  another shares the name: "Kitchen (light)"), and a connection target the hub's name for it
  (`StepOperation.names`: "Notes · 2"), in the pickers and in each step's line ("1. Change a
  light · Desk lamp · on · brightness 40"). It adds a stored action, target or choice the
  options lack (of a stopped connection), so an untouched step saves as it was: an action by
  the last part of its id ("Ping"), an entity or a target as "Unknown device". While Save is
  disabled, a line beside it (its description) says what the draft still needs: a name,
  finished triggers or conditions, a step. A row's buttons (change, move up and down,
  remove) and the add buttons are full size, for a finger. When `automation.save` refuses a
  step's arguments, the editor opens that step's dialog with the issues on their fields.
- Owner-only operations with `confirm` ask through `ConfirmDialog`.

### 8.6 The player

- **This device plays.** While a media connection runs, the shell opens its `screen` channel
  (`media.screen`) as a `web` client with the `browser` profile, on each socket and each
  start of the connection, so the media connection makes this client a player of its own
  (architecture §7.2); its id is `MediaClientContext.ownPlayer`. What the media connection
  sends there plays in a layer over the whole app, which closes an open detail first, on
  `StreamPlayer`: the title, full screen and close at the top; the player's own `SeekBar`,
  `PlayerControls` and an audio and subtitle menu at the bottom, which act through the hub
  as on any player. The bars hide after 3 s of playing
  without the pointer moving. A camera starts muted, since no browser holds a muted start
  for a tap, with a sound button at the top.
- **Play on….** A button at the top sends what plays here to another player that can
  play it (the screens for a camera, the source's players for an item), and closes the
  player here; an item resumes there where it stopped here. It is the one way to move what
  plays here.
- **Here and now.** Space pauses, the arrows seek 10 s, Esc closes; closing stops. The lock
  screen and a headset get the title, the art, play, pause and seek (Media Session). These
  act on the `<video>` at once; its reports tell the hub.
- **A start the browser blocks.** A browser that will not start sound without a tap (an
  iPhone) holds the film paused under a large play button; the hub hears it is paused.

### 8.7 The system map

`#/system`, for owners: what runs on the hub, as a graph (React Flow). A guest gets the
not-found state. The command palette lists it, and the Settings header has an `IconButton`
to it; it is no rail item or tab.

- **What it draws.** The hub, its plugins, each plugin's connections, and each connection's
  entities in groups by kind: TVs, players, libraries, sources, audio outputs, and the
  rest. The kind is the media interface an entity implements (`media.tv` before
  `media.player`). It reads only what the shell already has: the connections and entities
  of the sync, and the plugins' names from `connections.plugins`. So it changes as they do.
- **Layout.** Drawn with the SDK's `GraphView` (§6), left to right in lanes
  (`apps/web/src/system/graph.ts` builds them): hub, plugins, connections, groups,
  entities. Nodes are not dragged; the places follow the graph. The view fills the main
  column and pans and zooms; zoom in, zoom out and fit are `IconButton`s at the bottom
  left. It fits the graph as it grows (the sync's connections and entities come after it
  opens, and a group opens) until the person moves it. A phone shows the middle at a size
  it can read.
- **Nodes.** One look: an icon, the name, a line of detail, and a status dot in the theme's
  colours: `success` ok, `info` starting or restored, `warning` degraded or an entity
  offline in a group, `destructive` an error, `offline` stopped or offline. A plugin takes
  its least healthy connection's.
- **Groups.** A group is one node, "Players: n", until a click opens it; its entities then
  hang off it. The map redraws when an entity comes, goes, is renamed or changes its
  status, not on each state.
- **A click.** A click, or Enter or Space on a focused node, acts on it. An entity opens
  its detail (§8.3). The hub, a plugin or a connection shows
  its facts in a panel at the top right; a connection's has a button to the Connections
  tab. A click on the background closes it.

## 9. Chat

AI Elements components, from the registry and adapted to the events of the agent connection's
`chat` channel (architecture §7.1). The `ai` package and Streamdown are not used: messages
render with the SDK's `Markdown`.

- **Where it runs.** The chat is `apps/web/src/chat`, at `#/chat`, while an agent connection
  runs; with none, the route says the assistant is off. The shell's agent store
  (`apps/web/src/core/agent.ts`) talks to the first running agent connection's channel
  `<connection>.chat`; the views read the store and call `agent.*` on that connection. The
  route is open to every client: the channel's status says whether this client may ask, and
  why not (a guest, while the agent's `guests` setting is off). The navigation lists Chat
  for owners only (§8.1).
- **No `useChannel`.** The SDK has no hook for a connection's channel: the chat has its
  own store, and no plugin page needs one. One joins the SDK's hooks when a page does.

| AI Elements | Draws |
|---|---|
| Conversation | the run list, scrolling, stick-to-bottom, scroll-to-latest button |
| Message | the person's text and the agent's answer (`text` events, then `done.answer`) |
| Tool | a `step`: one muted line ("Turned on Desk lamp") that expands to arguments and result |
| Confirmation | a `confirm`: a prominent card with Approve and Deny (`decide`) |
| PromptInput | the input: text, the microphone (`speech.ts`), "read aloud", send/stop |
| Suggestion | starters on an empty conversation |

- The elements live in `apps/web/src/chat/elements/`. Each is the registry's file, copied in as
  the shadcn rules say (§6: relative imports, `cn` from the SDK, Phosphor icons) and cut to
  the parts the chat draws. Their dependencies are the SDK's Collapsible and InputGroup and
  `use-stick-to-bottom`. The adaptations, each named at the top of its file:
  - no `ai` types and no English defaults: the props carry the channel's events and the
    shell's translated strings;
  - Conversation sticks to the bottom with `use-stick-to-bottom` on a ScrollArea's viewport
    in place of its own scroll div (§5), and has no download button; the empty state's
    children follow its title in place of replacing it;
  - Tool's header is one muted line per step (the table's Tool row), with the step's mark
    in place of a badge; arguments and result wrap in place of a CodeBlock;
  - Confirmation shows only while a `confirm` waits, so the approval states go;
  - PromptInput takes text only: no attachments, sources, provider, menus or selects, and
    the caller owns the text, which speech fills too. The textarea grows by
    `field-sizing`;
  - Suggestions wrap in place of scrolling sideways (§5);
  - an icon button that the registry leaves without a tooltip gets one (U11).
- The chat fills the main column: the frame draws it with `scroll` off, the conversation
  scrolls in its own ScrollArea and the input stays below it. Its header holds
  `ChatActions` on the phone: New, and the conversations in a Sheet.
- `show` events draw entity cards in the answer through the shell's card frame, at the
  type's default width (`cardBox`, narrowed to the message on a phone) and no taller than
  what it shows (the frame's `onMeasure`), at most its cells' height, past which its body
  scrolls. An answer is not a grid, so unlike the dashboard's (U26) its card need not hold
  its cells' height. An entry that fills its space (`fill`: a stream source's live picture)
  has no height of its own and would shrink to a strip, so it takes its default size's
  cells' height instead. The agent shows what it read with `state` too (architecture §7.1), so
  "the week's weather" comes with the weather card.
- A step's line is `stepLabel` of its `{target, op, args}`; an agent's own tool has no
  target. A confirmation shows the call as `op target args`.
- **Conversation list:** a Sheet (phone) or the chat's own left panel (desktop): past
  conversations from `agent.conversations`, open, delete (`ConfirmDialog`), and New. A past
  conversation opens read only at `#/chat/<id>`, under the chat's header, with a line in
  place of the input naming its device, time and requests; the live one opens as the chat.
- **No sideways scroll:** code blocks wrap; tables in answers sit in a horizontal
  `ScrollArea` inside the message, headed as every table (`DataHead`).
- Message actions (copy, read aloud) are MessageActions with tooltips that show on hover
  and focus.

## 10. Media

### 10.1 What the UI needs from the hub

The pages read the media interfaces (architecture §6) and the plugins' own operations.

| Need | Operation or value | Where |
|---|---|---|
| Item detail (overview, year, runtime, genres, rating, backdrop, people) and its children (seasons, episodes, tracks, an artist's albums and top tracks) | `media.library.detail(item) → MediaDetail`, with `sections` | `Library` |
| Home shelves in one call (Continue watching, Next up, Latest; Recently played, Playlists, Saved albums, Liked songs) | `media.library.home() → list[MediaSection]`, each section a title, items and a node to browse for more | `Library` |
| Wide artwork | `MediaItem.backdrop` | media value |
| Shuffle and repeat state | `PlayerState.shuffle` and `PlayerState.repeat` (null: not supported); set through `media.player.shuffle(on)` and `media.player.repeat(mode)` | `Player` |
| Spotify queue | `spotify.player.queue → MediaPage` | Spotify plugin (slice 36a) |
| Save to library | `spotify.library.save(item, saved)`; `MediaItem.saved` (null: not supported) | Spotify plugin (slice 36a), media value |
| Watched state | `jellyfin.library.set_played(item, played)` | Jellyfin plugin (slice 35) |

Playing somewhere else already exists: Spotify's Connect devices and the TV screens are
`media.player` entities, and `spotify.player.activate` moves playback. A web client is a screen
too (§8.6), so a film plays on the phone or the laptop it was picked on.

### 10.2 Pages

Both plugins add a page: a `pages` entry with its `view` in the UI, and its title, icon and
`guests: true` in the manifest (§7). Its places are sub-routes through `usePageRoute`.

- **Jellyfin:** a `MediaToolbar` with Home and each library (the top of `media.library.browse`, in
  the server's order), the search and the `PlayerPicker`. The section an item's detail sits
  in is the one the person came from (Home, a library, none from a search); only an item
  linked to straight takes its library's. Its places: `[]` Home (a hero for the first
  Continue watching item, with "Resume from 20:00" (or Play) on the picked player and More
  info, then the shelves from `media.library.home`, bleeding to the column's edges,
  skeletons while they load; a library's "Recently added" shelf sees all of the library newest
  first); `["library", id, sort?, "reverse"?, "unwatched"?]` a library (a bar with its
  count, a sort menu, a reverse button and an Unwatched toggle, which replace the place;
  a paged grid); `["search", text, kind?]` the results (kind chips: All shows each kind as
  a shelf whose "See all" picks its chip, one kind is a paged grid with its total; the
  popover shows six hits); `["item", id, season?]` a detail (over the item's backdrop
  (`MediaBackdrop`), the breadcrumbs from the detail's `parents`, Back to the last of them,
  art, facts, Resume / From the start, mark watched; the overview, then the cast and crew
  as faces (`MediaPeople`); a series' or a season's episodes by season, next-up marked, the season in the
  route); `["browse", id]` a shelf seen whole. Its `WatchedMarks` (the played check, and
  how far an item was watched as a bar inset in the art over a track) go into its shelves',
  grids' and heroes' slots (U20). A tile's Play (`onPlay`) plays its item on the picked
  player from where it was left; every Play, with no player picked, says to choose one
  (as Spotify's does) rather than sit disabled. The plugin lists a film the library holds twice (two
  files: the same provider id, or the same title and year) once, and names a film
  Jellyfin could not identify, which it names after its file ("hp7"), by the "Title
  (Year)" folder that holds it.
- **Spotify:** a `MediaToolbar` with Home, Library and Queue, the search and the
  `PlayerPicker`, whose `rowAction` is "Play here" (`spotify.player.activate`) on a Connect player
  that is not playing. Its shelves bleed to the column's edges, and a tile's Play plays its
  album, playlist, artist or song on the picked player. Its places: `[]` Home (shelves, skeletons while they load; a
  library folder's "See all" opens its chip); `["library", folder?]` the Library (chips for
  Playlists, Albums and Liked songs with their totals, which replace the place; each a
  paged grid or `TrackList`; followed artists are left out, as they need the
  `user-follow-read` scope); `["queue"]`; `["search", text, kind?]` the results (chips: All
  shows a top result, five songs as a `TrackList` and a shelf of each other kind with "See
  all", one kind is a paged list through `kinds`; the popover shows up to four songs, then
  albums, artists and playlists); `["item", id]` an album, playlist, artist or track
  (`TrackList`, play, shuffle-play, add to queue, save) under its breadcrumbs (Home ›
  Artist › Album; Library › Playlist) from the detail's `parents`, Back to the last of
  them; `["browse", node]` a shelf seen whole. An old `["devices"]` link opens Home.
- **Now playing** (`@shelter/media`'s, used by the mini-player's detail and popover and the
  player cards): art, title, `SeekBar`, `PlayerControls` (with shuffle and repeat when the
  state has them), `VolumeControl`, the audio outputs, audio and subtitle tracks for video,
  the queue when the plugin has one (the plugin's detail passes it to `NowPlaying` as
  children). A camera a screen shows live (`stream_source` set, no item) is named by the
  player's `title`, with no art, position or seek; it pauses and stops like an item. `@shelter/media`'s
  `useMediaHome` and `useMediaDetail` ask a library for `media.library.home` and
  `media.library.detail`; `useMediaBrowse` (with an optional sort, `reverse` and unwatched
  filter) and `useMediaSearch` (with optional `kinds`) list `media.library.browse` and
  `media.library.search` a page at a time, with the list's `total` from its first page and
  `reload` for Retry, from the page's list cache when the page loaded the list in the last
  minutes (§8.1);
  `useHubQuery(target, op, args)` asks a query once per set of arguments: a media one typed
  by `MediaOperations`, or a plugin's own (a queue).
- **Search, lists and the picker** (`@shelter/media`'s, for both pages). Search is a field
  in the page's `MediaToolbar` (`MediaSearch`), not a section of the page: hits as the person
  types, recent searches, and Enter for the page's results place. Long lists page as the
  person scrolls (`MediaGrid`, `TrackList`), with skeletons and a count; "Load more" stays.
  The player things play on is the toolbar's `PlayerPicker`, whose rows take the plugin's
  action (Spotify's "Play here").

### 10.3 Cards

- Player card: art, title, play/pause; larger sizes add the progress and next/previous
  (28d's `SeekBar` replaces the progress). A player with `features.spectrum` shows
  `Spectrum` while it plays or is paused, filling the height the card leaves; paused, its
  bars rest and it watches nothing, so pausing does not move the card's controls. On a card
  two cells tall it takes the position's place. A camera shown live has its name as the title and no
  position.
- Library card: the first `media.library.home` section as a small `MediaRow`; it opens the page,
  at the item a tile shows, through `useOpenPage()` (§7). Spotify's has a detail with every
  shelf; Jellyfin's has none, as its page is the full view.

## 11. LG TV

- **Card:** what is on (the input, else the app), the volume, the power switch; volume
  down/up and mute while the TV is on. From four rows high it adds the D-pad.
- **Detail:** the physical-remote layout in centred rows in the Dialog; below it, the apps
  and the connected inputs as `Choices`, and the number keys on Live TV:

```
       [power]   [mute]   [input]

  [vol +]       ▲          [ch +]
   vol      ◀  (OK)  ▶       ch
  [vol −]       ▼          [ch −]

     [back]   [home]   [settings]

  [⏪]  [▶]  [⏸]  [⏹]  [⏩]

  [cc]  [audio]  [info]  [guide]  [exit]
```

- The D-pad is round, with OK in the centre. Volume and channel are vertical rockers. The
  arrows and the rockers repeat while held (400 ms, then every 150 ms). Every key is an
  `IconButton` with a tooltip naming the TV key. While the TV is off only power works.
- webOS has no previous and next keys, and no play/pause toggle: the playback row sends
  `play`, `pause` and `stop`. The colour keys are left out.
- The card and the detail act on the TV from the phone: the phone is its remote.
- `DPad` and `Rocker` are parts of `@shelter/media` (§6). The plugin only arranges them and
  wires each key to `media.tv.remote`.

## 12. Testing

- **Vitest and Testing Library** stay for behaviour: slots, forms, the dashboard store, the
  chat's event handling. `@shelter/sdk`'s test entry points (`testing`, `test-setup`,
  `forms/fixtures`) import them, so the SDK lists both as optional peer dependencies: a
  package that tests through them brings its own, and one that does not needs neither.
- **Playwright** (`apps/web/e2e/`) drives the built shell with a scripted hub on the wire of the
  architecture §5.4: `page.routeWebSocket` sends `hello`, `sync` and a `state` per entity,
  answers `call` and the `ping` and `pairing` channels, and shows a guest only what the hub
  shows one. The shell's own screens draw the fixture plugin, whose module
  (`e2e/fixture.ts`) is written against the shared modules as a built UI is; the gallery
  fixture plugin (`e2e/gallery.ts`), written the same way, is the page of `@shelter/media`'s
  parts; a plugin's screens draw its build. It runs at two sizes: 390×844 (phone) and 1440×900 (desktop).
  `phone-light` and `desktop-light` run the shell, card and settings screens in the light
  scheme.
- Each checkout serves the build on its own port, from a hash of its path, so worktrees
  side by side never share a server; `SHELTER_E2E_PORT` overrides it.
- Each screen test checks: no horizontal overflow (`scrollWidth ≤ clientWidth` on the
  document and on every card, but for a shelf (`MediaShelf`)), no vertical scrollbar outside
  the main column, and a screenshot against its baseline (Playwright's bundled Chromium,
  fonts self-hosted, so renders are stable on one machine).
- Each screen test also holds every `Page` to its width (§5): a `prose` page is at most
  42rem wide, a `content` one 80rem.
- `openShell`'s `calls` keeps each call the client sends, in order, for a test of a call
  that has no answer to see (playing on a screen).
- `make check` runs the Playwright suite after `npm test`. Baselines are git-ignored: a run
  writes the ones that are missing, so a fresh checkout starts with its own. `make
  ui-baseline` rewrites them after an intended change of look.
- `scripts/no-tv.test.ts` keeps the TV out: it fails on `norigin`, `useFocusable`,
  `Surface`, `chrome87` or `html.tv` in `apps/web/` or a plugin UI.
