import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Connection } from "../core/connection";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { Settings } from "./Settings";

const ME = { id: "c1", name: "phone", role: "owner" as const, created_at: 1, last_seen_at: null };
const TV = { id: "c2", name: "LG TV", role: "guest" as const, created_at: 2, last_seen_at: null };
const FACT = { id: 7, text: "The cat is called Miso", created_at: 1, run: "r1" };
const CONVERSATION = {
  id: "s1", client: "c1", client_name: "phone", created_at: 1_763_400_000, last_at: 1_763_400_060,
  title: "Dim the lights", runs: 1,
};

let calls: { op: string; args: Record<string, unknown> }[] = [];
let sent: Record<string, unknown>[] = [];

const ANSWERS: Record<string, unknown> = {
  "clients.list": [ME, TV],
  "agent.facts": [FACT],
  "agent.conversations": [CONVERSATION],
};

beforeEach(() => {
  calls = [];
  sent = [];
  // Push needs a secure context, which jsdom is not; any request finds nothing.
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
  useConnectionForTests({
    call: (op: string, args: Record<string, unknown>) => {
      calls.push({ op, args });
      return Promise.resolve(op in ANSWERS ? ANSWERS[op] : op.startsWith("connections.") ? [] : null);
    },
    send: (msg: object) => (sent.push(msg as Record<string, unknown>), true),
  } as unknown as Connection);
  useHub.getState().setLocale("en");
  useHub.getState().setStatus("online");
  useHub.setState({ client: ME, pending: null });
  useAgent.setState({ info: null, session: null, turns: [], busy: false });
  useAgent.getState().disconnected();
  useAgent.getState().connected();
});
afterEach(() => {
  vi.restoreAllMocks();
  useConnectionForTests(null);
});

test("renders before the pairing channel answers, and lists the paired clients", async () => {
  render(<Settings />);
  expect(await screen.findByText(/LG TV/)).toBeTruthy();
});

test("the assistant section shows the model, forgets a fact and lists conversations", async () => {
  render(<Settings />);
  expect(sent).toContainEqual({ type: "channel", channel: "agent" });
  act(() =>
    useAgent.getState().handle({ event: "status", available: true, reason: null, model: "qwen3", session: "s1", runs: [] }),
  );
  expect(await screen.findByText("The cat is called Miso")).toBeTruthy();
  expect(screen.getByText("Model: qwen3")).toBeTruthy();
  expect(screen.getByText("Dim the lights").closest("a")?.getAttribute("href")).toBe("#/settings/conversations/s1");

  await act(async () => {
    fireEvent.click(screen.getByText("Forget"));
  });
  expect(calls).toContainEqual({ op: "agent.forget", args: { id: 7 } });
  expect(screen.queryByText("The cat is called Miso")).toBeNull();
});
