import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AgentConversationDetailOut, AgentRunOut } from "@shelter/sdk/v1";
import { useHub } from "../core/hub";
import { ConversationPage } from "./Conversation";

const run = (id: string, request: string, reply: string, extra: Partial<AgentRunOut> = {}): AgentRunOut => ({
  id, session: "s1", client_id: "c1", role: "owner", model: "m", started_at: 1_763_400_000, duration: 1,
  outcome: "ok", error: "", spoken: false, request, reply, steps: [], shown: [], input_tokens: 0, output_tokens: 0,
  ...extra,
});

const DETAIL: AgentConversationDetailOut = {
  conversation: {
    id: "s1", client_id: "c1", client_name: "Phone", created_at: 1_763_400_000, last_at: 1_763_400_060,
    title: "Is anything broken?", runs: 2,
  },
  runs: [
    run("r1", "Is anything broken?", "Two alerts:\n\n- **KubeProxyDown**\n- TargetDown", {
      steps: [{ call: "c", action: "ui.show", args: {}, status: "ok", error: null, duration: 0.1, result: null }],
    }),
    run("r2", "Thanks", "", { outcome: "error", error: "the model took too long to answer" }),
  ],
};

let requests: { method: string; url: string }[] = [];

function hub(responses: Record<string, () => Response>) {
  requests = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    requests.push({ method, url });
    const respond = responses[`${method} ${url}`];
    return Promise.resolve(respond ? respond() : new Response("{}", { status: 404 }));
  });
}
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  useHub.getState().setLocale("en");
  location.hash = "#/settings/conversations/s1";
});
afterEach(() => vi.restoreAllMocks());

test("a past conversation reads like the chat, and can be deleted after confirming", async () => {
  hub({
    "GET /api/agent/conversations/s1": json(DETAIL),
    "DELETE /api/agent/conversations/s1": json({ deleted: true }),
    "GET /api/agent": json({ available: true, reason: null, model: "m", session: "s2", runs: [] }),
  });
  render(<ConversationPage id="s1" />);
  expect(await screen.findByRole("heading", { name: "Is anything broken?" })).toBeTruthy();
  expect(screen.getByText(/^Phone · .* · 2 requests$/)).toBeTruthy();
  expect(screen.getByText("KubeProxyDown").tagName).toBe("STRONG"); // Markdown rendered
  expect(screen.getByText("ui.show")).toBeTruthy();
  expect(screen.getByText("The assistant couldn't answer: the model took too long to answer")).toBeTruthy();
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull(); // read only

  fireEvent.click(screen.getByText("Delete conversation"));
  expect(screen.getByText("Delete this conversation? This can't be undone.")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  expect(requests.some((r) => r.method === "DELETE")).toBe(false);

  fireEvent.click(screen.getByText("Delete conversation"));
  await act(async () => {
    fireEvent.click(screen.getByText("Delete"));
  });
  await waitFor(() => expect(location.hash).toBe("#/settings"));
  expect(requests).toContainEqual({ method: "DELETE", url: "/api/agent/conversations/s1" });
});

test("a conversation that is gone says so", async () => {
  hub({ "GET /api/agent/conversations/s1": json({ error: { code: "not_found", message: "no" } }, 404) });
  render(<ConversationPage id="s1" />);
  expect(await screen.findByText("This conversation no longer exists.")).toBeTruthy();
  expect(screen.getByText("‹ Settings").getAttribute("href")).toBe("#/settings");
});
