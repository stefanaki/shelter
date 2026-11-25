// The assistant (docs/ui.md §9): the conversation as AI Elements draw it, driven by the events
// of the agent connection's `chat` channel, with past conversations beside it. The view fills
// the main column; the conversation scrolls on its own and the input stays below it.
import {
  CallFailed,
  IconButton,
  intlTag,
  LoadingState,
  MD_UP,
  useMediaQuery,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@shelter/sdk/ui/sheet";
import {
  ChatCircleIcon,
  ClockCounterClockwiseIcon,
  NotePencilIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { offText } from "../core/agent";
import type { ConversationDetailOut } from "../core/agent.gen";
import { agentOperations, conversationMeta } from "../core/conversations";
import { useAgent, useHub } from "../core/hub";
import type { MessageKey } from "../core/i18n";
import { href } from "../core/router";
import { stopSpeaking } from "../core/speech";
import { fromRun } from "../core/turns";
import { Composer } from "./Composer";
import { ConversationList, newChat } from "./Conversations";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "./elements/conversation";
import { Suggestion, Suggestions } from "./elements/suggestion";
import { Run } from "./Run";

const TRY: MessageKey[] = ["chat.try.lights", "chat.try.play", "chat.try.show"];
// The run list keeps to a reading width, with the page's padding (docs/ui.md §4).
const CONTENT = "mx-auto w-full min-w-0 max-w-3xl md:p-6";

/** The live chat, or the past conversation `conversation` names. */
export function Chat({ conversation }: { conversation?: string }) {
  const t = useHub((s) => s.t);
  const online = useHub((s) => s.status === "online");
  const owner = useHub((s) => s.client?.role === "owner");
  const wide = useMediaQuery(MD_UP);
  const session = useAgent((s) => s.session);
  const known = useAgent((s) => s.info !== null);
  const running = useAgent((s) => s.connection !== null);
  // Until the status names this client's conversation, an id may be the live one. With no
  // agent connection, the live view says the assistant is off. Past conversations are an
  // owner's: a guest gets the live chat.
  const past =
    owner && running && known && conversation && conversation !== session
      ? conversation
      : null;

  useEffect(() => {
    if (online) useAgent.getState().open();
  }, [online]);
  useEffect(() => () => stopSpeaking(), []);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {owner && wide && (
        <aside
          className="flex w-64 shrink-0 flex-col border-r p-3"
          aria-label={t("chat.conversations")}
        >
          <ConversationList open={past ?? session} />
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {past ? <Past id={past} /> : <Live />}
      </div>
    </div>
  );
}

function Live() {
  const t = useHub((s) => s.t);
  const info = useAgent((s) => s.info);
  const turns = useAgent((s) => s.turns);
  if (!info) return <LoadingState />;
  if (!info.available)
    return <ConversationEmptyState title={offText(info, t)} />;
  const pick = (text: string) => {
    if (!useAgent.getState().send(text))
      useHub.getState().notify(t("error.offline"));
  };
  return (
    <>
      <Conversation data-scroll="chat">
        <ConversationContent className={CONTENT}>
          {turns.length === 0 ? (
            <ConversationEmptyState
              icon={<ChatCircleIcon className="size-6" aria-hidden />}
              title={t("chat.empty")}
              description={t("chat.hint")}
            >
              <Suggestions className="justify-center">
                {TRY.map((key) => (
                  <Suggestion key={key} suggestion={t(key)} onClick={pick} />
                ))}
              </Suggestions>
            </ConversationEmptyState>
          ) : (
            turns.map((turn) => <Run key={turn.key} turn={turn} />)
          )}
        </ConversationContent>
        <ConversationScrollButton label={t("chat.latest")} />
      </Conversation>
      <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4 md:px-6">
        <Composer />
      </div>
    </>
  );
}

type Load =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "failed" }
  | { state: "ok"; data: ConversationDetailOut };

/** A past conversation, read only. */
function Past({ id }: { id: string }) {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const online = useHub((s) => s.status === "online");
  const connection = useAgent((s) => s.connection);
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    if (!online || connection === null) return;
    let live = true;
    setLoad({ state: "loading" });
    agentOperations
      .query(connection, "agent.conversation", { id })
      .then((data) => live && setLoad({ state: "ok", data }))
      .catch(
        (err: unknown) =>
          live &&
          setLoad({
            state:
              err instanceof CallFailed && err.code === "not_found"
                ? "missing"
                : "failed",
          }),
      );
    return () => {
      live = false;
    };
  }, [id, online, connection]);

  const back = (
    <Button asChild variant="secondary">
      <a href={href({ name: "chat" })}>{t("chat.current")}</a>
    </Button>
  );
  if (load.state === "loading") return <LoadingState />;
  if (load.state !== "ok") {
    return (
      <ConversationEmptyState
        title={t(
          load.state === "missing"
            ? "conversation.notFound"
            : "conversation.failed",
        )}
      >
        {back}
      </ConversationEmptyState>
    );
  }
  const { conversation, runs } = load.data;
  return (
    <>
      <Conversation data-scroll="chat">
        <ConversationContent className={CONTENT}>
          {runs.map((run) => (
            <Run key={run.id} turn={fromRun(run)} />
          ))}
        </ConversationContent>
        <ConversationScrollButton label={t("chat.latest")} />
      </Conversation>
      <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 md:px-6">
        <p className="min-w-0 text-sm text-muted-foreground">
          {t("chat.past", {
            meta: conversationMeta(conversation, t, intlTag(locale)),
          })}
        </p>
        {back}
      </div>
    </>
  );
}

/** The header's buttons on the phone: the conversations in a Sheet, and a new chat. From
 * `md` the chat's own panel holds both. */
export function ChatActions({ conversation }: { conversation?: string }) {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const wide = useMediaQuery(MD_UP);
  const busy = useAgent((s) => s.busy);
  const session = useAgent((s) => s.session);
  const [open, setOpen] = useState(false);
  if (!owner || wide) return null;
  return (
    <>
      <IconButton
        icon={NotePencilIcon}
        label={t("chat.new")}
        disabled={busy}
        onClick={newChat}
      />
      <IconButton
        icon={ClockCounterClockwiseIcon}
        label={t("chat.conversations")}
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="flex flex-col">
          <SheetHeader>
            <SheetTitle>{t("chat.conversations")}</SheetTitle>
          </SheetHeader>
          <ConversationList
            open={conversation ?? session}
            onPick={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}
