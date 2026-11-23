import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Connection } from "../core/connection";
import { useConnectionForTests, useHub } from "../core/hub";
import { Approve } from "./Approve";

const REQUEST = { code: "123456", name: "LG TV", created_at: 1, expires_at: 2 };
let calls: { op: string; args: Record<string, unknown> }[] = [];

beforeEach(() => {
  calls = [];
  useConnectionForTests({
    call: (op: string, args: Record<string, unknown>) => {
      calls.push({ op, args });
      return Promise.resolve(REQUEST);
    },
  } as unknown as Connection);
  useHub.getState().setLocale("en");
  useHub.setState({
    client: { id: "c1", name: "phone", role: "owner", created_at: 1, last_seen_at: null },
    pending: null,
  });
});
afterEach(() => useConnectionForTests(null));

test("waits for the pending requests, then approves one with the chosen role", async () => {
  const { container } = render(<Approve code="123456" />);
  expect(container.textContent).toBe("");

  useHub.setState({ pending: [REQUEST] });
  fireEvent.click(await screen.findByText("Owner"));
  fireEvent.click(screen.getByText("Approve"));

  await waitFor(() => expect(calls).toEqual([{ op: "pairing.approve", args: { code: "123456", role: "owner" } }]));
  expect(await screen.findByText(/LG TV/)).toBeTruthy();
});

test("a code no longer pending says so", async () => {
  useHub.setState({ pending: [] });
  render(<Approve code="654321" />);
  expect(await screen.findByText("No pending request with this code. It may have expired.")).toBeTruthy();
});

test("denying sends the code", async () => {
  useHub.setState({ pending: [REQUEST] });
  render(<Approve code="123456" />);
  fireEvent.click(screen.getByText("Deny"));
  await waitFor(() => expect(calls).toEqual([{ op: "pairing.deny", args: { code: "123456" } }]));
});
