// Owner settings: devices waiting to pair, paired devices, connections, the assistant,
// language.
import { buttonVariants } from "@shelter/sdk/ui/button";
import { useCallback, useEffect, useState } from "react";
import type { ClientOut, ConversationOut, Fact, PendingOut } from "@shelter/sdk";
import { Chips, Pressable, Switch } from "@shelter/sdk";
import { offText } from "../core/agent";
import { useAgent, useHub } from "../core/hub";
import { intlTag, LOCALES, type Locale, type MessageKey } from "../core/i18n";
import { disablePush, enablePush, pushEnabled, pushSupport, testPush } from "../core/push";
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
    <section className="flex flex-col gap-6 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold">
      <h1>{t("settings.title")}</h1>

      <h2>{t("settings.pending")}</h2>
      {pending.length === 0 ? (
        <p className="text-muted-foreground">{t("settings.noPending")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:p-3">
          {pending.map((r) => (
            <li key={r.code}>
              <span>
                {r.name || "—"} <span className="font-mono text-muted-foreground">{r.code}</span>
              </span>
              <a className={buttonVariants({ size: "sm" })} href={href({ name: "approve", code: r.code })}>
                {t("approve.approve")}
              </a>
            </li>
          ))}
        </ul>
      )}

      <h2>{t("settings.clients")}</h2>
      <ul className="flex flex-col divide-y rounded-lg border [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:p-3">
        {clients.map((c) => (
          <li key={c.id}>
            <span>
              {c.name} · {t(`role.${c.role}` as MessageKey)}
              <span className="block text-xs text-muted-foreground">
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
      await testPush(t("push.testText"));
      notify(t("push.sent"));
    } catch (err) {
      fail(err);
    }
  };

  return (
    <>
      <h2>{t("push.title")}</h2>
      {support !== "ok" ? (
        <p className="text-muted-foreground">{t(support === "insecure" ? "push.insecure" : "push.unsupported")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:p-3">
          <li>
            <span>
              {t("push.here")}
              <span className="block text-xs text-muted-foreground">{t("push.hint")}</span>
            </span>
            <span className="flex flex-wrap gap-2">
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
  const online = useHub((s) => s.status === "online");
  const info = useAgent((s) => s.info);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [conversations, setConversations] = useState<ConversationOut[]>([]);

  useEffect(() => {
    if (!online) return;
    const hub = useHub.getState();
    useAgent.getState().open();
    hub.query("agent.facts", {}).then((f) => setFacts(f as Fact[]), () => undefined);
    hub.query("agent.conversations", {}).then((c) => setConversations(c as ConversationOut[]), () => undefined);
  }, [online]);
  if (!info) return null;

  const forget = async (fact: Fact) => {
    try {
      await useHub.getState().call("agent.forget", { id: fact.id });
      setFacts((all) => all.filter((f) => f.id !== fact.id));
    } catch {
      /* the store has told the person */
    }
  };

  return (
    <>
      <h2>{t("settings.agent")}</h2>
      <p className="text-muted-foreground">
        {info.available
          ? t("settings.model", { model: info.model ?? "—" })
          : offText(info, t)}
      </p>

      <h2>{t("settings.facts")}</h2>
      {facts.length === 0 ? (
        <p className="text-muted-foreground">{t("settings.noFacts")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:p-3">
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
        <p className="text-muted-foreground">{t("settings.noConversations")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:p-3">
          {conversations.map((c) => (
            <li key={c.id}>
              <a href={href({ name: "conversation", id: c.id })}>
                <span className="block truncate">{c.title}</span>
                <span className="block text-xs text-muted-foreground">{conversationMeta(c, t, intlTag(locale))}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
