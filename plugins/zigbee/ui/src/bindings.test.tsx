import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUTTONS,
  GONE_IEEE,
  POWER,
  remote,
  REMOTE_ID,
  REMOTE_IEEE,
  remoteWith,
} from "./bindings.fixtures";
import {
  BULB_DEVICE,
  BULB_IEEE,
  GROUPS,
  held,
  host,
  NETWORK,
  ONLINE,
  opened,
  pagesOpened,
  settle,
  show,
} from "./groups.fixtures";
import type { DeviceEndpoint } from "./types.gen";

const AT_REMOTE = ["bindings", REMOTE_IEEE];
const NETWORK_WITH_REMOTE = [...GROUPS, ...NETWORK, remote()];

const path = () =>
  document.querySelector("[data-path]")!.getAttribute("data-path");
// A dialog over the page hides it from the accessibility tree; the page is still there.
const endpoint = (name: string) =>
  screen.getByRole("region", { name, hidden: true });
const rowTexts = (name: string) =>
  Array.from(
    within(endpoint(name))
      .getByRole("list", { name: `Bindings of ${name}`, hidden: true })
      .querySelectorAll(":scope > li"),
    (row) => row.textContent,
  );
const unbindButton = (target: string) =>
  screen.getByRole("button", {
    name: `Unbind ep1 · endpoint 1 from ${target}`,
    hidden: true,
  }) as HTMLButtonElement;
const unbinds = () => held.filter((call) => call.op === "zigbee.unbind");
const confirmUnbind = (target: string) => {
  fireEvent.click(unbindButton(target));
  const dialog = screen.getByRole("alertdialog", {
    name: `Unbind from ${target}?`,
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Unbind" }));
  return dialog;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the tabs", () => {
  it("are the route's first segment: Groups, then Bindings", async () => {
    show({ entities: NETWORK_WITH_REMOTE });
    await settle();
    expect(
      screen.getByRole("tab", { name: "Groups" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByText("3 groups · 2 members")).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Bindings" }));
    expect(path()).toBe("bindings");
    expect(screen.getByText("3 bindings to devices and groups")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Zigbee groups" })).toBeNull();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Groups" }));
    expect(path()).toBe("");
    expect(screen.getByRole("list", { name: "Zigbee groups" })).toBeTruthy();
  });
});

describe("the devices that bind", () => {
  it("lists each device that binds with what it binds to, and opens its bindings", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: ["bindings"] });
    await settle();
    const list = screen.getByRole("list", { name: "Devices that bind" });
    // The bulb, the switch and the plug send nothing a binding carries.
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(list.textContent).toBe(
      "Bedside remoteE2001/E2002 · IKEA3 bindings · To Ceiling, Downstairs and 1 more",
    );

    fireEvent.click(
      within(list).getByRole("button", { name: "Bedside remote" }),
    );
    expect(path()).toBe(`bindings/${REMOTE_IEEE}`);
    expect(
      screen.getByRole("heading", { name: "Bedside remote" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(path()).toBe("bindings");
  });

  it("finds a device by its address from its state, not from its entity id", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: ["bindings"] });
    await settle();
    const search = screen.getByRole("searchbox", {
      name: "Search the devices",
    });

    fireEvent.change(search, { target: { value: "9c7a11" } });
    expect(
      screen.getByRole("list", { name: "Devices that bind" }),
    ).toBeTruthy();
    fireEvent.change(search, { target: { value: "bedside-remote" } });
    expect(screen.getByText("No device matches")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(
      screen.getByRole("list", { name: "Devices that bind" }),
    ).toBeTruthy();
  });

  it("says a device that only reports, and one with no binding", async () => {
    show({
      entities: [
        ...GROUPS,
        ...NETWORK,
        remote([{ ...BUTTONS, bindings: [] }, POWER]),
      ],
      start: ["bindings"],
    });
    await settle();
    expect(
      screen.getByText("No bindings to devices or groups yet"),
    ).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "Devices that bind" }).textContent,
    ).toContain("Reports to the hub");
  });

  it("leads to Pairing while no device binds", async () => {
    show({ start: ["bindings"] });
    await settle();
    expect(screen.getByText("No device binds yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));
    expect(pagesOpened).toEqual(["pairing"]);
  });
});

describe("a device's bindings", () => {
  it("shows each endpoint's bindings as rows: the clusters by name, then the target", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();

    expect(endpoint("ep1 · endpoint 1").textContent).toContain(
      "Sends On/Off · Level control · Scenes",
    );
    expect(rowTexts("ep1 · endpoint 1")).toEqual([
      "On/OffLevel controltoCeilingEndpoint 11",
      "On/OfftoDownstairsGroup · ID 1",
      "ScenestoCoordinatorTakes its reports",
      `On/Offto${GONE_IEEE}No longer in the network`,
    ]);
    expect(rowTexts("ep2 · endpoint 2")).toEqual([
      "BatterytoCoordinatorTakes its reports",
    ]);
    // A report is not unbound here; a target the network no longer lists is.
    expect(
      within(endpoint("ep1 · endpoint 1")).getAllByRole("button"),
    ).toHaveLength(3);
    expect(
      within(endpoint("ep2 · endpoint 2")).queryByRole("button"),
    ).toBeNull();
  });

  it("says that a sleepy device must be woken to take a change", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    expect(
      screen.getByRole("note", {
        name: "Bedside remote sleeps to save its battery",
      }).textContent,
    ).toContain("Press one of its buttons just before you change a binding");
  });

  it("opens the device's detail", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Open device" }));
    expect(opened).toEqual([{ entity: REMOTE_ID, at: null }]);
  });

  it("says when the device is not in the network", async () => {
    show({ start: ["bindings", GONE_IEEE] });
    await settle();
    expect(screen.getByText("This device is not in the network")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(path()).toBe("bindings");
  });
});

