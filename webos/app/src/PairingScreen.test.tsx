// Pairing against a fetch double: the hub's /api/pair and /api/pair/check.
import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PairCheckOut, PairStartOut } from "./api.gen";
import { translator } from "./i18n";
import { PairingScreen } from "./PairingScreen";

const t = translator("en");
const REQUEST: PairStartOut = {
  request_id: "r1",
  secret: "s3cret",
  code: "482913",
  expires_at: Date.now() / 1000 + 600,
  approve_url: null,
};

/** The hub: answers a start with `start`, and each check with the next of `checks`. */
function hub(start: () => Response, checks: (() => Response)[]) {
  const fetch = vi.fn((url: string, _init?: RequestInit) => {
    if (url === "/api/pair") return Promise.resolve(start());
    const next = checks.shift();
    return next
      ? Promise.resolve(next())
      : new Promise<Response>(() => undefined);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const ok = (body: PairStartOut | PairCheckOut) => () => Response.json(body);
const body = (call: unknown[] | undefined) =>
  JSON.parse((call?.[1] as RequestInit).body as string) as unknown;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

test("shows the code and its QR, and goes on once an owner approves", async () => {
  const fetch = hub(ok(REQUEST), [
    ok({ status: "pending" }),
    ok({ status: "approved" }),
  ]);
  const onPaired = vi.fn();
  const view = render(<PairingScreen t={t} onPaired={onPaired} />);

  expect(await view.findByText("482 913")).toBeTruthy();
  const qr = view.getByRole("img");
  expect(qr.getAttribute("alt")).toBe(`${location.origin}/#/approve/482913`);
  expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/);
  expect(body(fetch.mock.calls[0])).toEqual({ name: "TV app" });

  await vi.waitFor(() => expect(onPaired).toHaveBeenCalledTimes(1), {
    timeout: 4000,
  });
  expect(body(fetch.mock.calls[1])).toEqual({
    request_id: "r1",
    secret: "s3cret",
  });
  expect(localStorage.getItem("shelter.pairing")).toBeNull();
});

test("the owner's link is the hub's public one when it has one", async () => {
  hub(
    ok({ ...REQUEST, approve_url: "https://hub.example/#/approve/482913" }),
    [],
  );
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect((await view.findByRole("img")).getAttribute("alt")).toBe(
    "https://hub.example/#/approve/482913",
  );
});

test("a request from before a reload is shown again, not made again", async () => {
  localStorage.setItem("shelter.pairing", JSON.stringify(REQUEST));
  const fetch = hub(ok({ ...REQUEST, code: "000000" }), []);
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect(await view.findByText("482 913")).toBeTruthy();
  expect(fetch.mock.calls.some(([url]) => url === "/api/pair")).toBe(false);
});

test("a denied request offers a new code", async () => {
  const fetch = hub(ok(REQUEST), [ok({ status: "denied" })]);
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect(await view.findByText("The request was denied.")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Get a new code" }));

  expect(await view.findByText("482 913")).toBeTruthy();
  expect(fetch.mock.calls.filter(([url]) => url === "/api/pair")).toHaveLength(
    2,
  );
});

test("a request the hub forgot has expired", async () => {
  hub(ok(REQUEST), [
    () => Response.json({ detail: "no request" }, { status: 404 }),
  ]);
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect(await view.findByText("The code expired.")).toBeTruthy();
});

test("a hub that refuses the request says why in its own words", async () => {
  hub(
    () =>
      Response.json({ detail: "Too many pairing requests" }, { status: 429 }),
    [],
  );
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect(await view.findByText("Too many pairing requests")).toBeTruthy();
});

test("an unreachable hub says why", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.reject(new TypeError("Failed to fetch")),
  );
  const view = render(<PairingScreen t={t} onPaired={() => undefined} />);

  expect(
    await view.findByText("Can't reach the hub: Failed to fetch"),
  ).toBeTruthy();
});
