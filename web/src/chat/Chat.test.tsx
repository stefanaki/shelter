import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AgentEvent, AgentRunOut, AgentStatus, ConversationDetailOut, ConversationOut } from "@shelter/sdk";
import { CallFailed, stepLabel } from "@shelter/sdk";
import type { Connection } from "../core/connection";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { thing } from "../core/testing";
import { Chat, ChatActions } from "./Chat";

let sent: Record<string, unknown>[] = [];
let calls: { op: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, () => unknown> = {};

const agent = (event: AgentEvent["event"], extra: Partial<AgentEvent>) =>
  act(() => useAgent.getState().handle({ run: "r1", event, ...extra } as AgentEvent));

const READY: AgentStatus = { event: "status", available: true, reason: null, model: "m", session: "s", runs: [] };

const run = (id: string, request: string, reply: string, extra: Partial<AgentRunOut> = {}): AgentRunOut => ({
  id, session: "s1", client: "c1", role: "owner", model: "m", started_at: 1_763_400_000, duration: 1,
  outcome: "ok", error: "", spoken: false, request, reply, steps: [], shown: [], input_tokens: 0, output_tokens: 0,
  ...extra,
});

const CONVERSATION: ConversationOut = {
  id: "s1", client: "c1", client_name: "Phone", created_at: 1_763_400_000, last_at: 1_763_400_060,
  title: "Is anything broken?", runs: 2,
};

/** The hub answers the channel's opening with this status. */
function status(body: AgentStatus) {
  expect(sent[0]).toEqual({ type: "channel", channel: "agent" });
  act(() => useAgent.getState().handle(body));
}

/** Ask through the input, as a person would; returns the request's id. */
function ask(text: string): string {
  fireEvent.change(screen.getByLabelText("Ask Shelter…"), { target: { value: text } });
  fireEvent.click(screen.getByLabelText("Send"));
  const request = sent.at(-1)!.request as string;
  agent("started", { request });
  return request;
}

beforeEach(() => {
  sent = [];
  calls = [];
  answers = {};
  useConnectionForTests({
    send: (msg: object) => (sent.push(msg as Record<string, unknown>), true),
    call: (op: string, args: Record<string, unknown>) => {
      calls.push({ op, args });
      const answer = answers[op];
      return answer ? Promise.resolve(answer()) : Promise.reject(new CallFailed({ code: "not_found", message: op }));
    },
  } as unknown as Connection);
  useAgent.setState({ info: null, session: null, turns: [], busy: false, readAloud: false });
  useAgent.getState().disconnected();
  useAgent.getState().connected(); // a fresh socket: the channel opens again
  const hub = useHub.getState();
  hub.setLocale("en");
  hub.setStatus("online");
  useHub.setState({ client: null });
  hub.handle({ type: "sync", connections: [], pages: [], entities: [thing("tapo.strip", { on: true }, { name: "Strip" })] });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
  vi.restoreAllMocks();
  useConnectionForTests(null);
});

test("a run's events draw its steps collapsed, a shown card and the answer", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<Chat />);
  status(READY);
  sent = [];
  expect(screen.getByText("Dim the lights")).toBeTruthy(); // a suggestion
  ask("dim the strip");
  expect(sent[0]).toMatchObject({ channel: "agent", do: "ask", text: "dim the strip", spoken: false });
  expect((screen.getByLabelText("Ask Shelter…") as HTMLTextAreaElement).value).toBe("");
  expect(screen.getByText("Working on it…")).toBeTruthy();
  expect(screen.getByLabelText("Stop")).toBeTruthy();

  agent("step", { call: "c1", operation: "light.set", args: { entity: "tapo.strip", brightness: 25 }, status: "running" });
  agent("step", { call: "c1", operation: "light.set", args: { entity: "tapo.strip", brightness: 25 }, status: "ok" });
  const step = screen.getByRole("button", { name: "light.set · Strip · brightness 25" });
  expect(step.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Arguments")).toBeNull();
  fireEvent.click(step);
  expect(step.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Arguments")).toBeTruthy();
  expect(screen.getByText(/"brightness": 25/)).toBeTruthy();
  fireEvent.click(step);
  expect(screen.queryByText("Arguments")).toBeNull();

  agent("show", { entities: ["tapo.strip"] });
  agent("text", { text: "Dimmed " });
  agent("text", { text: "the **strip**." });
  expect(screen.getByText("strip").tagName).toBe("STRONG"); // streamed through Markdown
  agent("done", { outcome: "ok", answer: "Dimmed the strip to 25%." });
  expect(screen.getByText("Dimmed the strip to 25%.")).toBeTruthy();
  const shown = document.querySelector("[data-shown]")!;
  expect(shown.querySelector('[data-card="tapo.strip"] [data-placeholder="tapo.strip"]')).not.toBeNull(); // its card, framed
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  });
  expect(writeText).toHaveBeenCalledWith("Dimmed the strip to 25%.");
  expect(screen.getByLabelText("Send")).toBeTruthy();
});

