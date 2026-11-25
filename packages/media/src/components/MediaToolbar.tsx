// The bar at the top of a media page (docs/ui.md §5, §6): the page's sections as links, the
// current one underlined; the search and the player picker on the right. It stays at the top
// while the page scrolls. Sections that do not fit fold into a menu, so nothing scrolls
// sideways; below `md` the search is a button that opens the field across the bar.
import {
  ArrowLeftIcon,
  CaretDownIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  FOCUS_RING,
  IconButton,
  MD_UP,
  useMediaQuery,
  usePageRoute,
} from "@shelter/sdk";
import { useSdkT } from "@shelter/sdk/i18n";
import { DropdownMenuItem } from "@shelter/sdk/ui/dropdown-menu";
import {
  createContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

/** One of a page's sections: a place the person goes to from anywhere in the page. */
export interface ToolbarSection {
  id: string;
  label: string;
  path: string[];
}

export interface MediaToolbarProps {
  sections: readonly ToolbarSection[];
  /** The id of the section the person is in; none while in no section. */
  current?: string | null;
  /** The search field (`MediaSearch`). */
  search?: ReactNode;
  /** At the right end: the player picker. */
  end?: ReactNode;
}

/** What the toolbar tells its search field. */
export interface ToolbarSearch {
  /** Below `md`: the field is open across the bar, and `close` gives the bar back. */
  compact: boolean;
  close(): void;
}

export const ToolbarSearchContext = createContext<ToolbarSearch>({
  compact: false,
  close: () => undefined,
});

const LINK = cn(
  "flex h-full shrink-0 items-center gap-1 whitespace-nowrap border-b-2 border-transparent px-2.5 text-sm font-medium",
  "text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground",
  FOCUS_RING,
);

/** How many of the sections, `widths` wide, fit in `room`, keeping `more` for the menu
 * when some do not. */
function sectionsThatFit(
  widths: readonly number[],
  room: number,
  more: number,
): number {
  if (widths.reduce((a, b) => a + b, 0) <= room) return widths.length;
  let used = more;
  let fit = 0;
  while (fit < widths.length && used + widths[fit]! <= room)
    used += widths[fit++]!;
  return fit;
}

export function MediaToolbar({
  sections,
  current = null,
  search,
  end,
}: MediaToolbarProps) {
  const t = useSdkT();
  const wide = useMediaQuery(MD_UP);
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closed = useRef(false);
  const close = useCallback(() => {
    closed.current = true;
    setOpen(false);
  }, []);
  const compact = !wide && open && search !== undefined;
  const context = useMemo(() => ({ compact, close }), [compact, close]);

  useEffect(() => {
    if (wide) setOpen(false);
  }, [wide]);
  // Not from another field, where "/" is text, nor past a dialog over the page.
  const hasSearch = search !== undefined;
  useEffect(() => {
    if (!hasSearch) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        typing(e.target)
      )
        return;
      // Radix's open layers and the shell's player; the chat's inline confirmation is neither.
      if (
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [aria-modal="true"]',
        )
      )
        return;
      e.preventDefault();
      const input =
        field.current?.querySelector<HTMLElement>("input, textarea");
      if (input) input.focus();
      else setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSearch, wide]);
  useEffect(() => {
    if (compact)
      field.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    // The field is gone: the keyboard's focus goes back to the button that opened it.
    else if (closed.current) opener.current?.focus();
    closed.current = false;
  }, [compact]);

  return (
    // Across the main column, flush with its top. It stacks over the page's own positioned
    // content (artwork marks) as it scrolls under it.
    <div className="sticky top-0 z-10 -mx-4 -mt-4 flex h-13 min-w-0 items-center gap-2 border-b bleed-bar px-4 backdrop-blur md:-mx-6 md:-mt-6 md:gap-3 md:px-6">
      {compact ? (
        <div
          ref={field}
          className="flex min-w-0 flex-1 items-center gap-2"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.defaultPrevented) close();
          }}
        >
          <div className="min-w-0 flex-1">
            <ToolbarSearchContext.Provider value={context}>
              {search}
            </ToolbarSearchContext.Provider>
          </div>
          <IconButton
            icon={ArrowLeftIcon}
            label={t("action.close")}
            onClick={close}
          />
        </div>
      ) : (
        <>
          <Sections sections={sections} current={current} />
          {search !== undefined && wide ? (
            <div ref={field} className="w-60 shrink-0 lg:w-72">
              <ToolbarSearchContext.Provider value={context}>
                {search}
              </ToolbarSearchContext.Provider>
            </div>
          ) : null}
          {search !== undefined && !wide ? (
            <IconButton
              ref={opener}
              icon={MagnifyingGlassIcon}
              label={t("action.search")}
              onClick={() => setOpen(true)}
            />
          ) : null}
          {end ? <div className="flex shrink-0 items-center">{end}</div> : null}
        </>
      )}
    </div>
  );
}

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function Sections({
  sections,
  current,
}: {
  sections: readonly ToolbarSection[];
  current: string | null;
}) {
  const t = useSdkT();
  const route = usePageRoute();
  const nav = useRef<HTMLElement | null>(null);
  const ruler = useRef<HTMLDivElement | null>(null);
  const [fit, setFit] = useState(sections.length);
  const labels = sections.map((s) => s.label).join("\n");
  const currentLabel = sections.find((s) => s.id === current)?.label ?? null;

  useLayoutEffect(() => {
    const box = nav.current;
    const marks = ruler.current;
    if (!box || !marks) return;
    // The ruler's last two: the menu's button as "More", and as the current section.
    const measure = () => {
      const widths = [...marks.children].map(
        (c) => (c as HTMLElement).offsetWidth,
      );
      const asCurrent = widths.pop() ?? 0;
      const asMore = widths.pop() ?? 0;
      setFit(
        sectionsThatFit(widths, box.clientWidth, Math.max(asMore, asCurrent)),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    // Labels change width once the web font is in.
    watch.observe(marks);
    return () => watch.disconnect();
  }, [labels, currentLabel]);

  const shown = sections.slice(0, fit);
  const folded = sections.slice(fit);
  const inFolded = folded.find((s) => s.id === current);
  return (
    <nav
      ref={nav}
      aria-label={t("nav.sections")}
      className="relative flex h-full min-w-0 flex-1 items-stretch overflow-hidden"
    >
      {shown.map((s) => (
        <a
          key={s.id}
          href={route.href(s.path)}
          aria-current={s.id === current ? "page" : undefined}
          className={LINK}
        >
          {s.label}
        </a>
      ))}
      {folded.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className={LINK}
            aria-current={inFolded ? "page" : undefined}
          >
            {inFolded?.label ?? t("nav.more")}
            <CaretDownIcon aria-hidden className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {folded.map((s) => (
              <DropdownMenuItem key={s.id} asChild>
                <a
                  href={route.href(s.path)}
                  aria-current={s.id === current ? "page" : undefined}
                >
                  {s.label}
                </a>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {/* Every section and the menu's button at their own width, unseen, to measure what fits. */}
      <div
        aria-hidden
        className="pointer-events-none invisible absolute inset-0 overflow-hidden"
      >
        <div ref={ruler} className="flex h-full w-max">
          {sections.map((s) => (
            <span key={s.id} className={LINK}>
              {s.label}
            </span>
          ))}
          <span className={LINK}>
            {t("nav.more")}
            <CaretDownIcon className="size-3.5" />
          </span>
          <span className={LINK}>
            {currentLabel}
            <CaretDownIcon className="size-3.5" />
          </span>
        </div>
      </div>
    </nav>
  );
}
