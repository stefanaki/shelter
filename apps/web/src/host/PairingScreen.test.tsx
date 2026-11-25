import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PairingScreen } from "./PairingScreen";

const now = () => Date.now() / 1000;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

function hub(checks: object[]) {
  const posted: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    posted.push({ url, body: JSON.parse(String(init.body)) });
    const body =
      url === "/api/pair"
        ? {
            request_id: "r1",
            secret: "s",
            code: "123456",
            expires_at: now() + 600,
            approve_url: null,
          }
        : (checks.shift() ?? { status: "pending" });
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  return posted;
}

test("shows the code and QR, then finishes when approved", async () => {
  const posted = hub([
    { status: "pending" },
    { status: "approved", client: {} },
  ]);
  const onPaired = vi.fn();
  render(<PairingScreen onPaired={onPaired} />);
  expect(await screen.findByLabelText("pairing code")).toHaveProperty(
    "textContent",
    "123 456",
  );
  expect(
    screen
      .getByRole("img", { name: `${location.origin}/#/approve/123456` })
      .getAttribute("src"),
  ).toMatch(/^data:image\/svg\+xml,/);
  await waitFor(() => expect(onPaired).toHaveBeenCalled(), { timeout: 6000 });
  expect(posted[1]).toEqual({
    url: "/api/pair/check",
    body: { request_id: "r1", secret: "s" },
  });
  expect(localStorage.getItem("shelter.pairing")).toBeNull();
}, 10_000);

test("a denied request offers a new code", async () => {
  hub([{ status: "denied" }]);
  render(<PairingScreen onPaired={() => undefined} />);
  expect(
    await screen.findByText("The request was denied.", {}, { timeout: 3000 }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Get a new code" })).toBeTruthy();
});

test("shows a note above the code", async () => {
  hub([]);
  render(<PairingScreen onPaired={() => undefined} note="Pair first" />);
  expect(await screen.findByText("Pair first")).toBeTruthy();
});
