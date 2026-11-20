import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AgentMsg, ServerMessage } from "@shelter/sdk";
import type { Connection } from "../core/connection";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { thing } from "../core/testing";
import { Chat, stepLabel } from "./Chat";

let sent: Record<string, unknown>[] = [];

const agent = (event: AgentMsg["event"], extra: Partial<AgentMsg>) =>
  act(() => useAgent.getState().handle({ type: "agent", run: "r1", event, ...extra } as AgentMsg));

function info(body: Record<string, unknown>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 })),
  );
}

beforeEach(() => {
  sent = [];
  useConnectionForTests({ send: (msg: object) => (sent.push(msg as Record<string, unknown>), true) } as unknown as Connection);
  useAgent.setState({ info: null, turns: [], busy: false, readAloud: false });
  const hub = useHub.getState();
  hub.setLocale("en");
  hub.setStatus("online");
  hub.handle({ type: "snapshot", pages: [], plugins: {}, connections: [], entities: [thing("tapo.strip", { on: true }, { name: "Strip" })] } as ServerMessage);
});
afterEach(() => {
  vi.restoreAllMocks();
  useConnectionForTests(null);
});

test("ask, watch a step, approve a confirmation, read the reply", async () => {
  info({ available: true, reason: null, model: "m", session: "s", runs: [] });
  render(<Chat />);
  const input = await screen.findByLabelText("Ask Shelter…");
  expect(screen.getByText("Dim the lights")).toBeTruthy(); // a suggestion

  fireEvent.change(input, { target: { value: "dim the strip and reset" } });
  fireEvent.click(screen.getByLabelText("Send"));
  expect(sent[0]).toMatchObject({ type: "agent_send", text: "dim the strip and reset", spoken: false, locale: "en" });
  expect((input as HTMLInputElement).value).toBe("");
  expect(screen.getByText("Working on it…")).toBeTruthy();
  expect(screen.getByLabelText("Stop")).toBeTruthy();

  agent("started", { request: sent[0]!.id as string });
  agent("tool", { call: "c1", action: "light.set", args: { entity: "tapo.strip", brightness: 25 }, status: "ok" });
  expect(screen.getByText("light.set · Strip · brightness 25")).toBeTruthy();

  agent("confirm", { call: "c2", action: "k8s.restart", args: { name: "api" }, description: "Restart a deployment" });
  expect(screen.getByText("Restart a deployment")).toBeTruthy();
  fireEvent.click(screen.getByText("Allow"));
  expect(sent[1]).toEqual({ type: "agent_decide", run: "r1", call: "c2", approve: true });
  expect(screen.queryByText("Allow")).toBeNull();

  agent("show", { entities: ["tapo.strip"] });
  agent("done", { outcome: "ok", reply: "Dimmed the strip." });
  expect(screen.getByText("Dimmed the strip.")).toBeTruthy();
  expect(document.querySelector(".chat-shown .card")).not.toBeNull(); // the live light card
  expect(screen.getByLabelText("Send")).toBeTruthy();
});

test("a failed run says why, and stop asks the hub to cancel", async () => {
  info({ available: true, reason: null, model: "m", session: "s", runs: [] });
  render(<Chat />);
  fireEvent.click(await screen.findByText("Show me the cluster"));
  agent("started", { request: sent[0]!.id as string });
  fireEvent.click(screen.getByLabelText("Stop")); // a tap meant for Send: ignored
  expect(sent).toHaveLength(1);
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 1500);
  fireEvent.click(screen.getByLabelText("Stop"));
  expect(sent[1]).toEqual({ type: "agent_cancel", run: "r1" });
  agent("done", { outcome: "error", error: "the model endpoint refused the API key", reply: "" });
  expect(screen.getByText("The assistant couldn't answer: the model endpoint refused the API key")).toBeTruthy();
});

test("without a model the page explains what to set", async () => {
  info({ available: false, reason: "not_configured", model: null, session: null, runs: [] });
  render(<Chat />);
  await waitFor(() => expect(screen.getByText(/has no model yet/)).toBeTruthy());
  expect(screen.queryByLabelText("Ask Shelter…")).toBeNull();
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
