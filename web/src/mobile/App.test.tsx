// The phone against the hub's wire: not paired, pairs over HTTP, then connects and shows the
// empty home of a hub without connections.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { startHub } from "../core/hub";
import { MobileApp } from "./App";

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const now = () => Date.now() / 1000;
const OWNER = {
  id: "c1",
  name: "Android phone",
  role: "owner",
  created_at: 1,
  last_seen_at: null,
};

afterEach(() => vi.unstubAllGlobals());

test("an unpaired phone pairs, connects and shows an empty home in the hub's locale", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", (url: string) => {
    const body =
      url === "/api/pair"
        ? {
            request_id: "r1",
            secret: "s",
            code: "123456",
            expires_at: now() + 600,
            approve_url: null,
          }
        : { status: "approved", client: OWNER };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  startHub();
  render(<MobileApp />);

  const first = FakeSocket.all[0]!;
  expect(first.url).toBe(`ws://${location.host}/api/ws`);
  act(() => first.close(4401));
  expect(await screen.findByLabelText("pairing code")).toHaveProperty(
    "textContent",
    "123 456",
  );

  // Approved: the cookie is set and the shell connects again.
  await waitFor(() => expect(FakeSocket.all).toHaveLength(2), {
    timeout: 6000,
  });
  const socket = FakeSocket.all[1]!;
  act(() => {
    socket.open();
    socket.receive({
      type: "hello",
      client: OWNER,
      version: "0.1.0",
      locale: "el",
    });
    socket.receive({ type: "sync", connections: [], entities: [] });
  });

  expect(
    await screen.findByText(
      "Δεν υπάρχουν κάρτες. Επεξεργαστείτε τον πίνακα για να προσθέσετε.",
    ),
  ).toBeTruthy();
  expect(socket.sent).toContainEqual({ type: "channel", channel: "pairing" });
}, 10_000);