test("a confirmation approved runs the step; one denied says so", () => {
  render(<Chat />);
  status(READY);
  sent = [];
  ask("restart the api");
  agent("confirm", { call: "c2", operation: "k8s.restart", args: { name: "api" }, description: "Restart a deployment" });
  const card = screen.getByRole("alertdialog", { name: "Allow this?" });
  expect(within(card).getByText("Restart a deployment")).toBeTruthy();
  expect(within(card).getByText('k8s.restart {"name":"api"}')).toBeTruthy();
  fireEvent.click(within(card).getByText("Approve"));
  expect(sent[1]).toEqual({ type: "channel", channel: "agent", do: "decide", run: "r1", call: "c2", approve: true });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  agent("step", { call: "c2", operation: "k8s.restart", args: { name: "api" }, status: "ok" });

  agent("confirm", { call: "c3", operation: "k8s.restart", args: { name: "db" }, description: "Restart a deployment" });
  fireEvent.click(screen.getByText("Deny"));
  expect(sent[2]).toEqual({ type: "channel", channel: "agent", do: "decide", run: "r1", call: "c3", approve: false });
  agent("step", { call: "c3", operation: "k8s.restart", args: { name: "db" }, status: "denied" });
  expect(screen.getByText("You didn't allow this.")).toBeTruthy();
  agent("done", { outcome: "ok", answer: "Restarted the api; left the db alone." });
  expect(document.querySelector('[data-step="c2"]')?.getAttribute("data-status")).toBe("ok");
  expect(document.querySelector('[data-step="c3"]')?.getAttribute("data-status")).toBe("denied");
});

