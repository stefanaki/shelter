// One past conversation with the assistant, opened from Settings: read it, or delete it.
import { useEffect, useState } from "react";
import { Pressable } from "@shelter/sdk";
import { fromRun } from "../core/agent";
import type { AgentConversationDetailOut, AgentConversationOut } from "@shelter/sdk/v1";
import { useAgent, useHub } from "../core/hub";
import { ApiFailure, http } from "@shelter/sdk";
import { intlTag, type Translate } from "../core/i18n";
import { href, navigate } from "../core/router";
import { Turn } from "./Chat";

type Load = { state: "loading" } | { state: "missing" } | { state: "failed" } | { state: "ok"; data: AgentConversationDetailOut };

export function ConversationPage({ id }: { id: string }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    http
      .get<AgentConversationDetailOut>(`/api/agent/conversations/${encodeURIComponent(id)}`)
      .then((data) => live && setLoad({ state: "ok", data }))
      .catch((err) => live && setLoad({ state: err instanceof ApiFailure && err.status === 404 ? "missing" : "failed" }));
    return () => {
      live = false;
    };
  }, [id]);

  const remove = async () => {
    setDeleting(true);
    try {
      await http.delete(`/api/agent/conversations/${encodeURIComponent(id)}`);
      // If it was the conversation open in the chat, the chat starts afresh.
      void useAgent.getState().load();
      navigate({ name: "settings" });
    } catch (err) {
      setDeleting(false);
      setConfirming(false);
      useHub.getState().fail(err);
    }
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
export function conversationMeta(c: AgentConversationOut, t: Translate, tag: string): string {
  const when = new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(c.last_at * 1000),
  );
  const count = c.runs === 1 ? t("settings.request") : t("settings.requests", { count: c.runs });
  return `${t("conversation.meta", { device: c.client_name ?? t("settings.removedDevice"), when })} · ${count}`;
}
