// The search field of a media page's toolbar (docs/ui.md §6, §10.2). While the person types
// (two characters or more, a moment after the last key), a popover shows the plugin's hits for
// the text, reached with the arrow keys; focused and empty, it shows the last searches on this
// page and device. Enter, or "See all results", sends the text.
import {
  ArrowRightIcon,
  ClockCounterClockwiseIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import { Button, cn, FOCUS_RING, IconButton, usePageRoute } from "@shelter/sdk";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@shelter/sdk/ui/command";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@shelter/sdk/ui/popover";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useMediaT } from "../messages";
import { ToolbarSearchContext } from "./MediaToolbar";

/** Hits show this long after the last key, for this many characters or more. */
export const HITS_AFTER_MS = 250;
export const HITS_FROM = 2;
export const RECENT_SEARCHES = 8;

// No row is chosen until the arrow keys choose one: Enter sends the text. The field is a
// plain input, not cmdk's: cmdk's chooses the first row on every key.
const NONE = "-";

export interface MediaSearchProps {
  /** The field's name, and its placeholder when it has none of its own. */
  label: string;
  placeholder?: string;
  /** The text the field starts with: the search the page shows. */
  defaultValue?: string;
  maxLength?: number;
  /** The plugin's hits for `text`: `SearchHit` rows (`SearchHits` for one list). */
  hits: ComponentType<{ text: string }>;
  /** Enter or "See all results": the trimmed text, never empty. */
  onSubmit(text: string): void;
}

/** Closes the search once a hit is chosen. */
export const SearchDone = createContext<() => void>(() => undefined);

export function MediaSearch({
  label,
  placeholder,
  defaultValue = "",
  maxLength = 200,
  hits: Hits,
  onSubmit,
}: MediaSearchProps) {
  const t = useMediaT();
  const toolbar = useContext(ToolbarSearchContext);
  const key = `shelter.search:${usePageRoute().href([])}`;
  const [text, setText] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(NONE);
  const [recent, setRecent] = useState(() => readRecent(key));
  const asked = useSettled(text.trim(), HITS_AFTER_MS);
  const field = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const [ids, setIds] = useState<{ list?: string; active?: string }>({});
  const trimmed = text.trim();
  const showRecent = trimmed === "" && recent.length > 0;
  // Hits for older text that this text does not go on from (after a clear) wait for the pause.
  const showHits =
    trimmed.length >= HITS_FROM &&
    asked.length >= HITS_FROM &&
    trimmed.toLowerCase().startsWith(asked.toLowerCase());

  const done = () => {
    setOpen(false);
    input.current?.blur();
    toolbar.close();
  };
  const submit = (what: string) => {
    const sent = what.trim();
    if (!sent) return;
    const next = [
      sent,
      ...recent.filter((r) => r.toLowerCase() !== sent.toLowerCase()),
    ].slice(0, RECENT_SEARCHES);
    setRecent(next);
    writeRecent(key, next);
    setText(sent);
    done();
    onSubmit(sent);
  };
  const forget = (what: string) => {
    const next = recent.filter((r) => r !== what);
    setRecent(next);
    writeRecent(key, next);
    input.current?.focus();
  };

  // The list and the row the arrow keys chose, for the field's `aria-controls` and
  // `aria-activedescendant`: cmdk names them.
  useLayoutEffect(() => {
    const listId = list.current?.id;
    const activeId =
      chosen === NONE
        ? undefined
        : list.current?.querySelector('[cmdk-item][aria-selected="true"]')?.id;
    setIds((now) =>
      now.list === listId && now.active === activeId
        ? now
        : { list: listId, active: activeId },
    );
  });

  const shown = open && (showRecent || showHits);
  return (
    <Command
      shouldFilter={false}
      value={chosen}
      onValueChange={(value) => setChosen(value || NONE)}
      loop
      vimBindings={false}
      label={label}
      className="h-auto overflow-visible bg-transparent"
    >
      <Popover open={shown} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div
            ref={field}
            role="search"
            // A press on the icon or the padding keeps the focus in the field, not on cmdk's root.
            onMouseDown={(e) => {
              if (
                e.target instanceof Element &&
                e.target.closest("button, input")
              )
                return;
              e.preventDefault();
              input.current?.focus();
            }}
            className="flex h-9 min-w-0 items-center gap-1 rounded-md border border-input bg-background pl-2.5 pr-0.5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
          >
            <MagnifyingGlassIcon
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
            <input
              ref={input}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={shown}
              aria-controls={ids.list}
              aria-activedescendant={ids.active}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setChosen(NONE);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && chosen === NONE) {
                  e.preventDefault();
                  submit(text);
                }
                // The caret's keys stay the field's while no row is chosen; cmdk would take them.
                if ((e.key === "Home" || e.key === "End") && chosen === NONE)
                  e.stopPropagation();
              }}
              aria-label={label}
              placeholder={placeholder ?? label}
              maxLength={maxLength}
              enterKeyHint="search"
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
            />
            {text ? (
              <IconButton
                icon={XIcon}
                label={t("media.clear")}
                size="sm"
                className="size-7"
                onClick={() => {
                  setText("");
                  setChosen(NONE);
                  input.current?.focus();
                }}
              />
            ) : null}
            <IconButton
              icon={ArrowRightIcon}
              label={t("media.search")}
              size="sm"
              className="size-7"
              onClick={() => submit(text)}
            />
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          collisionPadding={16}
          className="w-96 max-w-(--radix-popover-content-available-width) p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (field.current?.contains(e.target as Node)) e.preventDefault();
          }}
        >
          <SearchDone.Provider value={done}>
            <CommandList ref={list} className="max-h-96">
              {showRecent ? (
                <CommandGroup heading={t("media.recent")}>
                  {recent.map((r) => (
                    <CommandItem
                      key={r}
                      value={`recent ${r}`}
                      onSelect={() => submit(r)}
                    >
                      <ClockCounterClockwiseIcon aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{r}</span>
                      <IconButton
                        icon={XIcon}
                        label={t("media.forget", { text: r })}
                        size="sm"
                        className="size-7"
                        // Keep the field's focus, and do not search for it.
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          forget(r);
                        }}
                      />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {showHits ? (
                <CommandGroup>
                  <Hits text={asked} />
                </CommandGroup>
              ) : null}
            </CommandList>
            {showHits ? (
              <div className="mt-1 border-t p-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn("w-full justify-between", FOCUS_RING)}
                  onClick={() => submit(text)}
                >
                  <span className="truncate">
                    {t("media.allResults", { text: trimmed })}
                  </span>
                  <ArrowRightIcon aria-hidden />
                </Button>
              </div>
            ) : null}
          </SearchDone.Provider>
        </PopoverContent>
      </Popover>
    </Command>
  );
}

/** `value` once it has stayed the same for `ms`. */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

// Storage may be refused (a private window, blocked site data): the field works without it.
function readRecent(key: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(kept)
      ? kept
          .filter((r): r is string => typeof r === "string")
          .slice(0, RECENT_SEARCHES)
      : [];
  } catch {
    return [];
  }
}

function writeRecent(key: string, recent: readonly string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(recent));
  } catch {
    // Kept for this visit only.
  }
}
