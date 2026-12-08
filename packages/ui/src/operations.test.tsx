import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { call, operations } from "./operations";
import { entity, fakeHost } from "./testing";
import type { HubOperations } from "./wire.gen";

// The shape `make typegen` writes into a UI package's types.gen.ts.
interface FixtureOperations {
  "test.light.set": {
    args: { on?: boolean | null; brightness?: number | null };
    result: null;
  };
  "test.forecast.hours": {
    args: { count: number };
    result: { temperature: number }[];
  };
}

const fixture = operations<FixtureOperations>();

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("a call goes to the host with its target, op, args and options", async () => {
  const host = fakeHost([entity("test.lamp", "test.light", { on: false })]);
  const done = fixture.call(
    "test.lamp",
    "test.light.set",
    { on: true },
    { confirmed: true },
  );
  expect(host.calls.map((c) => [c.target, c.op, c.args, c.confirmed])).toEqual([
    ["test.lamp", "test.light.set", { on: true }, true],
  ]);
  host.calls[0]!.resolve(null);
  await expect(done).resolves.toBeNull();
});

test("an optimistic patch shows at once and is rolled back, with a notice, if the call fails", async () => {
  const host = fakeHost([entity("test.lamp", "test.light", { on: false })]);
  const done = fixture.call(
    "test.lamp",
    "test.light.set",
    { on: true },
    { optimistic: { entityId: "test.lamp", patch: { on: true } } },
  );
  expect(host.entity("test.lamp").state?.value).toEqual({ on: true });

  host.calls[0]!.reject("the light did not answer");
  await expect(done).rejects.toThrow("the light did not answer");
  expect(host.entity("test.lamp").state?.value).toEqual({ on: false });
  expect(host.notices).toEqual(["Error: the light did not answer"]);
});

test("a typed query outside a component goes to the host and shows no notice", async () => {
  const host = fakeHost();
  const hours = fixture.query("test.forecast", "test.forecast.hours", {
    count: 2,
  });
  expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
    ["test.forecast", "test.forecast.hours", { count: 2 }],
  ]);
  host.calls[0]!.reject("down");
  await expect(hours).rejects.toThrow("down");
  expect(host.notices).toEqual([]);
});

test("a call by a name known at run time takes any operation", async () => {
  const host = fakeHost([], { answer: (target, op) => `${target} ${op}` });
  await expect(call("spotify", "spotify.login", {})).resolves.toBe(
    "spotify spotify.login",
  );
  expect(host.calls).toEqual([]);
});

test("a typed query gives the operation's result", async () => {
  const host = fakeHost();
  function Hours() {
    const { data } = fixture.useQuery("test.forecast", "test.forecast.hours", {
      count: 2,
    });
    return (
      <p>{data ? data.map((hour) => hour.temperature).join(" ") : "loading"}</p>
    );
  }
  render(<Hours />);
  expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
    ["test.forecast", "test.forecast.hours", { count: 2 }],
  ]);
  host.calls[0]!.resolve([{ temperature: 21 }, { temperature: 19 }]);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("21 19")).toBeTruthy();
});

test("a wrong argument, an unknown operation and a wrong use of the result are type errors", () => {
  fakeHost();
  const typeErrors = () => {
    // @ts-expect-error: `on` is a boolean
    void fixture.call("test.lamp", "test.light.set", { on: "yes" });
    // @ts-expect-error: the light has no `colour`
    void fixture.call("test.lamp", "test.light.set", { colour: "red" });
    // @ts-expect-error: `count` is required
    void fixture.call("test.forecast", "test.forecast.hours", {});
    // @ts-expect-error: no such operation in the map
    void fixture.call("test.lamp", "test.light.dim", {});
    void fixture
      .call("test.forecast", "test.forecast.hours", { count: 1 })
      .then((hours) => {
        // @ts-expect-error: the result is a list of hours
        void hours.temperature;
      });
  };
  expect(typeErrors).toBeTypeOf("function");
});

test("the generated map of the hub's operations fits operations()", () => {
  fakeHost();
  const hub = operations<HubOperations>();
  const typeErrors = () => {
    void hub.call("clients", "clients.revoke", { id: "c1" });
    // @ts-expect-error: `id` is required
    void hub.call("clients", "clients.revoke", {});
    void hub.call("connections", "connections.list", {}).then((connections) => {
      void connections[0]?.setup;
    });
    // @ts-expect-error: `connections.list` takes no argument
    void hub.call("connections", "connections.list", { all: true });
  };
  expect(typeErrors).toBeTypeOf("function");
});
