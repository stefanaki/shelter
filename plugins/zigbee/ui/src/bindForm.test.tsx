import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUTTONS,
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
  pagesOpened,
  settle,
  show,
  statusBecomes,
} from "./groups.fixtures";
import type { BindingTarget, DeviceEndpoint } from "./types.gen";

const AT_REMOTE = ["bindings", REMOTE_IEEE];
const NETWORK_WITH_REMOTE = [...GROUPS, ...NETWORK, remote()];
const STAIRS_IEEE = "0x54ef44100059c8a2";
const TO_STAIRS_LEFT: BindingTarget = {
  type: "endpoint",
  ieee_address: STAIRS_IEEE,
  endpoint: 1,
  coordinator: false,
};

const form = () => screen.getByRole("dialog", { name: "Bind Bedside remote" });
const bindButton = () =>
  screen.getByRole("button", {
    name: "Bind Bedside remote to a device or a group",
    // The page is hidden while the form is open.
    hidden: true,
  }) as HTMLButtonElement;
const openForm = () => fireEvent.click(bindButton());
const target = (name: string) =>
  within(form()).getByRole("button", { name: `Bind to ${name}` });
const cluster = (name: string) =>
  within(form()).getByRole("checkbox", { name }) as HTMLInputElement;
const checked = () =>
  within(form())
    .queryAllByRole("checkbox", { checked: true })
    .map((box) => form().querySelector(`label[for="${box.id}"]`)!.textContent);
const binds = () => held.filter((call) => call.op === "zigbee.bind");
const descriptions = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);
const rowTexts = () =>
  Array.from(
    screen
      .getByRole("list", { name: "Bindings of ep1 · endpoint 1", hidden: true })
      .querySelectorAll(":scope > li"),
    (row) => row.textContent,
  );
const part = (name: string) =>
  within(within(form()).getByRole("region", { name })).getAllByRole("button");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the bind form's target", () => {
  it("lists the groups and the devices' endpoints that share a cluster with the source, but its own device", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    expect(form().textContent).toContain(
      "Step 1 of 2 · Choose the device or group it controls",
    );
    expect(part("Groups").map((row) => row.getAttribute("aria-label"))).toEqual(
      ["Bind to Downstairs", "Bind to Garden", "Bind to Landing"],
    );
    expect(
      part("Devices").map((row) => row.getAttribute("aria-label")),
    ).toEqual([
      "Bind to Ceiling",
      "Bind to Kitchen plug",
      "Bind to Stairs (left · endpoint 1)",
      "Bind to Stairs (right · endpoint 2)",
    ]);
    // Zigbee2MQTT binds a group through any cluster the source has.
    expect(target("Downstairs").textContent).toBe(
      "DownstairsGroup · ID 1 · 1 memberShares On/Off · Level control · ScenesBound already: On/Off",
    );
    expect(target("Landing").textContent).toContain(
      "Shares On/Off · Level control · Scenes",
    );
    expect(target("Garden").textContent).toContain(
      "No members yetShares On/Off · Level control · Scenes",
    );
    // An unavailable device can be chosen: the binding is the source's to keep.
    expect(target("Kitchen plug").textContent).toContain("Unavailable");
  });

  it("says what each target has bound already, and when that is all the two share", async () => {
    const toStairs: DeviceEndpoint = {
      ...BUTTONS,
      bindings: [
        ...BUTTONS.bindings,
        { cluster: "genOnOff", target: TO_STAIRS_LEFT },
      ],
    };
    show({
      entities: [...GROUPS, ...NETWORK, remote([toStairs, POWER])],
      start: AT_REMOTE,
    });
    await settle();
    openForm();
    const described = (name: string) =>
      target(name)
        .getAttribute("aria-describedby")!
        .split(" ")
        .map((id) => document.getElementById(id)!.textContent);
    expect(described("Ceiling")).toEqual([
      "Shares On/Off · Level control · Scenes",
      "Bound already: On/Off · Level control",
    ]);
    expect(described("Stairs (left · endpoint 1)")).toEqual([
      "Shares On/Off",
      "Everything it shares is bound already",
    ]);
    expect(described("Stairs (right · endpoint 2)")).toEqual(["Shares On/Off"]);
    expect(described("Landing")).toEqual([
      "Shares On/Off · Level control · Scenes",
    ]);
  });

  it("finds a target by every word typed, a group by its ID too", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    const search = within(form()).getByRole("searchbox", {
      name: "Search the devices and groups",
    });
    expect(document.activeElement).toBe(search);

    fireEvent.change(search, { target: { value: "stairs left" } });
    expect(
      within(form())
        .getAllByRole("button", { name: /^Bind to/ })
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["Bind to Stairs (left · endpoint 1)"]);
    fireEvent.change(search, { target: { value: "5" } });
    expect(part("Groups").map((row) => row.getAttribute("aria-label"))).toEqual(
      ["Bind to Garden"],
    );
    fireEvent.change(search, { target: { value: "attic" } });
    expect(within(form()).getByText("Nothing matches")).toBeTruthy();
  });

  it("leads to Pairing when nothing shares a cluster with the source", async () => {
    show({ entities: [remote()], start: AT_REMOTE });
    await settle();
    openForm();
    expect(
      within(form()).getByText("Nothing shares a cluster with it"),
    ).toBeTruthy();
    fireEvent.click(
      within(form()).getByRole("button", { name: "Pair a device" }),
    );
    expect(pagesOpened).toEqual(["pairing"]);
  });
});

