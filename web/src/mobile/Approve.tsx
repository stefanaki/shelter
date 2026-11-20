// The page a pairing QR code opens: an owner approves (or denies) a new device.
import { useState } from "react";
import type { PendingOut } from "@shelter/sdk";
import { Button, buttonVariants } from "@shelter/sdk/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@shelter/sdk/ui/card";
import { Label } from "@shelter/sdk/ui/label";
import { RadioGroup, RadioGroupItem } from "@shelter/sdk/ui/radio-group";
import { useHub } from "../core/hub";
import type { MessageKey } from "../core/i18n";
import { href } from "../core/router";

type Role = "owner" | "guest";
type Outcome = { kind: "approved"; name: string; role: Role } | { kind: "denied" } | null;

export function Approve({ code }: { code: string }) {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const pending = useHub((s) => s.pending);
  const [role, setRole] = useState<Role>("guest");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);

  if (!owner) return <p className="p-6 text-center text-muted-foreground">{t("approve.ownersOnly")}</p>;

  const back = (
    <a className={buttonVariants({ variant: "outline" })} href={href({ name: "home" })}>
      {t("approve.back")}
    </a>
  );
  const note = (message: string) => (
    <Card className="mx-auto w-full max-w-md">
      <CardContent className="flex flex-col items-center gap-4 pt-6 text-center">
        <p className="text-sm">{message}</p>
        {back}
      </CardContent>
    </Card>
  );
  if (outcome?.kind === "approved") {
    const roleName = t(`role.${outcome.role}` as MessageKey);
    return note(t("approve.done", { name: outcome.name, role: roleName }));
  }
  if (outcome?.kind === "denied") {
    return note(t("approve.denied"));
  }

  const req = pending?.find((r) => r.code === code);
  if (!req) {
    return pending ? note(t("approve.notFound")) : null;
  }

  const answer = async (approve: boolean) => {
    setBusy(true);
    try {
      const call = useHub.getState().call;
      if (approve) {
        const r = (await call("pairing.approve", { code, role })) as PendingOut;
        setOutcome({ kind: "approved", name: r.name, role });
      } else {
        await call("pairing.deny", { code });
        setOutcome({ kind: "denied" });
      }
    } catch {
      /* the store has told the person */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("approve.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t("approve.device")}</dt>
          <dd className="truncate">{req.name || "—"}</dd>
          <dt className="text-muted-foreground">{t("approve.code")}</dt>
          <dd className="font-mono tabular-nums">{req.code}</dd>
        </dl>
        <div className="flex flex-col gap-2">
          <Label id="approve-role">{t("approve.role")}</Label>
          <RadioGroup aria-labelledby="approve-role" value={role} onValueChange={(r) => setRole(r as Role)}>
            {(["guest", "owner"] as const).map((r) => (
              <div key={r} className="flex items-center gap-2">
                <RadioGroupItem value={r} id={`role-${r}`} />
                <Label htmlFor={`role-${r}`}>{t(`role.${r}`)}</Label>
              </div>
            ))}
          </RadioGroup>
        </div>
      </CardContent>
      <CardFooter className="flex gap-2">
        <Button disabled={busy} onClick={() => void answer(true)}>
          {t("approve.approve")}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void answer(false)}>
          {t("approve.deny")}
        </Button>
      </CardFooter>
    </Card>
  );
}