test("Enter sends and Shift+Enter breaks the line", () => {
  render(<Chat />);
  status(READY);
  sent = [];
  const input = screen.getByLabelText("Ask Shelter…");
  fireEvent.change(input, { target: { value: "play" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(sent).toHaveLength(0);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(sent[0]).toMatchObject({ do: "ask", text: "play" });
});

test("a failed run says why, and stop asks the hub to cancel", () => {
  render(<Chat />);
  status(READY);
  sent = [];
  fireEvent.click(screen.getByText("Show me the cluster"));
  agent("started", { request: sent[0]!.request as string });
  fireEvent.click(screen.getByLabelText("Stop")); // a tap meant for Send: ignored
  expect(sent).toHaveLength(1);
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 1500);
  fireEvent.click(screen.getByLabelText("Stop"));
  expect(sent[1]).toEqual({ type: "channel", channel: "agent", do: "cancel", run: "r1" });
  agent("done", { outcome: "error", error: "the model endpoint refused the API key", answer: "" });
  expect(screen.getByText("The assistant couldn't answer: the model endpoint refused the API key")).toBeTruthy();
});

test("without a model the page says what the hub said", () => {
  render(<Chat />);
  const reason = { code: "unavailable", message: "the assistant has no model yet: set [llm] model and api_key", issues: [] };
  status({ ...READY, available: false, reason, model: null, session: null });
  expect(screen.getByText(/isn't available: the assistant has no model yet/)).toBeTruthy();
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull();
});

test("a guest is told the assistant is for owners", () => {
  render(<Chat />);
  const reason = { code: "permission_denied", message: "the assistant is for owners only", issues: [] };
  status({ ...READY, available: false, reason, model: null, session: null });
  expect(screen.getByText("The assistant is only for the home's owners.")).toBeTruthy();
});

function owner() {
  useHub.setState({ client: { id: "c1", name: "Phone", role: "owner", created_at: 0, last_seen_at: 0 } });
}

test("the conversation list opens a past one, deletes one and starts a new chat", async () => {
  owner();
  answers = { "agent.conversations": () => [CONVERSATION], "agent.delete_conversation": () => null };
  render(
    <>
      <ChatActions />
      <Chat />
    </>,
  );
  status({ ...READY, runs: [run("r0", "earlier", "Earlier.", { session: "s" })] });
  fireEvent.click(screen.getByLabelText("Conversations"));
  const link = await screen.findByRole("link", { name: /Is anything broken\?/ });
  expect(link.getAttribute("href")).toBe("#/chat/s1");
  expect(within(link).getByText(/^Phone · .* · 2 requests$/)).toBeTruthy();

  fireEvent.click(screen.getByLabelText("Delete conversation"));
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
  });
  expect(calls).toContainEqual({ op: "agent.delete_conversation", args: { id: "s1" } });
  await waitFor(() => expect(screen.queryByRole("link", { name: /Is anything broken\?/ })).toBeNull());

  fireEvent.click(screen.getAllByText("New chat")[0]!);
  expect(sent.at(-1)).toEqual({ type: "channel", channel: "agent", do: "new" });
  expect(useAgent.getState().turns).toEqual([]);
});

test("a past conversation reads like the chat, without the input", async () => {
  owner();
  const detail: ConversationDetailOut = {
    conversation: CONVERSATION,
    runs: [
      run("r1", "Is anything broken?", "Two alerts:\n\n- **KubeProxyDown**\n- TargetDown", {
        steps: [{ call: "c", operation: "show", args: {}, status: "ok", error: null, duration: 0.1, result: "shown" }],
      }),
      run("r2", "Thanks", "", { outcome: "error", error: "the model took too long to answer" }),
    ],
  };
  answers = { "agent.conversation": () => detail };
  render(<Chat conversation="s1" />);
  status(READY);
  expect((await screen.findByText("KubeProxyDown")).tagName).toBe("STRONG");
  expect(calls).toContainEqual({ op: "agent.conversation", args: { id: "s1" } });
  fireEvent.click(screen.getByRole("button", { name: "show" }));
  expect(screen.getByText("shown")).toBeTruthy(); // a saved step keeps its result
  expect(screen.getByText("The assistant couldn't answer: the model took too long to answer")).toBeTruthy();
  expect(screen.getByText(/^A past conversation: Phone ·/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to the chat" }).getAttribute("href")).toBe("#/chat");
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull();
});

test("a past conversation that is gone says so", async () => {
  render(<Chat conversation="gone" />);
  status(READY);
  expect(await screen.findByText("This conversation no longer exists.")).toBeTruthy();
});

test("step labels name the target and skip ids", () => {
  const entities = { "spotify.pc": thing("spotify.pc", {}, { name: "PC" }) };
  expect(stepLabel({ action: "media.play", args: { player: "spotify.pc", item: "spotify.library:x", resume: true } }, entities)).toBe(
    "media.play · PC · resume",
  );
  expect(stepLabel({ action: "media.search", args: { source: "jellyfin.library", query: "1900" } }, entities)).toBe(
    "media.search · jellyfin.library · “1900”",
  );
  expect(stepLabel({ action: "light.set", args: { entity: "x.y", on: false } }, {})).toBe("light.set · x.y · on: off");
});