describe("the bind form's clusters", () => {
  it("offers those the two share, chooses a light's commands at first, and says what will happen", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));

    expect(form().textContent).toContain(
      "Step 2 of 2 · Choose what the binding carries",
    );
    expect(checked()).toEqual(["On/Off"]);
    expect(within(form()).getAllByRole("checkbox")).toHaveLength(1);
    expect(form().textContent).toContain(
      "Bedside remote will control Stairs (left · endpoint 1) directly: On/Off. It keeps working while the hub is down.",
    );
    // The remote sleeps on a battery.
    expect(
      within(form()).getByRole("note", { name: "Wake Bedside remote first" })
        .textContent,
    ).toContain("Press one of its buttons just before Bind");

    fireEvent.click(cluster("On/Off"));
    expect(checked()).toEqual([]);
    expect(form().textContent).toContain("Choose at least one.");
    expect(
      (
        within(form()).getByRole("button", {
          name: "Bind",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("leaves out of its first choice what is bound already, and says so", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Ceiling"));
    expect(
      within(form())
        .getAllByRole("checkbox")
        .map((box) => box.getAttribute("aria-describedby") !== null),
    ).toEqual([true, true, false]);
    expect(
      form().querySelector(`label[for="${cluster("On/Off").id}"]`)!.textContent,
    ).toBe("On/Off");
    expect(checked()).toEqual(["Scenes"]);
    expect(form().textContent).toContain(
      "On/OffBound alreadyLevel controlBound alreadyScenes",
    );
  });

  it("marks a cluster bound already once the device's state has it, while the step shows", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    expect(form().textContent).not.toContain("Bound already");
    act(() =>
      host.setValue(
        REMOTE_ID,
        remoteWith([
          ...BUTTONS.bindings,
          { cluster: "genOnOff", target: TO_STAIRS_LEFT },
        ]),
      ),
    );
    expect(form().textContent).toContain("On/OffBound already");
  });

  it("marks a group's clusters that no member takes, and leaves them out of its first choice", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    // Landing's one member, a switch's left endpoint, takes On/Off alone.
    fireEvent.click(target("Landing"));
    expect(
      within(form())
        .getAllByRole("checkbox")
        .map((box) => box.getAttribute("aria-describedby") !== null),
    ).toEqual([false, true, true]);
    expect(form().textContent).toContain(
      "On/OffLevel controlNo member takes itScenesNo member takes it",
    );
    expect(checked()).toEqual(["On/Off"]);

    // A group with no member known marks nothing.
    fireEvent.click(within(form()).getByRole("button", { name: "Back" }));
    fireEvent.click(target("Garden"));
    expect(form().textContent).not.toContain("No member takes it");
    expect(checked()).toEqual(["On/Off", "Level control"]);
  });

  it("goes back to the source with its endpoint focused, where the device sends from several", async () => {
    const second: DeviceEndpoint = {
      ...BUTTONS,
      endpoint: 3,
      name: "ep3",
      output_clusters: ["genOnOff"],
      bindings: [],
    };
    show({
      entities: [...GROUPS, ...NETWORK, remote([BUTTONS, POWER, second])],
      start: AT_REMOTE,
    });
    await settle();
    openForm();
    fireEvent.click(within(form()).getByText("ep3 · endpoint 3"));
    fireEvent.click(within(form()).getByRole("button", { name: "Back" }));
    const ep3 = within(form()).getByText("ep3 · endpoint 3").closest("button")!;
    expect(ep3.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(ep3);
  });

  it("waits, and says why, when the device stops answering while the form is open", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    expect(
      (
        within(form()).getByRole("button", {
          name: "Bind",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);

    act(() => {
      const now = host.store.getState();
      const away = now.entities[REMOTE_ID]!;
      host.store.setState({
        entities: {
          ...now.entities,
          [REMOTE_ID]: {
            ...away,
            state: { ...away.state!, status: "offline" },
          },
        },
      });
    });
    expect(
      within(form()).getByRole("status", { name: "Bind waits" }).textContent,
    ).toContain("Bedside remote is unavailable");
    const bind = within(form()).getByRole("button", {
      name: "Bind",
    }) as HTMLButtonElement;
    // It waits, but keeps a focus it has.
    expect(bind.disabled).toBe(false);
    expect(bind.getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(bind)).toEqual(["Bedside remote is unavailable"]);
    fireEvent.click(bind);
    expect(binds()).toEqual([]);
  });

  it("waits, and says why, when Zigbee2MQTT goes offline while the form is open", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    const bind = within(form()).getByRole("button", {
      name: "Bind",
    }) as HTMLButtonElement;
    act(() => bind.focus());
    await statusBecomes({
      ...ONLINE,
      online: false,
      problem: "Zigbee2MQTT stopped",
    });

    expect(form().dataset.state).toBe("open");
    expect(
      within(form()).getByRole("status", { name: "Bind waits" }).textContent,
    ).toContain("Zigbee2MQTT is offline: Zigbee2MQTT stopped.");
    expect(document.activeElement).toBe(bind);
    expect(bind.disabled).toBe(false);
    expect(bind.getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(bind)).toEqual([
      "Zigbee2MQTT is offline: Zigbee2MQTT stopped.",
    ]);
    fireEvent.click(bind);
    expect(binds()).toEqual([]);

    // Bind on the page waits too, but keeps the focus the form gives back as it closes.
    expect(bindButton().disabled).toBe(false);
    expect(bindButton().getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(bindButton())).toEqual([
      "Zigbee2MQTT is offline: Zigbee2MQTT stopped.",
    ]);
    fireEvent.click(within(form()).getByRole("button", { name: "Cancel" }));
    expect(form().dataset.state).toBe("closed");
    // The form keeps its step while it closes, and starts afresh as it opens again.
    expect(form().textContent).toContain("Step 2 of 2");
    fireEvent.click(bindButton());
    expect(form().dataset.state).toBe("closed");

    await statusBecomes(ONLINE);
    expect(bindButton().getAttribute("aria-disabled")).toBeNull();
    openForm();
    expect(form().dataset.state).toBe("open");
    expect(form().textContent).toContain("Step 1 of 2");
  });

  it("goes back to the target with the choice marked, and the search takes the focus", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Landing"));
    fireEvent.click(within(form()).getByRole("button", { name: "Back" }));
    expect(target("Landing").getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(
      within(form()).getByRole("searchbox", {
        name: "Search the devices and groups",
      }),
    );
  });

  it("starts at the endpoint that sends where the device sends from several", async () => {
    const second: DeviceEndpoint = {
      ...BUTTONS,
      endpoint: 3,
      name: "ep3",
      output_clusters: ["genOnOff"],
      bindings: [],
    };
    show({
      entities: [...GROUPS, ...NETWORK, remote([BUTTONS, POWER, second])],
      start: AT_REMOTE,
    });
    await settle();
    openForm();
    const sources = within(form()).getByRole("list", {
      name: "Endpoints of Bedside remote",
    });
    expect(
      within(sources)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual([
      "ep1 · endpoint 1Sends On/Off · Level control · Scenes3 bindings",
      "ep3 · endpoint 3Sends On/OffNo bindings on this endpoint",
    ]);
    expect(document.activeElement).toBe(
      within(sources).getAllByRole("button")[0],
    );

    fireEvent.click(within(sources).getByText("ep3 · endpoint 3"));
    expect(form().textContent).toContain("Step 2 of 3");
    expect(target("Landing").textContent).toContain("Shares On/Off");
    fireEvent.click(target("Ceiling"));
    expect(form().textContent).toContain(
      "Bedside remote (ep3 · endpoint 3) will control Ceiling directly: On/Off.",
    );
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    expect(binds()[0]!.args).toMatchObject({ source_endpoint: 3 });
  });
});

describe("a bind", () => {
  it("sends the call, shows the row at once on its way, and closes the form once the device took it", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));

    expect(binds().map((call) => call.args)).toEqual([
      {
        source: REMOTE_ID,
        source_endpoint: 1,
        clusters: ["genOnOff"],
        to: `zigbee.${STAIRS_IEEE}`,
        to_endpoint: 1,
      },
    ]);
    const bind = within(form()).getByRole("button", { name: "Bind" });
    expect(bind.getAttribute("aria-busy")).toBe("true");
    expect(rowTexts().at(-1)).toBe("On/OfftoStairsleft · endpoint 1Binding…");

    await binds()[0]!.end({ clusters: ["genOnOff"], failed: [] });
    expect(form().dataset.state).toBe("closed");
    expect(rowTexts().at(-1)).toContain("Binding…");
    act(() =>
      host.setValue(
        REMOTE_ID,
        remoteWith([
          ...BUTTONS.bindings,
          { cluster: "genOnOff", target: TO_STAIRS_LEFT },
        ]),
      ),
    );
    expect(rowTexts().at(-1)).toBe("On/OfftoStairsleft · endpoint 1");
    expect(
      screen.getByRole("button", {
        name: "Unbind ep1 · endpoint 1 from Stairs",
        hidden: true,
      }),
    ).toBeTruthy();
  });

  it("holds Back and Cancel while the bind is on its way, keeps the focus, and says why", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    const bind = within(form()).getByRole("button", { name: "Bind" });
    act(() => bind.focus());
    fireEvent.click(bind);

    const why =
      "Waiting for the answer to the bind. Back and Cancel wait until it comes.";
    expect(within(form()).getByRole("status").textContent).toBe(why);
    expect(document.activeElement).toBe(bind);
    expect(bind.getAttribute("aria-disabled")).toBe("true");
    const back = within(form()).getByRole("button", { name: "Back" });
    expect(back.getAttribute("aria-disabled")).toBe("true");
    expect(back.hasAttribute("disabled")).toBe(false);
    expect(descriptions(back)).toContain(why);
    expect(descriptions(bind)).toEqual([why]);
    const cancel = within(form()).getByRole("button", { name: "Cancel" });
    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(cancel)).toEqual([why]);
    fireEvent.click(back);
    fireEvent.keyDown(bind, { key: "Escape" });
    fireEvent.click(cancel);
    expect(form().dataset.state).toBe("open");
    expect(form().textContent).toContain("Step 2 of 2");
    fireEvent.click(bind);
    expect(binds()).toHaveLength(1);

    // A refusal lets them go again.
    await binds()[0]!.fail("Nothing to bind");
    expect(back.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(bind);
    fireEvent.click(back);
    expect(form().textContent).toContain("Step 1 of 2");
  });

  it("binds a group by its entity, with a cluster the source gains on a known row", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Downstairs"));
    expect(checked()).toEqual(["Level control"]);
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    expect(binds()[0]!.args).toEqual({
      source: REMOTE_ID,
      source_endpoint: 1,
      clusters: ["genLevelCtrl"],
      to: "zigbee.group-1",
    });
    // Only the cluster on its way is marked; the row's own stays as it was, and unbinds alone.
    const row = screen
      .getByRole("list", { name: "Bindings of ep1 · endpoint 1", hidden: true })
      .querySelectorAll(":scope > li")[1]!;
    expect(rowTexts()[1]).toBe(
      "On/OffLevel control Binding…toDownstairsGroup · ID 1",
    );
    expect(row.className).not.toContain("opacity-60");
    const chips = within(row as HTMLElement).getAllByRole("listitem", {
      hidden: true,
    });
    expect(
      chips.map((chip) => chip.className.includes("border-dashed")),
    ).toEqual([false, true]);
    const unbind = screen.getByRole("button", {
      name: "Unbind ep1 · endpoint 1 from Downstairs",
      hidden: true,
    });
    expect(unbind.hasAttribute("aria-disabled")).toBe(false);
    await binds()[0]!.end({ clusters: ["genLevelCtrl"], failed: [] });
    fireEvent.click(unbind);
    fireEvent.click(
      within(
        screen.getByRole("alertdialog", { name: "Unbind from Downstairs?" }),
      ).getByRole("button", { name: "Unbind" }),
    );
    expect(
      held
        .filter((call) => call.op === "zigbee.unbind")
        .map((call) => call.args),
    ).toEqual([
      {
        source: REMOTE_ID,
        source_endpoint: 1,
        clusters: ["genOnOff"],
        to: "zigbee.group-1",
      },
    ]);
  });

  it("ends the row's wait 3 s after the call when the state never shows it", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    vi.useFakeTimers();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    await binds()[0]!.end({ clusters: ["genOnOff"], failed: [] });
    act(() => vi.advanceTimersByTime(3000));
    expect(rowTexts()).toHaveLength(BUTTONS.bindings.length - 1);
  });

  it("keeps the form open with the hub's reason when it is refused, and the row goes", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Stairs (left · endpoint 1)"));
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    await binds()[0]!.fail("Nothing to bind");

    expect(
      within(form()).getByRole("status", { name: "Not bound" }).textContent,
    ).toContain("Nothing to bind");
    expect(checked()).toEqual(["On/Off"]);
    expect(rowTexts()).toHaveLength(BUTTONS.bindings.length - 1);
    expect(host.notices).toEqual([]);

    // A second try clears the reason.
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    expect(
      within(form()).queryByRole("status", { name: "Not bound" }),
    ).toBeNull();
  });

  it("says under the endpoint which clusters the device refused when it took the bind in part", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: AT_REMOTE });
    await settle();
    openForm();
    fireEvent.click(target("Garden"));
    fireEvent.click(cluster("Scenes"));
    fireEvent.click(within(form()).getByRole("button", { name: "Bind" }));
    await binds()[0]!.end({
      clusters: ["genOnOff", "genLevelCtrl"],
      failed: ["genScenes"],
    });
    expect(
      within(
        screen.getByRole("region", { name: "ep1 · endpoint 1", hidden: true }),
      )
        // The row's spinner is a status too; the endpoint's line comes last.
        .getAllByRole("status", { hidden: true })
        .at(-1)!.textContent,
    ).toBe("Not bound to Garden: Scenes. The device refused them; try again.");
  });

  it("waits while Zigbee2MQTT is offline", async () => {
    show({
      entities: NETWORK_WITH_REMOTE,
      start: AT_REMOTE,
      status: { ...ONLINE, online: false, problem: "Zigbee2MQTT stopped" },
    });
    await settle();
    expect(bindButton().getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(bindButton())).toEqual([
      "Zigbee2MQTT is offline: Zigbee2MQTT stopped.",
    ]);
    openForm();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("waits while the device does not answer", async () => {
    show({
      entities: [...GROUPS, ...NETWORK, remote([BUTTONS, POWER], "offline")],
      start: AT_REMOTE,
    });
    await settle();
    expect(bindButton().getAttribute("aria-disabled")).toBe("true");
    expect(descriptions(bindButton())).toEqual([
      "Bedside remote is unavailable",
    ]);
    openForm();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is not offered by a device that sends nothing a binding carries", async () => {
    show({ entities: NETWORK_WITH_REMOTE, start: ["bindings", BULB_IEEE] });
    await settle();
    expect(
      screen.getByRole("heading", { name: BULB_DEVICE.name }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Bind / })).toBeNull();
  });
});
