import { Button } from "../components/ui/button";
import { useForms } from "./context";

export interface MenuItem {
  label: string;
  onSelect(): void;
  disabled?: boolean;
}

/** A field's or an item's actions as buttons in view, never behind a "…" menu: each says
 * what it does, and a disabled one shows it is not for now. They wrap under the label on a
 * narrow screen. */
export function FieldMenu({
  label,
  items,
}: {
  label: string;
  items: readonly MenuItem[];
}) {
  const { t } = useForms();
  return (
    <div
      role="group"
      aria-label={t("form.menu", { name: label })}
      className="flex min-w-0 flex-wrap justify-end gap-1"
    >
      {items.map((item) => (
        <Button
          key={item.label}
          type="button"
          // Filled, not outlined: a field may sit in a bordered group, and a box in a box
          // is noise.
          variant="secondary"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={item.disabled}
          onClick={item.onSelect}
        >
          {item.label}
        </Button>
      ))}
    </div>
  );
}
