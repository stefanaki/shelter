// One past conversation with the assistant, opened from Settings: read it, or delete it.
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Pressable } from "@shelter/sdk";
import { fromRun } from "../core/agent";
import type { ConversationDetailOut, ConversationOut } from "@shelter/sdk";
import { CallFailed } from "../core/connection";
import { useAgent, useHub } from "../core/hub";
import { intlTag, type Translate } from "../core/i18n";
import { href, navigate } from "../core/router";
import { Turn } from "./Chat";

type Load = { state: "loading" } | { state: "missing" } | { state: "failed" } | { state: "ok"; data: ConversationDetailOut };

export function ConversationPage({ id }: { id: string }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const online = useHub((s) => s.status === "online");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!online) return;
    let live = true;
    setLoad({ state: "loading" });
    useHub
      .getState()
      .query("agent.conversation", { id })
      .then((data) => live && setLoad({ state: "ok", data: data as ConversationDetailOut }))
      .catch((err) => live && setLoad({ state: err instanceof CallFailed && err.code === "not_found" ? "missing" : "failed" }));
    return () => {
      live = false;
    };
  }, [id, online]);

  const remove = async () => {
    setDeleting(true);
    try {
      await useHub.getState().call("agent.delete_conversation", { id });
    } catch {
      // `call` told the person why.
      setDeleting(false);
      setConfirming(false);
      return;
    }
    // The chat on this device continued it: start afresh there.
    if (useAgent.getState().session === id) useAgent.getState().newChat();
    navigate({ name: "settings" });
  };

  const back = (
    <a className="flex items-center gap-1 text-sm text-muted-foreground" href={href({ name: "settings" })}>
      <ChevronLeft size="1em" aria-hidden /> {t("conversation.back")}
    </a>
  );
  if (load.state !== "ok") {
    return (
      <section className="flex flex-col gap-4">
        {back}
        <p className="text-muted-foreground">
          {load.state === "loading"
            ? t("conn.connecting")
            : load.state === "missing"
              ? t("conversation.notFound")
              : t("conversation.failed")}
        </p>
      </section>
    );
  }

  const { conversation, runs } = load.data;
  return (
    <section className="flex flex-col gap-4">
      {back}
      <h1 className="text-xl font-semibold">{conversation.title}</h1>
      <p className="text-xs text-muted-foreground">{conversationMeta(conversation, t, intlTag(locale))}</p>
      {runs.map((run) => (
        <Turn key={run.id} turn={fromRun(run)} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {confirming ? (
          <div className="flex flex-col gap-3 rounded-lg border border-warning bg-accent p-4" role="alertdialog" aria-label={t("conversation.delete")}>
            <p>{t("conversation.confirmDelete")}</p>
            <div className="flex flex-wrap gap-2">
              <Pressable className="button danger" disabled={deleting} onPress={() => void remove()}>
                {t("conversation.deleteYes")}
              </Pressable>
              <Pressable className="button" disabled={deleting} onPress={() => setConfirming(false)}>
                {t("conversation.cancel")}
              </Pressable>
            </div>
          </div>
        ) : (
          <Pressable className="button" onPress={() => setConfirming(true)}>
            {t("conversation.delete")}
          </Pressable>
        )}
      </div>
    </section>
  );
}

/** "Phone · 17 Nov, 19:20 · 3 requests" */
export function conversationMeta(c: ConversationOut, t: Translate, tag: string): string {
  const when = new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(c.last_at * 1000),
  );
  const count = c.runs === 1 ? t("settings.request") : t("settings.requests", { count: c.runs });
  return `${t("conversation.meta", { device: c.client_name ?? t("settings.removedDevice"), when })} · ${count}`;
}
