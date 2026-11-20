import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Connection } from "../core/connection";
import { useConnectionForTests, useHub } from "../core/hub";
import { Settings } from "./Settings";

const ME = { id: "c1", name: "phone", role: "owner" as const, created_at: 1, last_seen_at: null };
const TV = { id: "c2", name: "LG TV", role: "guest" as const, created_at: 2, last_seen_at: null };

beforeEach(() => {
  // The sections still on v1's REST find nothing.
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
  useConnectionForTests({
    call: (op: string) => Promise.resolve(op === "clients.list" ? [ME, TV] : op.startsWith("connections.") ? [] : null),
  } as unknown as Connection);
  useHub.getState().setLocale("en");
  useHub.setState({ client: ME, pending: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  useConnectionForTests(null);
});

test("renders before the pairing channel answers, and lists the paired clients", async () => {
  render(<Settings />);
  expect(await screen.findByText(/LG TV/)).toBeTruthy();
});
