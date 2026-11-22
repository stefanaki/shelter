// The paired devices, and push notifications on this one.
import { TrashIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import type { ClientOut } from "@shelter/sdk";
import { ConfirmDialog, IconButton, List, ListRow, Section } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Switch } from "@shelter/sdk/ui/switch";
import { useHub } from "../../core/hub";
import { intlTag, type MessageKey } from "../../core/i18n";
import { disablePush, enablePush, pushEnabled, pushSupport, testPush } from "../../core/push";
import { Nothing } from "./List";

export function Devices() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const me = useHub((s) => s.client);
  const waiting = useHub((s) => s.pending?.length ?? 0);
  const [clients, setClients] = useState<ClientOut[] | null>(null);
  // The target stays set while the dialog closes, so its title does not empty mid-fade.
  const [revoking, setRevoking] = useState<ClientOut | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = (target: ClientOut) => {
    setRevoking(target);
    setAsking(true);
  };

  const load = useCallback(async () => {
    try {
      setClients((await useHub.getState().query("clients.list", {})) as ClientOut[]);
    } catch {
      setClients([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, waiting]); // an approval adds a device

  const when = (ts: number | null) =>
    ts
      ? new Intl.DateTimeFormat(intlTag(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(ts * 1000))
      : t("settings.never");

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Section title={t("settings.clients")}>
        {clients?.length === 0 ? <Nothing>{t("settings.noClients")}</Nothing> : null}
        {clients?.length ? (
          <List label={t("settings.clients")}>
            {clients.map((c) => (
              <ListRow
                key={c.id}
                title={c.name}
                meta={`${t(`role.${c.role}` as MessageKey)} · ${c.id === me?.id ? t("settings.thisDevice") : t("settings.lastSeen", { when: when(c.last_seen_at) })}`}
                actions={
                  c.id === me?.id ? null : (
                    <IconButton icon={TrashIcon} label={t("settings.revokeNamed", { name: c.name })} onClick={() => ask(c)} />
                  )
                }
              />
            ))}
          </List>
        ) : null}
      </Section>
      <Notifications />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("settings.revokeTitle", { name: revoking?.name ?? "" })}
        description={t("settings.revokeText")}
        action="clients.revoke"
        args={{ id: revoking?.id ?? "" }}
        confirmText={t("settings.revoke")}
        destructive
        onDone={() => void load()}
      />
    </div>
  );
}

/** Push notifications on this device: a switch and a test. */
function Notifications() {
  const t = useHub((s) => s.t);
  const notify = useHub((s) => s.notify);
  const fail = useHub((s) => s.fail);
  const support = pushSupport();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (support === "ok") pushEnabled().then(setOn, () => setOn(false));
  }, [support]);

  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        await disablePush();
        setOn(false);
      } else if ((await enablePush()) === "denied") {
        notify(t("push.denied"));
      } else {
        setOn(true);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    try {
      await testPush(t("push.testText"));
      notify(t("push.sent"));
    } catch (err) {
      fail(err);
    }
  };

  return (
    <Section title={t("push.title")}>
      {support !== "ok" ? (
        <Nothing>{t(support === "insecure" ? "push.insecure" : "push.unsupported")}</Nothing>
      ) : (
        <List>
          <ListRow
            title={t("push.here")}
            meta={t("push.hint")}
            actions={
              <>
                {on ? (
                  <Button variant="outline" size="sm" onClick={() => void test()}>
                    {t("push.test")}
                  </Button>
                ) : null}
                <Switch checked={!!on} disabled={busy || on === null} aria-label={t("push.here")} onCheckedChange={() => void toggle()} />
              </>
            }
          />
        </List>
      )}
    </Section>
  );
}
