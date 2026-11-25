// The assistant: its model, what it was told to remember, and past conversations.
import { TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import {
  ConfirmDialog,
  IconButton,
  intlTag,
  List,
  ListRow,
  LoadingState,
  Section,
} from "@shelter/sdk";
import { agentConnection, offText } from "../../core/agent";
import type { ConversationOut, Fact } from "../../core/agent.gen";
import { agentOperations, conversationMeta } from "../../core/conversations";
import { useAgent, useHub } from "../../core/hub";
import { href } from "../../core/router";
import { Nothing } from "./List";

export function Agent() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const online = useHub((s) => s.status === "online");
  const connection = useHub((s) => agentConnection(s.connections));
  const info = useAgent((s) => s.info);
  const [loadedFacts, setFacts] = useState<Fact[]>([]);
  const [loadedConversations, setConversations] = useState<ConversationOut[]>(
    [],
  );
  // What a stopped agent connection left loaded is no longer there to change.
  const facts = connection === null ? [] : loadedFacts;
  const conversations = connection === null ? [] : loadedConversations;
  // The target stays set while the dialog closes, so its title does not empty mid-fade.
  const [deleting, setDeleting] = useState<ConversationOut | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = (target: ConversationOut) => {
    setDeleting(target);
    setAsking(true);
  };

  useEffect(() => {
    if (!online) return;
    useAgent.getState().open();
    if (connection === null) return;
    agentOperations
      .query(connection, "agent.facts", {})
      .then(setFacts, () => undefined);
    agentOperations
      .query(connection, "agent.conversations", {})
      .then(setConversations, () => undefined);
  }, [online, connection]);
  if (!info) return <LoadingState />;

  const forget = async (fact: Fact) => {
    if (connection === null) return;
    try {
      await agentOperations.call(connection, "agent.forget", { id: fact.id });
      setFacts((all) => all.filter((f) => f.id !== fact.id));
    } catch {
      // The store has told the person.
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Section title={t("settings.agent")}>
        <Nothing>
          {info.available
            ? t("settings.model", { model: info.model ?? "—" })
            : offText(info, t)}
        </Nothing>
      </Section>
      <Section title={t("settings.facts")}>
        {facts.length === 0 ? (
          <Nothing>{t("settings.noFacts")}</Nothing>
        ) : (
          <List label={t("settings.facts")}>
            {facts.map((f) => (
              <ListRow
                key={f.id}
                title={<span className="whitespace-normal">{f.text}</span>}
                actions={
                  <IconButton
                    icon={XIcon}
                    label={t("settings.forget")}
                    onClick={() => void forget(f)}
                  />
                }
              />
            ))}
          </List>
        )}
      </Section>
      <Section title={t("settings.conversations")}>
        {conversations.length === 0 ? (
          <Nothing>{t("settings.noConversations")}</Nothing>
        ) : (
          <List label={t("settings.conversations")}>
            {conversations.map((c) => (
              <ListRow
                key={c.id}
                title={
                  <a
                    className="hover:underline"
                    href={href({ name: "chat", conversation: c.id })}
                  >
                    {c.title}
                  </a>
                }
                meta={conversationMeta(c, t, intlTag(locale))}
                actions={
                  <IconButton
                    icon={TrashIcon}
                    label={t("conversation.delete")}
                    onClick={() => ask(c)}
                  />
                }
              />
            ))}
          </List>
        )}
      </Section>
      {connection === null ? null : (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={deleting?.title ?? ""}
          description={t("conversation.confirmDelete")}
          target={connection}
          op="agent.delete_conversation"
          args={{ id: deleting?.id ?? "" }}
          confirmText={t("conversation.deleteYes")}
          destructive
          onDone={() => {
            const gone = deleting?.id;
            setConversations((all) => all.filter((c) => c.id !== gone));
          }}
        />
      )}
    </div>
  );
}
