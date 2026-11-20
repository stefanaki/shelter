// The page a pairing QR code opens: an owner approves (or denies) a new device.
import { useEffect, useState } from "react";
import type { PairRequestOut } from "@shelter/sdk";
import { Chips, Pressable } from "@shelter/sdk";
import { refreshPending, useHub } from "../core/hub";
import { http } from "@shelter/sdk";
import type { MessageKey } from "../core/i18n";
import { href } from "../core/router";

type Role = "owner" | "guest";
type Outcome = { kind: "approved"; name: string; role: Role } | { kind: "denied" } | null;

export function Approve({ code }: { code: string }) {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const pending = useHub((s) => s.pending);
  const [loaded, setLoaded] = useState(false);
  const [role, setRole] = useState<Role>("guest");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (owner) void refreshPending().finally(() => setLoaded(true));
  }, [owner]);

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

  const req = pending.find((r) => r.code === code);
  if (!req) {
    return loaded ? (
      <section className="panel center">
        <p>{t("approve.notFound")}</p>
        {back}
      </section>
    ) : null;
  }

  const answer = async (approve: boolean) => {
    setBusy(true);
    try {
      if (approve) {
        const r = await http.post<PairRequestOut>("/api/pair/approve", { code, role });
        setOutcome({ kind: "approved", name: r.name, role });
      } else {
        await http.post<PairRequestOut>("/api/pair/deny", { code });
        setOutcome({ kind: "denied" });
      }
      void refreshPending();
    } catch (err) {
      useHub.getState().fail(err);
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
