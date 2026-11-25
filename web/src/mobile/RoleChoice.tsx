// The role a device is paired with: the approve screen and Settings → Pairing ask for it.
import type { Role } from "@shelter/sdk";
import { Label } from "@shelter/sdk/ui/label";
import { RadioGroup, RadioGroupItem } from "@shelter/sdk/ui/radio-group";
import { useHub } from "../core/hub";

const ROLES: readonly Role[] = ["guest", "owner"];

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Owner or guest, guest first: the safer choice. */
export function RoleChoice({
  value,
  onChange,
}: {
  value: Role;
  onChange(role: Role): void;
}) {
  const t = useHub((s) => s.t);
  return (
    <div className="flex flex-col gap-1.5">
      <Label id="pair-role">{t("approve.role")}</Label>
      <RadioGroup
        aria-labelledby="pair-role"
        value={value}
        onValueChange={(r) => isRole(r) && onChange(r)}
      >
        {ROLES.map((r) => (
          <div key={r} className="flex items-center gap-2">
            <RadioGroupItem value={r} id={`role-${r}`} />
            <Label htmlFor={`role-${r}`}>{t(`role.${r}`)}</Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}
