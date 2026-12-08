import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { useAgent, useConnectionForTests, useHub } from "../../core/hub";
import { connection, synced } from "../../core/testing";
import type { SettingsTab } from "../../core/router";
import { Settings } from "./Settings";

const ME = {
  id: "c1",
  name: "phone",
  role: "owner" as const,
  created_at: 1,
  last_seen_at: null,
};
const TV = {
  id: "c2",
  name: "LG TV",
  role: "guest" as const,
  created_at: 2,
  last_seen_at: null,
};
const KITCHEN = {
  code: "482913",
  name: "Kitchen tablet",
  created_at: 0,
  expires_at: 9e9,
};
const FACT = {
  id: "7",
  text: "The cat is called Miso",
  created_at: 1,
  run: "r1",
};
const CONVERSATION = {
  id: "s1",
  client: "c1",
  client_name: "phone",
  created_at: 1_763_400_000,
  last_at: 1_763_400_060,
  title: "Dim the lights",
  runs: 1,
};

let calls: { target: string; op: string; args: object }[] = [];
let sent: object[] = [];

const ANSWERS: Record<string, unknown> = {
  "clients.list": [ME, TV],
  "agent.facts": [FACT],
  "agent.conversations": [CONVERSATION],
  "pairing.approve": { ...KITCHEN, name: "Kitchen" },
};

beforeEach(() => {
  calls = [];
  sent = [];
  useConnectionForTests({
    call: (target: string, op: string, args: object) => {
      calls.push({ target, op, args });
      return Promise.resolve(
        op in ANSWERS ? ANSWERS[op] : op.startsWith("connections.") ? [] : null,
      );
    },
    send: (message: object) => (sent.push(message), true),
  });
  useHub.getState().setLocale("en");
  useHub.getState().setStatus("online");
  for (const message of synced([], [connection("agent")]))
    useHub.getState().handle(message);
  useHub.setState({ client: ME, pending: [KITCHEN], notices: [] });
  useAgent.getState().disconnected();
  useAgent.getState().connected();
});
afterEach(() => {
  useConnectionForTests(null);
  location.hash = "";
});

const READS = ["agent.facts", "agent.conversations"];
const changes = () =>
  calls.filter(
    (c) =>
      !c.op.endsWith(".list") &&
      !c.op.startsWith("connections.") &&
      !READS.includes(c.op),
  );
const open = (tab: SettingsTab) => render(<Settings tab={tab} />);

test("a tab opens through the route", () => {
  open("connections");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Pairing/ }), {
    button: 0,
  });
  expect(location.hash).toBe("#/settings/pairing");
});

test("a device is removed only after the person confirms", async () => {
  open("devices");
  expect(await screen.findByText("LG TV")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove phone" })).toBeNull(); // this device
  fireEvent.click(screen.getByRole("button", { name: "Remove LG TV" }));
  const ask = await screen.findByRole("alertdialog");
  expect(within(ask).getByText("Remove LG TV?")).toBeTruthy();
  expect(changes()).toEqual([]);
  fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
  await waitFor(() =>
    expect(changes()).toEqual([
      { target: "clients", op: "clients.revoke", args: { id: "c2" } },
    ]),
  );
});

test("a pairing is approved with a role and a name", async () => {
  open("pairing");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Code 482913")).toBeTruthy();
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "Kitchen" },
  });
  fireEvent.click(within(dialog).getByRole("radio", { name: "Owner" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(changes()).toEqual([
      {
        target: "pairing",
        op: "pairing.approve",
        args: { code: "482913", role: "owner", name: "Kitchen" },
      },
    ]),
  );
  await waitFor(() =>
    expect(useHub.getState().notices[0]?.text).toBe(
      "Kitchen is paired as Owner.",
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a pairing approved as it was asked sends no name; one is denied", async () => {
  open("pairing");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Approve",
    }),
  );
  await waitFor(() =>
    expect(changes()).toEqual([
      {
        target: "pairing",
        op: "pairing.approve",
        args: { code: "482913", role: "guest" },
      },
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: "Deny" }));
  await waitFor(() =>
    expect(changes()[1]).toEqual({
      target: "pairing",
      op: "pairing.deny",
      args: { code: "482913" },
    }),
  );
});

test("no pairing waiting says so", () => {
  useHub.setState({ pending: [] });
  open("pairing");
  expect(screen.getByText("No devices are waiting.")).toBeTruthy();
});

test("the assistant tab shows the model, forgets a fact and deletes a conversation after confirming", async () => {
  open("agent");
  expect(sent).toContainEqual({ type: "channel", channel: "agent.chat" });
  act(() =>
    useAgent.getState().handle({
      event: "status",
      available: true,
      reason: null,
      model: "qwen3",
      session: "s1",
      runs: [],
    }),
  );
  expect(await screen.findByText("The cat is called Miso")).toBeTruthy();
  expect(screen.getByText("Model: qwen3")).toBeTruthy();
  expect(
    screen.getByText("Dim the lights").closest("a")?.getAttribute("href"),
  ).toBe("#/chat/s1");

  fireEvent.click(screen.getByRole("button", { name: "Forget" }));
  await waitFor(() =>
    expect(screen.queryByText("The cat is called Miso")).toBeNull(),
  );
  expect(changes()).toEqual([
    { target: "agent", op: "agent.forget", args: { id: "7" } },
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Delete conversation" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: "Delete",
    }),
  );
  await waitFor(() => expect(screen.queryByText("Dim the lights")).toBeNull());
  expect(changes()[1]).toEqual({
    target: "agent",
    op: "agent.delete_conversation",
    args: { id: "s1" },
  });
});

test("the language changes and is remembered on the device", () => {
  open("language");
  fireEvent.click(screen.getByRole("radio", { name: "Ελληνικά" }));
  expect(useHub.getState().locale).toBe("el");
  expect(screen.getByRole("tab", { name: /Γλώσσα/ })).toBeTruthy();
});

test("the assistant tab hides when no agent connection runs", () => {
  for (const message of synced([], [])) useHub.getState().handle(message);
  open("agent");
  expect(screen.queryByRole("tab", { name: /Assistant/ })).toBeNull();
  expect(
    screen.getByRole("tab", { name: /Connections/, selected: true }),
  ).toBeTruthy();
});