describe("a device's bindings: its states", () => {
  it("says a device that sends nothing a binding carries", async () => {
    show({ start: ["bindings", BULB_IEEE] });
    await settle();
    expect(screen.getByRole("heading", { name: "Ceiling" })).toBeTruthy();
    expect(screen.getByText("It has no bindings")).toBeTruthy();
  });
});

describe("an unbind", () => {
  it("asks first, saying what stops and to wake the device, then unbinds the row's clusters", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    fireEvent.click(unbindButton("Ceiling"));
    const dialog = screen.getByRole("alertdialog", {
      name: "Unbind from Ceiling?",
    });
    expect(dialog.textContent).toContain(
      "Bedside remote (ep1 · endpoint 1) stops sending On/Off and Level control to Ceiling directly. Then it reaches it only through the hub. Bedside remote sleeps: press one of its buttons just before Unbind, so it is awake to take the change.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(unbinds()).toEqual([]);

    confirmUnbind("Ceiling");
    expect(
      unbinds().map(({ args, confirmed }) => ({ args, confirmed })),
    ).toEqual([
      {
        args: {
          source: REMOTE_ID,
          source_endpoint: 1,
          clusters: ["genOnOff", "genLevelCtrl"],
          to: BULB_DEVICE.id,
          to_endpoint: 11,
        },
        confirmed: true,
      },
    ]);
  });

  it("unbinds a group by its entity", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    confirmUnbind("Downstairs");
    expect(unbinds()[0]!.args).toEqual({
      source: REMOTE_ID,
      source_endpoint: 1,
      clusters: ["genOnOff"],
      to: "zigbee.group-1",
    });
  });

  it("unbinds a target the network no longer lists by its address, and a group by its ID", async () => {
    const goneGroup = {
      cluster: "genLevelCtrl",
      target: { type: "group" as const, group_id: 9 },
    };
    show({
      entities: [
        ...GROUPS,
        ...NETWORK,
        remote([
          { ...BUTTONS, bindings: [...BUTTONS.bindings, goneGroup] },
          POWER,
        ]),
      ],
      start: AT_REMOTE,
    });
    await settle();
    expect(rowTexts("ep1 · endpoint 1").at(-1)).toBe(
      "Level controltoGroup 9No longer in the network",
    );

    confirmUnbind(GONE_IEEE);
    confirmUnbind("Group 9");
    expect(unbinds().map((call) => call.args)).toEqual([
      {
        source: REMOTE_ID,
        source_endpoint: 1,
        clusters: ["genOnOff"],
        to_address: GONE_IEEE,
        to_endpoint: 1,
      },
      {
        source: REMOTE_ID,
        source_endpoint: 1,
        clusters: ["genLevelCtrl"],
        to_group_id: 9,
      },
    ]);
  });

  it("unbinds a cluster bind does not offer, by Zigbee2MQTT's name", async () => {
    const battery = {
      ...POWER,
      bindings: [
        {
          cluster: "genPowerCfg",
          target: {
            type: "endpoint" as const,
            ieee_address: BULB_IEEE,
            endpoint: 11,
            coordinator: false,
          },
        },
      ],
    };
    show({
      entities: [...GROUPS, ...NETWORK, remote([BUTTONS, battery])],
      start: AT_REMOTE,
    });
    await settle();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Unbind ep2 · endpoint 2 from Ceiling",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Unbind" }));
    expect(unbinds()[0]!.args).toEqual({
      source: REMOTE_ID,
      source_endpoint: 2,
      clusters: ["genPowerCfg"],
      to: BULB_DEVICE.id,
      to_endpoint: 11,
    });
  });

  it("shows the row on its way out until the device's state drops it, then moves the focus on", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    confirmUnbind("Ceiling");
    expect(rowTexts("ep1 · endpoint 1")[0]).toContain("Unbinding…");
    expect(unbindButton("Ceiling").getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(unbindButton("Ceiling"));

    await unbinds()[0]!.end({
      clusters: ["genOnOff", "genLevelCtrl"],
      failed: [],
    });
    expect(rowTexts("ep1 · endpoint 1")[0]).toContain("Unbinding…");
    act(() => host.setValue(REMOTE_ID, remoteWith(BUTTONS.bindings.slice(2))));

    expect(rowTexts("ep1 · endpoint 1")).toEqual([
      "On/OfftoDownstairsGroup · ID 1",
      "ScenestoCoordinatorTakes its reports",
      `On/Offto${GONE_IEEE}No longer in the network`,
    ]);
    expect(document.activeElement).toBe(unbindButton("Downstairs"));
  });

  it("ends the row's wait 3 s after the call when the state never drops it", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    vi.useFakeTimers();
    confirmUnbind("Ceiling");
    await unbinds()[0]!.end({
      clusters: ["genOnOff", "genLevelCtrl"],
      failed: [],
    });
    expect(rowTexts("ep1 · endpoint 1")[0]).toContain("Unbinding…");
    act(() => vi.advanceTimersByTime(3000));
    expect(rowTexts("ep1 · endpoint 1")[0]).toBe(
      "On/OffLevel controltoCeilingEndpoint 11",
    );
  });

  it("moves the focus to the row before, else the endpoint's heading, once a row goes", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    const [toCeiling, levelToCeiling, toDownstairs, toHub] = BUTTONS.bindings;
    const stated = (bindings: DeviceEndpoint["bindings"]) =>
      act(() => host.setValue(REMOTE_ID, remoteWith(bindings)));

    confirmUnbind(GONE_IEEE);
    await unbinds()[0]!.end({ clusters: ["genOnOff"], failed: [] });
    stated([toCeiling!, levelToCeiling!, toDownstairs!, toHub!]);
    expect(document.activeElement).toBe(unbindButton("Downstairs"));

    confirmUnbind("Downstairs");
    await unbinds()[1]!.end({ clusters: ["genOnOff"], failed: [] });
    stated([toCeiling!, levelToCeiling!, toHub!]);
    expect(document.activeElement).toBe(unbindButton("Ceiling"));

    confirmUnbind("Ceiling");
    await unbinds()[2]!.end({
      clusters: ["genOnOff", "genLevelCtrl"],
      failed: [],
    });
    stated([toHub!]);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "ep1 · endpoint 1" }),
    );
  });

  it("keeps the focus on a row whose unbind failed", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    confirmUnbind("Ceiling");
    await unbinds()[0]!.fail("No response");
    expect(document.activeElement).toBe(unbindButton("Ceiling"));
  });

  it("goes back with the hub's reason when the call fails, and no toast", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    confirmUnbind("Ceiling");
    await unbinds()[0]!.fail("Nothing to unbind");

    expect(rowTexts("ep1 · endpoint 1")[0]).toBe(
      "On/OffLevel controltoCeilingEndpoint 11",
    );
    expect(unbindButton("Ceiling").getAttribute("aria-disabled")).toBeNull();
    expect(
      within(endpoint("ep1 · endpoint 1")).getByRole("status").textContent,
    ).toBe("Not unbound from Ceiling: Nothing to unbind");
    expect(host.notices).toEqual([]);
  });

  it("says which clusters stay when the device takes it in part", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    confirmUnbind("Ceiling");
    await unbinds()[0]!.end({
      clusters: ["genOnOff"],
      failed: ["genLevelCtrl"],
    });
    expect(
      within(endpoint("ep1 · endpoint 1")).getByRole("status").textContent,
    ).toBe(
      "Still bound to Ceiling: Level control. The device refused to unbind them; try again.",
    );

    act(() => host.setValue(REMOTE_ID, remoteWith(BUTTONS.bindings.slice(1))));
    expect(rowTexts("ep1 · endpoint 1")[0]).toBe(
      "Level controltoCeilingEndpoint 11",
    );
  });

  it("waits while Zigbee2MQTT is offline", async () => {
    show({
      entities: NETWORK_WITH_REMOTE,
      start: AT_REMOTE,
      status: { ...ONLINE, online: false, problem: "Zigbee2MQTT stopped" },
    });
    await settle();
    expect(
      screen.getByRole("status", { name: "Zigbee2MQTT is offline" }),
    ).toBeTruthy();
    expect(unbindButton("Ceiling").disabled).toBe(true);
  });

  it("waits while the device does not answer, and says so", async () => {
    show({
      entities: [...GROUPS, ...NETWORK, remote([BUTTONS, POWER], "offline")],
      start: AT_REMOTE,
    });
    await settle();
    expect(
      screen.getByRole("note", { name: "Bedside remote is unavailable" })
        .textContent,
    ).toContain("A bind or an unbind waits until it answers.");
    expect(unbindButton("Ceiling").disabled).toBe(true);
  });
});

describe("the tab's states", () => {
  it("shows its skeleton until Zigbee2MQTT's status comes, with no device yet", async () => {
    show({ entities: [], start: ["bindings"], status: new Promise(() => {}) });
    await settle();
    expect(
      screen.getByRole("status", { name: "Loading the bindings" }),
    ).toBeTruthy();
  });

  it("shows the restart card while a change waits", async () => {
    show({
      entities: NETWORK_WITH_REMOTE,
      start: ["bindings"],
      status: { ...ONLINE, restart_required: true },
    });
    await settle();
    expect(
      screen.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
    ).toBeTruthy();
  });
});
