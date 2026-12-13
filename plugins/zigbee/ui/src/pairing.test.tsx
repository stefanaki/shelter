import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { milestoneOf, POLL_MS, stepsOf } from "./pairing";
import {
  atNow,
  calls,
  CLOSED,
  DOOR,
  device,
  host,
  hub,
  join,
  LAMP,
  NOW_S,
  ONLINE,
  OPEN,
  opened,
  PLUG,
  reads,
  ROUTERS,
  settle,
  show,
} from "./pairing.fixtures";

const INTERVIEWING = join({
  interview: "started",
  interview_started_at: NOW_S - 38,
});
const PAIRED = join({
  name: "Back door",
  entity: `zigbee.${DOOR}`,
  interview: "successful",
  interview_started_at: NOW_S - 38,
  interview_ended_at: NOW_S - 20,
  supported: true,
});
const FAILED = join({
  entity: `zigbee.${DOOR}`,
  interview: "failed",
  interview_started_at: NOW_S - 38,
  interview_ended_at: NOW_S - 20,
  failure: "Interview failed because can not get node descriptor",
});

const joinCards = () =>
  [
    ...screen.getByRole("list", { name: "Joining devices" }).children,
  ] as HTMLElement[];
const joinCard = () => joinCards()[0]!;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the join window", () => {
  it("opens the network through every router, and reads the window again", async () => {
    atNow();
    show(CLOSED);
    await settle();

    expect(
      screen.getByRole("heading", { name: "The network is closed" }),
    ).toBeTruthy();
    hub.then = (op) => {
      if (op === "zigbee.open_network") hub.pairing = OPEN;
    };
    fireEvent.click(screen.getByRole("button", { name: "Open the network" }));
    await settle();

    expect(calls()).toEqual([
      ["zigbee", "zigbee.open_network", { seconds: 254 }],
    ]);
    expect(
      screen.getByRole("heading", { name: "The network is open" }),
    ).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toBe("3:20");
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe(
      "Time left: 3:20",
    );
    expect(
      screen.getByText(/can join through every router until/),
    ).toBeTruthy();
  });

  it("opens it through one router, of the network's routers that are online", async () => {
    show(CLOSED);
    await settle();

    const through = screen.getByRole("radiogroup", { name: "Join through" });
    expect(
      within(through)
        .getAllByRole("radio")
        .map((option) => option.textContent),
    ).toEqual(["Every router", "Ceiling lamp", "Washer plug (unavailable)"]);
    expect(
      within(through).getByRole<HTMLButtonElement>("radio", {
        name: "Washer plug (unavailable)",
      }).disabled,
    ).toBe(true);
    fireEvent.click(
      within(through).getByRole("radio", { name: "Ceiling lamp" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open the network" }));
    await settle();

    expect(calls()).toEqual([
      [
        "zigbee",
        "zigbee.open_network",
        { seconds: 254, router: `zigbee.${LAMP}` },
      ],
    ]);
  });

  it("names the router an open window goes through, and extends it through the same", async () => {
    atNow();
    show({ ...OPEN, router: `zigbee.${LAMP}` });
    await settle();

    expect(
      screen.getByText(/New devices near Ceiling lamp can join until/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Extend" }));
    await settle();

    expect(calls()).toEqual([
      [
        "zigbee",
        "zigbee.open_network",
        { seconds: 254, router: `zigbee.${LAMP}` },
      ],
    ]);
  });

  it("extends a window through every router, and says so, once its router is unavailable", async () => {
    atNow();
    show({ ...OPEN, router: `zigbee.${PLUG}` });
    await settle();

    expect(screen.queryByRole("button", { name: "Extend" })).toBeNull();
    expect(
      screen.getByText(
        "Washer plug is unavailable, so the network extends through every router.",
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Extend through every router" }),
    );
    await settle();

    expect(calls()).toEqual([
      ["zigbee", "zigbee.open_network", { seconds: 254 }],
    ]);
  });

  it("extends a window through every router once its router has gone", async () => {
    atNow();
    show({ ...OPEN, router: "zigbee.0x00124b0000000001" });
    await settle();

    expect(
      screen.getByText(
        "Its router is unavailable, so the network extends through every router.",
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Extend through every router" }),
    );
    await settle();

    expect(calls()).toEqual([
      ["zigbee", "zigbee.open_network", { seconds: 254 }],
    ]);
  });

  it("closes the network", async () => {
    atNow();
    show(OPEN);
    await settle();
    hub.then = (op) => {
      if (op === "zigbee.close_network") hub.pairing = CLOSED;
    };

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await settle();

    expect(calls()).toEqual([["zigbee", "zigbee.close_network", {}]]);
    expect(
      screen.getByRole("heading", { name: "The network is closed" }),
    ).toBeTruthy();
  });

  it("counts down each second, and reads the time left out at whole minutes, 30 and 10 seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_S * 1000);
    show({ ...OPEN, ends_at: NOW_S + 125 });
    await settle();
    const said = () =>
      screen
        .getAllByText(/./, { selector: "[aria-live=polite]" })
        .map((element) => element.textContent);

    expect(screen.getByRole("timer").textContent).toBe("2:05");
    expect(said()).toContain("Minutes left: 2");
    await act(async () => vi.advanceTimersByTimeAsync(2010));
    expect(screen.getByRole("timer").textContent).toBe("2:03");
    expect(said()).toContain("Minutes left: 2");

    expect(
      [125, 119, 60, 59, 31, 30, 11, 10, 1, 0].map((left) => milestoneOf(left)),
    ).toEqual([
      { kind: "minutes", count: 2 },
      { kind: "minutes", count: 1 },
      { kind: "minutes", count: 1 },
      { kind: "underMinute" },
      { kind: "underMinute" },
      { kind: "under30" },
      { kind: "under30" },
      { kind: "under10" },
      { kind: "under10" },
      { kind: "closing" },
    ]);
  });

  it("breathes only where motion is not reduced, and warns in its last 30 seconds", async () => {
    atNow();
    const { container } = show({ ...OPEN, ends_at: NOW_S + 20 });
    await settle();

    const arc = container.querySelector<HTMLElement>("[data-ring=arc]")!;
    const halo = container.querySelector("[data-ring=halo]")!;
    expect(arc.dataset.status).toBe("warning");
    expect(arc.style.background).toContain("var(--warning)");
    expect(
      halo
        .getAttribute("class")!
        .split(" ")
        .filter((c) => c.includes("animate")),
    ).toEqual(["motion-safe:animate-pulse"]);
  });

  it("draws the time left as its share of Zigbee's longest window", async () => {
    atNow();
    const { container } = show({ ...OPEN, ends_at: NOW_S + 127 });
    await settle();

    const arc = container.querySelector<HTMLElement>("[data-ring=arc]")!;
    expect(arc.dataset.status).toBe("success");
    expect(arc.style.background).toContain("var(--success) 0.5turn");
  });

  it("cannot open while Zigbee2MQTT is not online, and says why", async () => {
    show(CLOSED, {
      status: {
        ...ONLINE,
        online: false,
        problem: "Zigbee2MQTT is offline: no coordinator",
      },
    });
    await settle();

    expect(screen.getByText("The network cannot open now")).toBeTruthy();
    expect(
      screen.getByText("Zigbee2MQTT is offline: no coordinator"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Open the network" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("the joins", () => {
  it("guides a person to pair a device while none has joined", async () => {
    show(CLOSED);
    await settle();

    expect(screen.getByText("No device has joined yet")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "How to pair a device" }),
    ).toBeTruthy();
    expect(screen.getByText(/Switch it off and on 5 or 6 times/)).toBeTruthy();
  });

  it("says it waits for a device while the network is open", async () => {
    atNow();
    show(OPEN);
    await settle();

    expect(screen.getByText("Waiting for a device")).toBeTruthy();
  });

  it("shows a device as it joins, its interview running", async () => {
    atNow();
    show({ ...OPEN, joins: [INTERVIEWING] });
    await settle();

    const card = joinCard();
    expect(within(card).getByRole("heading", { name: DOOR })).toBeTruthy();
    expect(card.textContent).toContain("Interviewing");
    expect(
      within(within(card).getByRole("list", { name: "Steps" }))
        .getAllByRole("listitem")
        .map((step) => step.textContent?.replace(/\d\d:\d\d:\d\d/, "")),
    ).toEqual([
      "Joined the network",
      "Interviewing…Zigbee2MQTT reads what the device is. Keep it awake and near: press its button now and then if it sleeps.",
    ]);
    expect(
      screen.getByText(`${DOOR}: interviewing`, {
        selector: "[aria-live=polite]",
      }),
    ).toBeTruthy();
  });

  it("shows a paired device's steps, opens its detail, and renames it in place", async () => {
    atNow();
    const door = device(DOOR, "Back door", "EndDevice");
    show({ ...CLOSED, joins: [PAIRED] }, { devices: [...ROUTERS, door] });
    await settle();

    const card = joinCard();
    expect(
      within(card).getByRole("heading", { name: "Back door" }),
    ).toBeTruthy();
    expect(card.textContent).toContain("MCCGQ11LM · Aqara");
    expect(
      within(within(card).getByRole("list", { name: "Steps" }))
        .getAllByRole("listitem")
        .map((step) => step.textContent?.replace(/\d\d:\d\d:\d\d/, "")),
    ).toEqual([
      "Joined the network",
      "Interview started",
      "Interview succeeded",
      "Supported by Zigbee2MQTT",
    ]);

    fireEvent.click(
      within(card).getByRole("button", { name: "Open the device" }),
    );
    expect(opened).toEqual([{ entity: `zigbee.${DOOR}`, at: null }]);

    fireEvent.click(within(card).getByRole("button", { name: "Rename" }));
    fireEvent.change(within(card).getByRole("textbox", { name: "Name" }), {
      target: { value: "Garden door" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await settle();

    expect(calls()).toEqual([
      [`zigbee.${DOOR}`, "zigbee.device.rename", { name: "Garden door" }],
    ]);
    expect(host.entity(`zigbee.${DOOR}`).name).toBe("Garden door");
  });

  it("renames a device with the coordinator's address the page's status gives, and reads no status of its own", async () => {
    const door = device(DOOR, "Back door", "EndDevice");
    const coordinator = "0x00124b0000000000";
    show(
      { ...CLOSED, joins: [PAIRED] },
      { devices: [...ROUTERS, door], status: { ...ONLINE, coordinator } },
    );
    await settle();
    const statusReads = () =>
      hub.log.filter((call) => call.op === "zigbee.status").length;
    const before = statusReads();

    const card = joinCard();
    fireEvent.click(within(card).getByRole("button", { name: "Rename" }));
    await settle();
    expect(statusReads()).toBe(before);
    fireEvent.change(within(card).getByRole("textbox", { name: "Name" }), {
      target: { value: coordinator },
    });
    expect(within(card).getByRole("alert").textContent).toBe(
      "A device or a group has this name",
    );
  });

  it("says why an interview failed, and tries it again", async () => {
    const door = device(DOOR, "Back door", "EndDevice");
    show({ ...CLOSED, joins: [FAILED] }, { devices: [...ROUTERS, door] });
    await settle();

    const card = joinCard();
    expect(card.textContent).toContain("Interview failed");
    expect(
      within(card).getByText(
        "Interview failed because can not get node descriptor",
      ),
    ).toBeTruthy();
    fireEvent.click(
      within(card).getByRole("button", { name: "Retry interview" }),
    );
    await settle();

    expect(calls()).toEqual([
      [`zigbee.${DOOR}`, "zigbee.device.interview", {}],
    ]);
    expect(card.textContent).toContain("Interview finished");
  });

  it("marks a device Zigbee2MQTT does not support, and one that left", async () => {
    const unsupported = join({
      ...PAIRED,
      supported: false,
      ieee_address: PLUG,
      name: "Odd plug",
      entity: null,
    });
    const left = join({ ...INTERVIEWING, left_at: NOW_S - 5 });
    show({ ...CLOSED, joins: [unsupported, left] });
    await settle();

    const [first, second] = joinCards();
    expect(first!.textContent).toContain("Not supported by Zigbee2MQTT");
    expect(second!.textContent).toContain("Left the network");
    expect(stepsOf(left).map((step) => step.kind)).toEqual([
      "joined",
      "started",
      "left",
    ]);
  });
});

describe("reading the pairing", () => {
  it("reads it again every few seconds while the network is open, and not while it is closed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_S * 1000);
    show(OPEN);
    await settle();
    expect(reads()).toBe(1);

    hub.pairing = { ...OPEN, joins: [INTERVIEWING] };
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(reads()).toBe(2);
    expect(joinCard().textContent).toContain("Interviewing");

    hub.pairing = { ...CLOSED, joins: [{ ...PAIRED, entity: null }] };
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(reads()).toBe(3);
  });

  it("reads it again as the connection's devices change", async () => {
    show(CLOSED);
    await settle();
    expect(reads()).toBe(1);

    await act(async () =>
      host.store.setState((state) => ({
        entities: {
          ...state.entities,
          [`zigbee.${DOOR}`]: device(DOOR, "Back door", "EndDevice"),
        },
        order: [...state.order, `zigbee.${DOOR}`],
      })),
    );

    expect(reads()).toBe(2);
  });

  it("shows placeholders while the pairing loads", () => {
    show(CLOSED);

    expect(
      screen.getByRole("status", { name: "Loading the pairing state" }),
    ).toBeTruthy();
  });

  it("keeps the pairing it has when a later read fails, and says so", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_S * 1000);
    show(OPEN);
    await settle();

    hub.pairing = new Error("Zigbee2MQTT is not running");
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));

    expect(screen.getByText("The pairing state did not refresh")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "The network is open" }),
    ).toBeTruthy();
  });

  it("says when the pairing does not load, and tries again", async () => {
    show(new Error("Zigbee2MQTT is not running"));
    await settle();

    expect(screen.getByText("The pairing state did not load")).toBeTruthy();
    expect(screen.getByText("Zigbee2MQTT is not running")).toBeTruthy();
    hub.pairing = CLOSED;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();

    expect(
      screen.getByRole("heading", { name: "The network is closed" }),
    ).toBeTruthy();
  });
});
