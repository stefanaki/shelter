// Devices waiting to pair: approve one with a role and a name, or deny it.
import { useState } from "react";
import type { PendingOut, Role } from "@shelter/sdk";
import {
  List,
  ListRow,
  LoadingState,
  ResponsiveDialog,
  Section,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Input } from "@shelter/sdk/ui/input";
import { Label } from "@shelter/sdk/ui/label";
import { adminCall } from "../../core/admin";
import { useHub } from "../../core/hub";
import { RoleChoice } from "../RoleChoice";
import { Nothing } from "./List";

export function Pairing() {
  const t = useHub((s) => s.t);
  const pending = useHub((s) => s.pending);
  const [approving, setApproving] = useState<PendingOut | null>(null);

  const deny = async (r: PendingOut) => {
    try {
      await adminCall("pairing.deny", { code: r.code });
      useHub.getState().notify(t("approve.denied"));
    } catch {
      /* the store has told the person */
    }
  };

  return (
    <Section title={t("settings.pending")}>
      {pending === null ? (
        <LoadingState lines={1} />
      ) : pending.length ? (
        <List label={t("settings.pending")}>
          {pending.map((r) => (
            <ListRow
              key={r.code}
              title={r.name || "—"}
              meta={<span className="font-mono tabular-nums">{r.code}</span>}
              actions={
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void deny(r)}
                  >
                    {t("approve.deny")}
                  </Button>
                  <Button size="sm" onClick={() => setApproving(r)}>
                    {t("approve.approve")}
                  </Button>
                </>
              }
            />
          ))}
        </List>
      ) : (
        <Nothing>{t("settings.noPending")}</Nothing>
      )}
      {approving ? (
        <ApproveDialog request={approving} onClose={() => setApproving(null)} />
      ) : null}
    </Section>
  );
}

function ApproveDialog({
  request,
  onClose,
}: {
  request: PendingOut;
  onClose(): void;
}) {
  const t = useHub((s) => s.t);
  const [role, setRole] = useState<Role>("guest");
  const [name, setName] = useState(request.name);
  const [busy, setBusy] = useState(false);

  const approve = async () => {
    setBusy(true);
    try {
      const typed = name.trim();
      const args =
        typed && typed !== request.name
          ? { code: request.code, role, name: typed }
          : { code: request.code, role };
      const done = await adminCall("pairing.approve", args);
      useHub
        .getState()
        .notify(
          t("approve.done", { name: done.name, role: t(`role.${role}`) }),
        );
      onClose();
    } catch {
      setBusy(false); // the store has told the person
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("approve.title")}
      description={t("settings.approveCode", { code: request.code })}
      footer={
        <Button disabled={busy} onClick={() => void approve()}>
          {t("approve.approve")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pair-name">{t("settings.deviceName")}</Label>
          <Input
            id="pair-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <RoleChoice value={role} onChange={setRole} />
      </div>
    </ResponsiveDialog>
  );
}
