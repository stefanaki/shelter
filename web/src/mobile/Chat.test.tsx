import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AgentEvent, AgentStatus } from "@shelter/sdk";
import type { Connection } from "../core/connection";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { thing } from "../core/testing";
import { Chat, stepLabel } from "./Chat";

let sent: Record<string, unknown>[] = [];

const agent = (event: AgentEvent["event"], extra: Partial<AgentEvent>) =>
  act(() => useAgent.getState().handle({ run: "r1", event, ...extra } as AgentEvent));

const READY: AgentStatus = { event: "status", available: true, reason: null, model: "m", session: "s", runs: [] };

/** The hub answers the channel's opening with this status. */
function status(body: AgentStatus) {
  expect(sent[0]).toEqual({ type: "channel", channel: "agent" });
  act(() => useAgent.getState().handle(body));
}

beforeEach(() => {
  sent = [];
  useConnectionForTests({ send: (msg: object) => (sent.push(msg as Record<string, unknown>), true) } as unknown as Connection);
  useAgent.setState({ info: null, session: null, turns: [], busy: false, readAloud: false });
  useAgent.getState().disconnected();
  useAgent.getState().connected(); // a fresh socket: the channel opens again
  const hub = useHub.getState();
  hub.setLocale("en");
  hub.setStatus("online");
  hub.handle({ type: "sync", connections: [], pages: [], entities: [thing("tapo.strip", { on: true }, { name: "Strip" })] });
});
afterEach(() => {
  vi.restoreAllMocks();
  useConnectionForTests(null);
});

test("ask, watch a step, approve a confirmation, read the reply", () => {
  render(<Chat />);
  status(READY);
  sent = [];
  const input = screen.getByLabelText("Ask Shelter…");
  expect(screen.getByText("Dim the lights")).toBeTruthy(); // a suggestion

  fireEvent.change(input, { target: { value: "dim the strip and reset" } });
  fireEvent.click(screen.getByLabelText("Send"));
  expect(sent[0]).toMatchObject({ channel: "agent", do: "ask", text: "dim the strip and reset", spoken: false });
  expect((input as HTMLInputElement).value).toBe("");
  expect(screen.getByText("Working on it…")).toBeTruthy();
  expect(screen.getByLabelText("Stop")).toBeTruthy();

  agent("started", { request: sent[0]!.request as string });
  agent("step", { call: "c1", operation: "light.set", args: { entity: "tapo.strip", brightness: 25 }, status: "ok" });
  expect(screen.getByText("light.set · Strip · brightness 25")).toBeTruthy();

  agent("confirm", { call: "c2", operation: "k8s.restart", args: { name: "api" }, description: "Restart a deployment" });
  expect(screen.getByText("Restart a deployment")).toBeTruthy();
  fireEvent.click(screen.getByText("Allow"));
  expect(sent[1]).toEqual({ type: "channel", channel: "agent", do: "decide", run: "r1", call: "c2", approve: true });
  expect(screen.queryByText("Allow")).toBeNull();

  agent("show", { entities: ["tapo.strip"] });
  agent("done", { outcome: "ok", answer: "Dimmed the strip." });
  expect(screen.getByText("Dimmed the strip.")).toBeTruthy();
  expect(document.querySelector(`[data-shown] [data-placeholder="tapo.strip"]`)).not.toBeNull(); // the live light card
  expect(screen.getByLabelText("Send")).toBeTruthy();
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
  const reason = { code: "unavailable", message: "the assistant has no model yet: set [llm] model and api_key" };
  status({ ...READY, available: false, reason, model: null, session: null });
  expect(screen.getByText(/isn't available: the assistant has no model yet/)).toBeTruthy();
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull();
});

test("a guest is told the assistant is for owners", () => {
  render(<Chat />);
  const reason = { code: "permission_denied", message: "the assistant is for owners only" };
  status({ ...READY, available: false, reason, model: null, session: null });
  expect(screen.getByText("The assistant is only for the home's owners.")).toBeTruthy();
});

test("a new chat goes out on the channel", () => {
  render(<Chat />);
  const run = {
    id: "r0", session: "s", client: "c", role: "owner" as const, model: "m", started_at: 1, duration: 1,
    outcome: "ok" as const, error: "", spoken: false, request: "earlier", reply: "Earlier.",
    steps: [], shown: [], input_tokens: 0, output_tokens: 0,
  };
  status({ ...READY, runs: [run] });
  expect(screen.getByText("Earlier.")).toBeTruthy();
  fireEvent.click(screen.getByText("New chat"));
  expect(sent[1]).toEqual({ type: "channel", channel: "agent", do: "new" });
  expect(screen.queryByText("Earlier.")).toBeNull();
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
