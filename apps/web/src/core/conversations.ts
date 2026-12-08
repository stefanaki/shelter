import { operations } from "@shelter/sdk";
import type { AgentOperations, ConversationOut } from "./agent.gen";
import type { Translate } from "./i18n";

export const agentOperations = operations<AgentOperations>();

export function conversationMeta(
  c: ConversationOut,
  t: Translate,
  tag: string,
): string {
  const when = new Intl.DateTimeFormat(tag, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(c.last_at * 1000));
  const count =
    c.runs === 1
      ? t("settings.request")
      : t("settings.requests", { count: c.runs });
  return `${t("conversation.meta", { device: c.client_name ?? t("settings.removedDevice"), when })} · ${count}`;
}
