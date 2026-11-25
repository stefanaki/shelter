// Past conversations with the assistant (docs/ui.md §9): open one, delete one, or start a
// new chat. The chat's left panel from `md`, a Sheet on the phone. Owners only, as the
// `agent.*` queries are.
import { ConfirmDialog, IconButton, intlTag, operations, ScrollRegion } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { NotePencilIcon, TrashIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { AgentOperations, ConversationOut } from "../core/agent.gen";
import { useAgent, useHub } from "../core/hub";
import type { Translate } from "../core/i18n";
import { href, navigate } from "../core/router";

const agent = operations<AgentOperations>();

/** The conversations, fetched again when this client's conversation moves on. */
function useConversations(): [ConversationOut[], (gone: string) => void] {
  const online = useHub((s) => s.status === "online");
  const connection = useAgent((s) => s.connection);
  const session = useAgent((s) => s.session);
  const finished = useAgent((s) => s.turns.filter((t) => t.outcome !== null).length);
  const [list, setList] = useState<ConversationOut[]>([]);
  useEffect(() => {
    if (!online || connection === null) return;
    let live = true;
    agent.query(connection, "agent.conversations", {}).then(
      (c) => live && setList(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [online, connection, session, finished]);
  return [list, (gone) => setList((all) => all.filter((c) => c.id !== gone))];
}

/** Start a new chat and show it. */
export function newChat(): void {
  const hub = useHub.getState();
  if (!useAgent.getState().newChat()) hub.notify(hub.t("error.offline"));
  else navigate({ name: "chat" });
}

export function ConversationList({ open, onPick }: { open: string | null; onPick?(): void }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const busy = useAgent((s) => s.busy);
  const connection = useAgent((s) => s.connection);
  const [conversations, gone] = useConversations();
  // The target stays set while the dialog closes, so its title does not empty mid-fade.
  const [deleting, setDeleting] = useState<ConversationOut | null>(null);
  const [asking, setAsking] = useState(false);

  const deleted = () => {
    const id = deleting?.id;
    if (!id) return;
    gone(id);
    // This device was continuing it: start afresh.
    if (useAgent.getState().session === id) useAgent.getState().newChat();
    if (open === id) navigate({ name: "chat" });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Button
        variant="outline"
        className="justify-start"
        disabled={busy}
        onClick={() => {
          newChat();
          onPick?.();
        }}
      >
        <NotePencilIcon aria-hidden /> {t("chat.new")}
      </Button>
      {conversations.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted-foreground">{t("settings.noConversations")}</p>
      ) : (
        <ScrollRegion className="flex-1" data-scroll="conversations">
          <ul className="flex flex-col gap-0.5" aria-label={t("chat.conversations")}>
            {conversations.map((c) => (
              <li key={c.id} className="group flex min-w-0 items-center gap-1 rounded-md hover:bg-accent data-[open=true]:bg-accent" data-open={open === c.id}>
                <a
                  href={href({ name: "chat", conversation: c.id })}
                  onClick={onPick}
                  aria-current={open === c.id ? "page" : undefined}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate text-sm">{c.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{conversationMeta(c, t, intlTag(locale))}</span>
                </a>
                <IconButton
                  icon={TrashIcon}
                  size="sm"
                  label={t("conversation.delete")}
                  className="shrink-0"
                  onClick={() => {
                    setDeleting(c);
                    setAsking(true);
                  }}
                />
              </li>
            ))}
          </ul>
        </ScrollRegion>
      )}
      {connection !== null && (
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
          onDone={deleted}
        />
      )}
    </div>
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
