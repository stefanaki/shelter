import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { AgentRunOut, ConversationDetailOut } from "@shelter/sdk";
import { CallFailed, type Connection } from "../core/connection";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { ConversationPage } from "./Conversation";

const run = (id: string, request: string, reply: string, extra: Partial<AgentRunOut> = {}): AgentRunOut => ({
  id, session: "s1", client: "c1", role: "owner", model: "m", started_at: 1_763_400_000, duration: 1,
  outcome: "ok", error: "", spoken: false, request, reply, steps: [], shown: [], input_tokens: 0, output_tokens: 0,
  ...extra,
});

const DETAIL: ConversationDetailOut = {
  conversation: {
    id: "s1", client: "c1", client_name: "Phone", created_at: 1_763_400_000, last_at: 1_763_400_060,
    title: "Is anything broken?", runs: 2,
  },
  runs: [
    run("r1", "Is anything broken?", "Two alerts:\n\n- **KubeProxyDown**\n- TargetDown", {
      steps: [{ call: "c", operation: "show", args: {}, status: "ok", error: null, duration: 0.1, result: null }],
    }),
    run("r2", "Thanks", "", { outcome: "error", error: "the model took too long to answer" }),
  ],
};

let calls: { op: string; args: Record<string, unknown> }[] = [];
let sent: Record<string, unknown>[] = [];

function hub(answers: Record<string, () => unknown>) {
  calls = [];
  sent = [];
  useConnectionForTests({
    call: (op: string, args: Record<string, unknown>) => {
      calls.push({ op, args });
      const answer = answers[op];
      if (!answer) return Promise.reject(new CallFailed({ code: "not_found", message: "no" }));
      try {
        return Promise.resolve(answer());
      } catch (err) {
        return Promise.reject(err as Error);
      }
    },
    send: (msg: object) => (sent.push(msg as Record<string, unknown>), true),
  } as unknown as Connection);
}

beforeEach(() => {
  useHub.getState().setLocale("en");
  useHub.getState().setStatus("online");
  useAgent.setState({ session: null });
  location.hash = "#/settings/conversations/s1";
});
afterEach(() => useConnectionForTests(null));

test("a past conversation reads like the chat, and can be deleted after confirming", async () => {
  hub({ "agent.conversation": () => DETAIL, "agent.delete_conversation": () => null });
  render(<ConversationPage id="s1" />);
  expect(await screen.findByRole("heading", { name: "Is anything broken?" })).toBeTruthy();
  expect(calls[0]).toEqual({ op: "agent.conversation", args: { id: "s1" } });
  expect(screen.getByText(/^Phone · .* · 2 requests$/)).toBeTruthy();
  expect(screen.getByText("KubeProxyDown").tagName).toBe("STRONG"); // Markdown rendered
  expect(screen.getByText("show")).toBeTruthy();
  expect(screen.getByText("The assistant couldn't answer: the model took too long to answer")).toBeTruthy();
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull(); // read only

  fireEvent.click(screen.getByText("Delete conversation"));
  expect(screen.getByText("Delete this conversation? This can't be undone.")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  expect(calls.some((c) => c.op === "agent.delete_conversation")).toBe(false);

  fireEvent.click(screen.getByText("Delete conversation"));
  await act(async () => {
    fireEvent.click(screen.getByText("Delete"));
  });
  await waitFor(() => expect(location.hash).toBe("#/settings"));
  expect(calls).toContainEqual({ op: "agent.delete_conversation", args: { id: "s1" } });
  expect(sent).toEqual([]); // not the chat's conversation on this device
});

test("deleting the chat's own conversation starts a new one", async () => {
  hub({ "agent.conversation": () => DETAIL, "agent.delete_conversation": () => null });
  useAgent.setState({ session: "s1", busy: false });
  render(<ConversationPage id="s1" />);
  fireEvent.click(await screen.findByText("Delete conversation"));
  await act(async () => {
    fireEvent.click(screen.getByText("Delete"));
  });
  await waitFor(() => expect(location.hash).toBe("#/settings"));
  expect(sent).toContainEqual({ type: "channel", channel: "agent", do: "new" });
});

test("a conversation that is gone says so", async () => {
  hub({});
  render(<ConversationPage id="s1" />);
  expect(await screen.findByText("This conversation no longer exists.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings");
});
