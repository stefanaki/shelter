// A text field's suggestions from the plugin (docs/ui.md §8.5): the field stays free text, and a
// button beside it opens a list that asks the hub each time it opens.
import { CaretUpDownIcon, CheckIcon } from "@phosphor-icons/react";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { FormNode, FormSpec, Slot, SuggestionOut } from "../wire.gen";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandLoading,
} from "../components/ui/command";
import { Input } from "../components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "../components/ui/input-group";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";
import { Spinner } from "../components/ui/spinner";
import { cn } from "../lib/utils";
import { useForms } from "./context";
import {
  isRecord,
  resolve,
  type Drafts,
  type KindContext,
  type SlotDraft,
} from "./draft";
import { keyOf, nameOf, slotSchema, type Values } from "./slot";

/** A field's place in the values: names, and indexes into lists. */
type Loc = readonly (string | number)[];

/** Asks for the suggestions of the field at `path`, given the form's values so far. */
export type Suggest = (
  path: Loc,
  draft: Values,
) => Promise<readonly SuggestionOut[]>;

/** Asks with the field's draft path; the form turns it into a loc. */
type Ask = (path: string) => Promise<readonly SuggestionOut[]>;

const Asker = createContext<Ask | null>(null);

export const SuggestProvider = Asker.Provider;

/** What the form holds now, as far as it reads: a slot that does not pass its checks is left
 * out, so a half-typed form still gets suggestions. */
export function draftValues(
  slots: readonly Slot[],
  drafts: Drafts,
  ctx: KindContext,
): Values {
  const out: Values = {};
  for (const slot of slots) {
    const parsed = slotSchema(slot, ctx).safeParse(drafts[keyOf(slot.name)]);
    if (parsed.success && parsed.data !== undefined)
      out[slot.name] = parsed.data;
  }
  return out;
}

/** A slot's loc from its draft path, read along the form: "$output.draft.$sink" gives
 * ["output", "sink"]. A list's or a tuple's item gives its index, a map's row its key (from the
 * drafts), and a union's variant ("draft.variants.1") nothing, since the values lack it. */
export function locOf(
  form: FormSpec,
  path: string,
  look: (path: string) => SlotDraft | undefined,
): Loc {
  const parts = path.split(".");
  const loc: (string | number)[] = [];
  let node: FormNode | undefined = form.root;
  let at = "";
  const take = () => {
    const part = parts.shift() ?? "";
    at = at ? `${at}.${part}` : part;
    return part;
  };
  // A slot's path below the root goes on through its draft.
  for (let first = true; parts.length && node; first = false) {
    if (!first && take() !== "draft") break;
    const inner: FormNode = resolve(node, form.defs);
    if (inner.kind === "object") {
      const name = nameOf(take());
      node = inner.fields.find((s) => s.name === name)?.node;
      loc.push(name);
    } else if (inner.kind === "list" || inner.kind === "tuple") {
      const index = Number(take());
      node = inner.kind === "list" ? inner.item : inner.items[index];
      loc.push(index);
    } else if (inner.kind === "map") {
      take();
      const row = look(at)?.draft;
      const key = isRecord(row)
        ? (row as Drafts)[keyOf("key")]?.draft
        : undefined;
      // Into the row's value; its key has no loc of its own.
      if (
        typeof key !== "string" ||
        take() !== "draft" ||
        take() !== keyOf("value")
      )
        break;
      node = inner.value;
      loc.push(key);
    } else if (inner.kind === "union") {
      if (take() !== "variants") break;
      node = inner.variants[Number(take())]?.node;
    } else break;
  }
  return loc;
}

type InputProps = Omit<ComponentProps<"input">, "value" | "onChange">;

/** The text input with its suggestions; without a hub to ask (no `suggest` on the form), the
 * input alone. */
export function SuggestInput({
  path,
  value,
  onChange,
  input,
}: {
  path: string;
  value: string;
  onChange(value: string): void;
  input: InputProps;
}) {
  const ask = useContext(Asker);
  const { t } = useForms();
  const [open, setOpen] = useState(false);
  // Null while the hub is asked.
  const [found, setFound] = useState<readonly SuggestionOut[] | null>(null);
  const asked = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const shared = {
    ...input,
    value,
    autoComplete: "off",
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  if (!ask) return <Input {...shared} />;

  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    const seq = ++asked.current;
    setFound(null);
    // A failed call is no suggestions: the person types the value.
    ask(path).then(
      (suggestions) => seq === asked.current && setFound(suggestions),
      () => seq === asked.current && setFound([]),
    );
  };
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverAnchor asChild>
        <InputGroup>
          <InputGroupInput ref={field} {...shared} />
          <InputGroupAddon align="inline-end">
            <PopoverTrigger asChild>
              <InputGroupButton
                size="icon-sm"
                aria-label={t("form.suggestions")}
                aria-haspopup="listbox"
              >
                <CaretUpDownIcon aria-hidden className="size-4 opacity-50" />
              </InputGroupButton>
            </PopoverTrigger>
          </InputGroupAddon>
        </InputGroup>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-64 p-0"
        // The list takes the keys; the text field takes the focus back.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          list.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          field.current?.focus();
        }}
      >
        <Command shouldFilter={false}>
          <CommandList
            ref={list}
            aria-label={t("form.suggestions")}
            aria-busy={found === null || undefined}
          >
            {found === null ? (
              <CommandLoading label={t("form.suggesting")}>
                <Spinner aria-hidden className="text-muted-foreground" />
              </CommandLoading>
            ) : (
              <>
                <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                  {t("form.noSuggestions")}
                </CommandEmpty>
                <CommandGroup>
                  {found.map((s, i) => (
                    <CommandItem
                      key={`${i}-${s.value}`}
                      value={`${i}-${s.value}`}
                      onSelect={() => pick(s.value)}
                    >
                      <CheckIcon
                        aria-hidden
                        className={cn(
                          "size-4",
                          s.value !== value && "invisible",
                        )}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{s.label}</span>
                        {s.detail ? (
                          <span className="truncate text-xs text-muted-foreground">
                            {s.detail}
                          </span>
                        ) : null}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
