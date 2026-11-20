// The page a pairing QR code opens: an owner approves (or denies) a new device.
import { useState } from "react";
import type { PendingOut } from "@shelter/sdk";
import { Chips, Pressable } from "@shelter/sdk";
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

  if (!owner) return <p className="center">{t("approve.ownersOnly")}</p>;

  const back = (
    <a className="button" href={href({ name: "home" })}>
      {t("approve.back")}
    </a>
  );
  if (outcome?.kind === "approved") {
    const roleName = t(`role.${outcome.role}` as MessageKey);
    return (
      <section className="panel center">
        <p>{t("approve.done", { name: outcome.name, role: roleName })}</p>
        {back}
      </section>
    );
  }
  if (outcome?.kind === "denied") {
    return (
      <section className="panel center">
        <p>{t("approve.denied")}</p>
        {back}
      </section>
    );
  }

  const req = pending?.find((r) => r.code === code);
  if (!req) {
    return pending ? (
      <section className="panel center">
        <p>{t("approve.notFound")}</p>
        {back}
      </section>
    ) : null;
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
    <section className="panel approve">
      <h1>{t("approve.title")}</h1>
      <dl>
        <dt>{t("approve.device")}</dt>
        <dd>{req.name || "—"}</dd>
        <dt>{t("approve.code")}</dt>
        <dd className="mono">{req.code}</dd>
      </dl>
      <h2>{t("approve.role")}</h2>
      <Chips
        label={t("approve.role")}
        choices={[
          { id: "guest", label: t("role.guest") },
          { id: "owner", label: t("role.owner") },
        ]}
        selected={role}
        onSelect={(r) => setRole(r as Role)}
      />
      <div className="actions">
        <Pressable className="button primary" disabled={busy} onPress={() => void answer(true)}>
          {t("approve.approve")}
        </Pressable>
        <Pressable className="button" disabled={busy} onPress={() => void answer(false)}>
          {t("approve.deny")}
        </Pressable>
      </div>
    </section>
  );
}
