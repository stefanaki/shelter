import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLOSED,
  host,
  hub,
  navigate,
  route,
  NOW_S,
  ONLINE,
  settle,
  show,
} from "./pairing.fixtures";
import type { Status } from "./types.gen";

const WAITING: Status = { ...ONLINE, restart_required: true };
const OFFLINE: Status = {
  ...ONLINE,
  online: false,
  problem: "Zigbee2MQTT is offline",
};

const card = (name: string) => screen.getByRole("region", { name });
const restarts = () => hub.log.filter((c) => c.op === "zigbee.restart");

function holdRestart() {
  const held = {
    end: (_: null) => undefined as void,
    fail: (_: Error) => undefined as void,
  };
  hub.then = (op) =>
    op === "zigbee.restart"
      ? new Promise((resolve, reject) => {
          held.end = resolve;
          held.fail = reject;
        })
      : null;
  return held;
}

async function confirmRestart(
  from = "Zigbee2MQTT waits for a restart",
  button = "Restart",
) {
  fireEvent.click(within(card(from)).getByRole("button", { name: button }));
  const dialog = screen.getByRole("alertdialog", {
    name: "Restart Zigbee2MQTT?",
  });
  expect(dialog.textContent).toContain(
    "Every Zigbee device is out of reach until Zigbee2MQTT is back",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Restart" }));
  await settle();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the restart card", () => {
  it("shows only while a change waits for a restart, and only to an owner", async () => {
    show(CLOSED);
    await settle();
    expect(screen.queryByRole("region", { name: /restart/i })).toBeNull();

    show(CLOSED, { status: WAITING, role: "guest" });
    await settle();
    expect(screen.queryByRole("region", { name: /restart/i })).toBeNull();
  });

  it("says what waits and what a restart does", async () => {
    show(CLOSED, { status: WAITING });
    await settle();

    const waiting = card("Zigbee2MQTT waits for a restart");
    expect(waiting.textContent).toContain(
      "such as a device's throttle, debounce or disabled setting",
    );
    expect(waiting.textContent).toContain(
      "Every device is out of reach until Zigbee2MQTT is back",
    );
  });

  it("restarts once confirmed, shows how long it runs, and then that Zigbee2MQTT is back", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_S * 1000);
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();

    await confirmRestart();

    expect(restarts()).toMatchObject([
      { target: "zigbee", args: {}, confirmed: true },
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const running = card("Restarting Zigbee2MQTT…");
    // Restart has gone with its card's state: the heading keeps the focus.
    expect(document.activeElement).toBe(
      within(running).getByRole("heading", { name: "Restarting Zigbee2MQTT…" }),
    );
    expect(running.textContent).toContain("0:00 of up to 1:30");
    expect(running.textContent).toContain("Devices are out of reach");
    expect(within(running).queryByRole("button")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(12_500));
    expect(running.textContent).toContain("0:12 of up to 1:30");
    expect(
      Number(
        within(running).getByRole("progressbar").getAttribute("aria-valuenow"),
      ),
    ).toBeCloseTo((12 / 90) * 100, 1);

    hub.status = ONLINE;
    await act(async () => held.end(null));
    const back = card("Zigbee2MQTT is back");
    expect(within(back).getByRole("status").textContent).toBe(
      "Zigbee2MQTT is back",
    );
    fireEvent.click(within(back).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region", { name: /restart|back/i })).toBeNull();
    // The focus moves on to what followed the card.
    expect(document.activeElement).toBe(
      within(
        screen.getByRole("radiogroup", { name: "Join through" }),
      ).getByRole("radio", { name: "Every router" }),
    );
  });

  it("shows a restart that went through as running until a status read after it says how it is", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();
    let answer: (status: Status) => void = () => undefined;
    hub.status = new Promise((resolve) => {
      answer = resolve;
    });

    await act(async () => held.end(null));

    // The status in hand was read before the restart ended, and still says a change waits.
    expect(card("Restarting Zigbee2MQTT…")).toBeTruthy();
    expect(
      screen.queryByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
    ).toBeNull();
    await act(async () => answer(ONLINE));
    expect(card("Zigbee2MQTT is back")).toBeTruthy();
  });

  it("says Zigbee2MQTT did not restart when it is not online after a restart that went through", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();
    hub.status = OFFLINE;

    await act(async () => held.end(null));

    const failed = card("Zigbee2MQTT did not restart");
    expect(failed.textContent).toContain(
      "Zigbee2MQTT is not online, and restarts only while it is.",
    );
    expect(
      screen.queryByRole("region", { name: "Zigbee2MQTT is back" }),
    ).toBeNull();
  });

  it("trusts only a status read after the restart ended: a change that still waits shows again", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();

    await act(async () => held.end(null));

    expect(card("Zigbee2MQTT waits for a restart")).toBeTruthy();
    expect(
      screen.queryByRole("region", { name: "Zigbee2MQTT is back" }),
    ).toBeNull();
  });

  it("says why Zigbee2MQTT did not come back, and restarts it again once confirmed", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();

    await act(async () =>
      held.fail(new Error("Zigbee2MQTT did not come back within 90 s")),
    );

    const failed = card("Zigbee2MQTT did not restart");
    expect(failed.textContent).toContain(
      "Zigbee2MQTT did not come back within 90 s",
    );
    // The card says why; the host says nothing more of it.
    expect(host.notices).toEqual([]);
    await confirmRestart("Zigbee2MQTT did not restart", "Retry");
    expect(restarts()).toHaveLength(2);
  });

  it("takes no restart while Zigbee2MQTT is not online, and says how to start it", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();
    hub.status = { ...OFFLINE, restart_required: true };

    await act(async () =>
      held.fail(new Error("Zigbee2MQTT did not come back within 90 s")),
    );

    const failed = card("Zigbee2MQTT did not restart");
    expect(
      (
        within(failed).getByRole("button", {
          name: "Retry",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(failed.textContent).toContain(
      "Zigbee2MQTT is not online, and restarts only while it is.",
    );
  });

  it("says Zigbee2MQTT is back when it comes back after the restart gave up on it", async () => {
    show(CLOSED, { status: WAITING });
    await settle();
    const held = holdRestart();
    await confirmRestart();
    hub.status = ONLINE;

    await act(async () =>
      held.fail(new Error("Zigbee2MQTT did not come back within 90 s")),
    );

    expect(card("Zigbee2MQTT is back")).toBeTruthy();
  });

  it("shows a restart started elsewhere, with no time it cannot know", async () => {
    show(CLOSED, { status: { ...WAITING, restarting: true } });
    await settle();

    const running = card("Restarting Zigbee2MQTT…");
    expect(within(running).queryByRole("progressbar")).toBeNull();
    expect(within(running).queryByRole("button")).toBeNull();
  });

  it("takes the focus each time the page opens at it, also while it shows", async () => {
    show(CLOSED, { status: WAITING, path: ["restart"] });
    await settle();
    const heading = screen.getByRole("heading", {
      name: "Zigbee2MQTT waits for a restart",
    });

    expect(document.activeElement).toBe(heading);
    expect(route().dataset.path).toBe("");
    act(() => screen.getByRole("button", { name: "Open the network" }).focus());
    act(() => navigate(["restart"]));
    await settle();
    expect(document.activeElement).toBe(heading);
  });
});
