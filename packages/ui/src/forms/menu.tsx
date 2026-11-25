// The menu of a compound field: "Edit as JSON" and back to the fields, and None and back for
// a nullable one.
import { DotsThreeIcon } from "@phosphor-icons/react";
import { IconButton } from "../components/shelter/IconButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { useForms } from "./context";

export interface MenuItem {
  label: string;
  onSelect(): void;
  disabled?: boolean;
}

export function FieldMenu({
  label,
  items,
}: {
  label: string;
  items: readonly MenuItem[];
}) {
  const { t } = useForms();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          icon={DotsThreeIcon}
          label={t("form.menu", { name: label })}
          size="sm"
          className="-my-2"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            disabled={item.disabled}
            onSelect={item.onSelect}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
