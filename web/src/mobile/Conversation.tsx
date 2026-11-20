// One past conversation with the assistant, opened from Settings: read it, or delete it.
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
    <a className="conversation-back" href={href({ name: "settings" })}>
      ‹ {t("conversation.back")}
    </a>
  );
  if (load.state !== "ok") {
    return (
      <section className="chat conversation">
        {back}
        <p className="muted">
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
    <section className="chat conversation">
      {back}
      <h1 className="view-title conversation-title">{conversation.title}</h1>
      <p className="muted small">{conversationMeta(conversation, t, intlTag(locale))}</p>
      {runs.map((run) => (
        <Turn key={run.id} turn={fromRun(run)} />
      ))}
      <div className="conversation-delete">
        {confirming ? (
          <div className="chat-confirm" role="alertdialog" aria-label={t("conversation.delete")}>
            <p>{t("conversation.confirmDelete")}</p>
            <div className="actions">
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
