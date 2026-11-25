// A searchable list of options behind a button: one of them, or with `multiple` any. For a
// choice too long for a Select.
import { CaretUpDownIcon, CheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/popover";
import { cn } from "../../lib/utils";
import { useForms } from "../context";

interface Option {
  key: string;
  label: string;
}

interface ComboboxProps {
  id: string;
  options: readonly Option[];
  selected: readonly string[];
  multiple?: boolean;
  /** Called with the option pressed: the caller selects or unselects it. */
  onPick(key: string): void;
  describedBy: string | undefined;
  invalid: boolean;
}

export function Combobox({
  id,
  options,
  selected,
  multiple = false,
  onPick,
  describedBy,
  invalid,
}: ComboboxProps) {
  const { t } = useForms();
  const [open, setOpen] = useState(false);
  const shown = options
    .filter((o) => selected.includes(o.key))
    .map((o) => o.label);
  const pick = (key: string) => {
    onPick(key);
    if (!multiple) setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={cn(
            "w-full min-w-0 justify-between font-normal",
            !shown.length && "text-muted-foreground",
          )}
        >
          <span className="truncate">
            {shown.length ? shown.join(", ") : t("form.choose")}
          </span>
          <CaretUpDownIcon aria-hidden className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-64 p-0"
      >
        <Command>
          <CommandInput placeholder={t("form.search")} />
          <CommandList>
            <CommandEmpty>{t("form.noMatch")}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.key}
                  value={`${o.label} ${o.key}`}
                  onSelect={() => pick(o.key)}
                >
                  <CheckIcon
                    aria-hidden
                    className={cn(
                      "size-4",
                      !selected.includes(o.key) && "invisible",
                    )}
                  />
                  <span className="truncate">{o.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
