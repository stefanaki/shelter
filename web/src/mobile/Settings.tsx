// Owner settings: devices waiting to pair, paired devices, connections, the assistant,
// language.
import { useCallback, useEffect, useState } from "react";
import type { ClientOut, PendingOut } from "@shelter/sdk";
import type { AgentConversationOut, AgentFactOut, AgentInfoOut } from "@shelter/sdk/v1";
import { Chips, Pressable, Switch } from "@shelter/sdk";
import { useHub } from "../core/hub";
import { http } from "@shelter/sdk";
import { intlTag, LOCALES, type Locale, type MessageKey } from "../core/i18n";
import { disablePush, enablePush, pushEnabled, pushSupport } from "../core/push";
import { href } from "../core/router";
import { Connections } from "./Connections";
import { conversationMeta } from "./Conversation";

const NONE_PENDING: PendingOut[] = [];
const LANGUAGE_NAMES: Record<Locale, string> = { en: "English", el: "Ελληνικά" };

export function Settings() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const me = useHub((s) => s.client);
  const pending = useHub((s) => s.pending) ?? NONE_PENDING;
  const [clients, setClients] = useState<ClientOut[]>([]);

  const loadClients = useCallback(async () => {
    try {
      setClients((await useHub.getState().call("clients.list", {})) as ClientOut[]);
    } catch {
      /* shown as empty */
    }
  }, []);

  useEffect(() => {
    void loadClients();
  }, [loadClients, pending.length]);

  const revoke = async (c: ClientOut) => {
    try {
      await useHub.getState().call("clients.revoke", { id: c.id });
      await loadClients();
    } catch {
      /* the store has told the person */
    }
  };

  const when = (ts: number | null) =>
    ts
      ? new Intl.DateTimeFormat(intlTag(locale), { dateStyle: "medium", timeStyle: "short" }).format(
          new Date(ts * 1000),
        )
      : t("settings.never");

  return (
    <section className="settings">
      <h1>{t("settings.title")}</h1>

      <h2>{t("settings.pending")}</h2>
      {pending.length === 0 ? (
        <p className="muted">{t("settings.noPending")}</p>
      ) : (
        <ul className="list">
          {pending.map((r) => (
            <li key={r.code}>
              <span>
                {r.name || "—"} <span className="mono muted">{r.code}</span>
              </span>
              <a className="button primary" href={href({ name: "approve", code: r.code })}>
                {t("approve.approve")}
              </a>
            </li>
          ))}
        </ul>
      )}

      <h2>{t("settings.clients")}</h2>
      <ul className="list">
        {clients.map((c) => (
          <li key={c.id}>
            <span>
              {c.name} · {t(`role.${c.role}` as MessageKey)}
              <span className="muted small block">
                {c.id === me?.id ? t("settings.thisDevice") : t("settings.lastSeen", { when: when(c.last_seen_at) })}
              </span>
            </span>
            {c.id !== me?.id && (
              <Pressable className="button" onPress={() => void revoke(c)}>
                {t("settings.revoke")}
              </Pressable>
            )}
          </li>
        ))}
      </ul>

      <Notifications />
      <Connections />
      <Assistant />

      <h2>{t("settings.language")}</h2>
      <Chips
        label={t("settings.language")}
        choices={LOCALES.map((l) => ({ id: l, label: LANGUAGE_NAMES[l] }))}
        selected={locale}
        onSelect={(l) => useHub.getState().setLocale(l as Locale, true)}
      />
    </section>
  );
}

/** Push notifications on this device: a switch and a test. */
function Notifications() {
  const t = useHub((s) => s.t);
  const notify = useHub((s) => s.notify);
  const support = pushSupport();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (support === "ok") pushEnabled().then(setOn).catch(() => setOn(false));
  }, [support]);

  const fail = useHub((s) => s.fail);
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
      await http.post("/api/push/test", { message: t("push.testText") });
      notify(t("push.sent"));
    } catch (err) {
      fail(err);
    }
  };

  return (
    <>
      <h2>{t("push.title")}</h2>
      {support !== "ok" ? (
        <p className="muted">{t(support === "insecure" ? "push.insecure" : "push.unsupported")}</p>
      ) : (
        <ul className="list">
          <li>
            <span>
              {t("push.here")}
              <span className="muted small block">{t("push.hint")}</span>
            </span>
            <span className="connection-actions">
              {on && (
                <Pressable className="button" onPress={() => void test()}>
                  {t("push.test")}
                </Pressable>
              )}
              <Switch on={!!on} disabled={busy || on === null} label={t("push.here")} onToggle={() => void toggle()} />
            </span>
          </li>
        </ul>
      )}
    </>
  );
}

/** The assistant: its model, what it was told to remember, and past conversations. */
function Assistant() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const [info, setInfo] = useState<AgentInfoOut | null>(null);
  const [facts, setFacts] = useState<AgentFactOut[]>([]);
  const [conversations, setConversations] = useState<AgentConversationOut[]>([]);

  useEffect(() => {
    http.get<AgentInfoOut>("/api/agent").then(setInfo).catch(() => undefined);
    http.get<AgentFactOut[]>("/api/agent/facts").then(setFacts).catch(() => undefined);
    http.get<AgentConversationOut[]>("/api/agent/conversations").then(setConversations).catch(() => undefined);
  }, []);
  if (!info) return null;

  const forget = async (fact: AgentFactOut) => {
    try {
      await http.delete(`/api/agent/facts/${fact.id}`);
      setFacts((all) => all.filter((f) => f.id !== fact.id));
    } catch (err) {
      useHub.getState().fail(err);
    }
  };

  return (
    <>
      <h2>{t("settings.agent")}</h2>
      <p className="muted">
        {info.available
          ? t("settings.model", { model: info.model ?? "—" })
          : t(`chat.off.${info.reason ?? "disabled"}` as MessageKey)}
      </p>

      <h2>{t("settings.facts")}</h2>
      {facts.length === 0 ? (
        <p className="muted">{t("settings.noFacts")}</p>
      ) : (
        <ul className="list">
          {facts.map((f) => (
            <li key={f.id}>
              <span>{f.text}</span>
              <Pressable className="button" onPress={() => void forget(f)}>
                {t("settings.forget")}
              </Pressable>
            </li>
          ))}
        </ul>
      )}

      <h2>{t("settings.conversations")}</h2>
      {conversations.length === 0 ? (
        <p className="muted">{t("settings.noConversations")}</p>
      ) : (
        <ul className="list conversation-list">
          {conversations.map((c) => (
            <li key={c.id}>
              <a href={href({ name: "conversation", id: c.id })}>
                <span className="conversation-list-title">{c.title}</span>
                <span className="muted small block">{conversationMeta(c, t, intlTag(locale))}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
