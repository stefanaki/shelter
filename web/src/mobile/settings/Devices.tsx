// The paired devices, and push notifications on this one while a notify connection runs.
import { TrashIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import type { ClientOut } from "@shelter/sdk";
import {
  ConfirmDialog,
  IconButton,
  intlTag,
  List,
  ListRow,
  Section,
} from "@shelter/sdk";
import { adminQuery } from "../../core/admin";
import { useHub } from "../../core/hub";
import { notifyConnection } from "../../core/push";
import { Nothing } from "./List";
import { Notifications } from "./Notifications";

export function Devices() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const me = useHub((s) => s.client);
  const waiting = useHub((s) => s.pending?.length ?? 0);
  const notify = useHub((s) => notifyConnection(s.connections));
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
      setClients(await adminQuery("clients.list", {}));
    } catch {
      setClients([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, waiting]); // an approval adds a device

  const when = (ts: number | null) =>
    ts
      ? new Intl.DateTimeFormat(intlTag(locale), {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(ts * 1000))
      : t("settings.never");

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Section title={t("settings.clients")}>
        {clients?.length === 0 ? (
          <Nothing>{t("settings.noClients")}</Nothing>
        ) : null}
        {clients?.length ? (
          <List label={t("settings.clients")}>
            {clients.map((c) => (
              <ListRow
                key={c.id}
                title={c.name}
                meta={`${t(`role.${c.role}`)} · ${c.id === me?.id ? t("settings.thisDevice") : t("settings.lastSeen", { when: when(c.last_seen_at) })}`}
                actions={
                  c.id === me?.id ? null : (
                    <IconButton
                      icon={TrashIcon}
                      label={t("settings.revokeNamed", { name: c.name })}
                      onClick={() => ask(c)}
                    />
                  )
                }
              />
            ))}
          </List>
        ) : null}
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t("settings.revokeTitle", { name: revoking?.name ?? "" })}
          description={t("settings.revokeText")}
          target="clients"
          op="clients.revoke"
          args={{ id: revoking?.id ?? "" }}
          confirmText={t("settings.revoke")}
          destructive
          onDone={() => void load()}
        />
      </Section>
      {notify ? <Notifications connection={notify} /> : null}
    </div>
  );
}
