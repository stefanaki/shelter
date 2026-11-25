// The fake hub's agent connection: its `chat` channel's status and its history operations,
// which are for owners.
import type { AgentStatus, ConversationOut, Fact } from "../src/core/agent.gen";
import type { JsonValue, Role } from "../sdk/src/wire.gen";
import type { Answer } from "./admin";
import { NOW } from "./admin";

export const AGENT_STATUS: AgentStatus = { event: "status", available: true, reason: null, model: "qwen3:14b", session: null, runs: [] };

const FACTS: Fact[] = [{ id: "1", text: "The cat is called Miso and must not be let onto the balcony at night", created_at: NOW - 86400, run: null }];
const CONVERSATIONS: ConversationOut[] = [
  { id: "s1", client: "c1", client_name: "Test device", created_at: NOW - 7200, last_at: NOW - 7000, title: "Dim the lights for a film", runs: 2 },
];

/** The answer to a history operation on the agent connection; null for any other operation. */
export function answerAgent(op: string, role: Role): Answer | null {
  const results: Record<string, JsonValue> = { "agent.facts": FACTS, "agent.conversations": CONVERSATIONS };
  const result = results[op];
  if (result === undefined) return null;
  if (role !== "owner") return { error: { code: "permission_denied", message: `${op} is for owners`, issues: [] } };
  return { result };
}
