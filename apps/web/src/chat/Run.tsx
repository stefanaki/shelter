import { Markdown, plainText, stepLabel } from "@shelter/sdk";
import { CopyIcon, SpeakerHighIcon } from "@phosphor-icons/react";
import { memo, useState } from "react";
import type { ChatStep, ChatTurn, Confirm } from "../core/turns";
import { useAgent, useHub } from "../core/hub";
import type { Translate } from "../core/i18n";
import { speak } from "../core/speech";
import { CardFrame, cardBox } from "../host/CardFrame";
import { useEntityEntry } from "../host/loader";
import { defaultSize } from "../host/Slot";
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
} from "./elements/confirmation";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
} from "./elements/message";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "./elements/tool";

// Memoized: the agent store keeps unchanged turns, so a streamed token re-renders one run.
export const Run = memo(function Run({ turn }: { turn: ChatTurn }) {
  const t = useHub((s) => s.t);
  const running = turn.outcome === null;
  const problem = problemText(turn, t);
  return (
    <article className="flex min-w-0 flex-col gap-4" data-run={turn.key}>
      <Message from="user" className="md:max-w-prose">
        <MessageContent className="whitespace-pre-wrap wrap-break-word">
          {turn.request}
        </MessageContent>
      </Message>
      <Message from="assistant" aria-busy={running}>
        <MessageContent className="w-full wrap-break-word">
          {turn.steps.length > 0 && (
            <div className="flex flex-col gap-1">
              {turn.steps.map((step) => (
                <Step key={step.call} step={step} />
              ))}
            </div>
          )}
          {turn.confirm && (
            <Confirmation
              aria-label={t("chat.confirm")}
              className="border-warning"
            >
              <ConfirmationTitle className="flex flex-col gap-1">
                <p className="text-foreground">{turn.confirm.description}</p>
                <p className="break-all font-mono text-xs">
                  {summary(turn.confirm)}
                </p>
              </ConfirmationTitle>
              <ConfirmationActions>
                <ConfirmationAction
                  variant="outline"
                  onClick={() => useAgent.getState().decide(false)}
                >
                  {t("chat.deny")}
                </ConfirmationAction>
                <ConfirmationAction
                  onClick={() => useAgent.getState().decide(true)}
                >
                  {t("chat.allow")}
                </ConfirmationAction>
              </ConfirmationActions>
            </Confirmation>
          )}
          {turn.shown.map((shown, i) => (
            <div key={i} className="flex min-w-0 flex-wrap gap-4" data-shown>
              {shown.entities.map((id) => (
                <ShownCard key={id} id={id} />
              ))}
            </div>
          ))}
          {turn.text && <Markdown source={turn.text} />}
          {running && !turn.confirm && !turn.text && (
            <p className="animate-pulse text-muted-foreground" role="status">
              {t("chat.working")}
            </p>
          )}
          {problem && <p className="text-destructive">{problem}</p>}
        </MessageContent>
        {!running && turn.text && <Actions text={turn.text} />}
      </Message>
    </article>
  );
});

function problemText(turn: ChatTurn, t: Translate): string | null {
  switch (turn.outcome) {
    case "limit":
      return t("chat.limit");
    case "cancelled":
      return t("chat.stopped");
    case "error":
      return turn.error === "offline"
        ? t("error.offline")
        : t("chat.failed", { message: turn.error ?? "" });
    default:
      return null;
  }
}

const CHAT_STEP_OPTIONS = {
  hide: ["item", "node", "cursor"],
  quote: ["query", "fact"],
} as const;

function Step({ step }: { step: ChatStep }) {
  const t = useHub((s) => s.t);
  // Re-renders only when the label changes.
  const label = useHub((s) => stepLabel(step, s.entities, CHAT_STEP_OPTIONS));
  return (
    <Tool data-step={step.call} data-status={step.status}>
      <ToolHeader state={step.status} title={label} />
      {step.status === "denied" && (
        <p className="pl-6 text-xs text-muted-foreground">{t("chat.denied")}</p>
      )}
      {step.status === "failed" && step.error && (
        <p className="wrap-break-word pl-6 text-xs text-muted-foreground">
          {step.error}
        </p>
      )}
      <ToolContent>
        <ToolInput label={t("chat.args")} input={step.args} />
        {step.result && (
          <ToolOutput label={t("chat.result")} output={step.result} />
        )}
      </ToolContent>
    </Tool>
  );
}

/** An entity `show` put in the answer: its card in the shell's frame, at the type's default
 * width (narrowed to the message on a phone) and no taller than what it shows, at most its
 * cells' height, past which its body scrolls; an entry that fills its space (`fill`, a
 * camera) takes its cells' height. An answer is not a grid: a short card leaves
 * no hole there, so it need not hold its cells' height as the dashboard's cards do (U26). */
function ShownCard({ id }: { id: string }) {
  const entity = useHub((s) => s.entities[id]);
  const found = useEntityEntry(entity);
  const [content, setContent] = useState<number | null>(null);
  if (!entity) return null;
  const entry = found.status === "ready" ? found.entry : null;
  const size = defaultSize(entry);
  const box = cardBox(size);
  // A picture has no height of its own: measured, it would shrink to a strip.
  const fills = entry?.fill === true;
  return (
    <div
      className="max-w-full"
      data-shown-card={id}
      style={{
        width: box.width,
        maxHeight: box.height,
        height: fills ? box.height : (content ?? box.height),
      }}
    >
      <CardFrame
        entity={entity}
        size={size}
        onMeasure={fills ? undefined : setContent}
      />
    </div>
  );
}

function Actions({ text }: { text: string }) {
  const t = useHub((s) => s.t);
  const copy = () => {
    const notify = useHub.getState().notify;
    navigator.clipboard.writeText(text).then(
      () => notify(t("chat.copied")),
      () => notify(t("chat.copyFailed")),
    );
  };
  return (
    <MessageActions className="opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
      {/* The clipboard needs a secure page: a hub on plain http in the LAN has none. */}
      {navigator.clipboard && (
        <MessageAction tooltip={t("chat.copy")} onClick={copy}>
          <CopyIcon />
        </MessageAction>
      )}
      <MessageAction
        tooltip={t("chat.aloud")}
        onClick={() => speak(plainText(text), useHub.getState().locale)}
      >
        <SpeakerHighIcon />
      </MessageAction>
    </MessageActions>
  );
}

function summary({ op, target, args }: Confirm): string {
  const parts = [op];
  if (target !== null) parts.push(target);
  if (Object.keys(args).length) parts.push(JSON.stringify(args));
  return parts.join(" ");
}
