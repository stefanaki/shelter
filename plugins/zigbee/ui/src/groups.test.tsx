import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callsOf,
  CEILING,
  COORDINATOR_IEEE,
  DOWNSTAIRS,
  DOWNSTAIRS_STATE,
  GARDEN,
  group,
  held,
  host,
  hubAdds,
  hubRemoves,
  LANDING,
  LANDING_STATE,
  NETWORK,
  ONLINE,
  PLUG,
  opened,
  pagesOpened,
  settle,
  show,
  STAIRS_LEFT,
  STAIRS_RIGHT,
} from "./groups.fixtures";

// A dialog over the page hides it from the accessibility tree; the page is still there.
const panel = (name: string) =>
  screen.getByRole("region", { name, hidden: true });
const members = (name: string) =>
  within(panel(name)).getByRole("list", {
    name: `Members of ${name}`,
    hidden: true,
  });
const memberTexts = (name: string) =>
  within(members(name))
    .getAllByRole("listitem", { hidden: true })
    .map((row) => row.textContent);
const last = (op: string) => held.filter((call) => call.op === op).at(-1)!;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the list", () => {
  it("shows each group by name with its live state, ID, members and kind", async () => {
    show();
    await settle();

    const list = screen.getByRole("list", { name: "Zigbee groups" });
    expect(
      within(list)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["Downstairs", "Garden", "Landing"]);
    expect(screen.getByText("3 groups · 2 members")).toBeTruthy();
    expect(panel("Downstairs").textContent).toContain("On · 64% · 2900 K");
    expect(panel("Downstairs").textContent).toContain(
      "ID 1 · 1 member · Lights",
    );
    expect(panel("Landing").textContent).toContain("Off");
    expect(panel("Landing").textContent).toContain(
      "ID 2 · 1 member · Switches",
    );
    expect(panel("Garden").textContent).toContain("No members yet");
    expect(panel("Garden").textContent).toContain(
      "No lights or switches in this group yet.",
    );
  });

  it("lists each member by device and endpoint, with its state", async () => {
    show();
    await settle();

    expect(memberTexts("Downstairs")).toEqual([
      "Ceiling9290022166 · PhilipsOn",
    ]);
    expect(memberTexts("Landing")).toEqual(["Stairsleft · endpoint 1Off"]);
  });

  it("opens a group's detail", async () => {
    show();
    await settle();

    fireEvent.click(
      within(panel("Landing")).getByRole("button", { name: "Open Landing" }),
    );

    expect(opened).toEqual([{ entity: LANDING.id, at: null }]);
  });

  it("switches a group at once, and back when the call fails", async () => {
    show();
    await settle();
    const power = within(panel("Landing")).getByRole("switch", {
      name: "Landing: on or off",
    });

    fireEvent.click(power);
    expect(power.getAttribute("aria-checked")).toBe("true");
    expect(last("zigbee.group.set").args).toEqual({ on: true });

    await last("zigbee.group.set").fail("no answer");
    expect(power.getAttribute("aria-checked")).toBe("false");
    expect(host.notices).toEqual(["Error: no answer"]);
  });
});

describe("a new group", () => {
  const dialog = () => screen.getByRole("dialog", { name: "New group" });
  const nameField = () =>
    within(dialog()).getByRole("textbox", { name: "Group name" });
  const idField = () =>
    within(dialog()).getByRole("textbox", { name: "Group ID (optional)" });
  const create = () =>
    fireEvent.click(
      within(dialog()).getByRole("button", { name: "Create group" }),
    );

  async function openNew() {
    show();
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "New group" }));
  }

  it("is created with Zigbee2MQTT's next ID, and takes the focus once the hub lists it", async () => {
    await openNew();
    expect(idField().getAttribute("placeholder")).toBe("Next free: 3");

    fireEvent.change(nameField(), { target: { value: "  Kitchen " } });
    create();
    expect(callsOf("zigbee.create_group")).toEqual([{ name: "Kitchen" }]);
    await last("zigbee.create_group").end({
      group: "zigbee.group-3",
      group_id: 3,
    });
    expect(dialog().dataset.state).toBe("closed");

    hubAdds(
      group("zigbee.group-3", "Kitchen", {
        group_id: 3,
        kind: null,
        members: [],
      }),
    );
    await settle();
    expect(document.activeElement).toBe(
      within(panel("Kitchen")).getByRole("heading", {
        name: "Kitchen",
        hidden: true,
      }),
    );
  });

  it("is created with the ID asked for", async () => {
    await openNew();

    fireEvent.change(nameField(), { target: { value: "Attic" } });
    fireEvent.change(idField(), { target: { value: "12" } });
    create();

    expect(callsOf("zigbee.create_group")).toEqual([
      { name: "Attic", group_id: 12 },
    ]);
  });

  it("says what is wrong with a name or an ID once the person leaves it, and sends nothing", async () => {
    await openNew();

    fireEvent.change(nameField(), { target: { value: "Lights/2" } });
    expect(within(dialog()).queryByText(/endpoint/)).toBeNull();
    fireEvent.blur(nameField());
    expect(
      within(dialog()).getByText(
        "It cannot end with / and a number, which Zigbee2MQTT reads as an endpoint",
      ),
    ).toBeTruthy();
    expect(nameField().getAttribute("aria-invalid")).toBe("true");

    // Then as the person types.
    fireEvent.change(nameField(), { target: { value: "Stairs" } });
    expect(
      within(dialog()).getByText("A device or a group has this name"),
    ).toBeTruthy();
    fireEvent.change(nameField(), { target: { value: "Landing" } });
    expect(
      within(dialog()).getByText("A device or a group has this name"),
    ).toBeTruthy();
    // Zigbee2MQTT finds the coordinator by its address, from the status, and by its name.
    fireEvent.change(nameField(), { target: { value: COORDINATOR_IEEE } });
    expect(
      within(dialog()).getByText("A device or a group has this name"),
    ).toBeTruthy();

    fireEvent.change(idField(), { target: { value: "5" } });
    fireEvent.blur(idField());
    expect(
      within(dialog()).getByText("Another group has this ID"),
    ).toBeTruthy();
    fireEvent.change(idField(), { target: { value: "70000" } });
    expect(within(dialog()).getByText("From 1 to 65527")).toBeTruthy();

    create();
    expect(callsOf("zigbee.create_group")).toEqual([]);
  });

  it("refused by the hub, keeps the dialog open with the hub's reason", async () => {
    await openNew();

    fireEvent.change(nameField(), { target: { value: "Attic" } });
    create();
    await last("zigbee.create_group").fail("Zigbee2MQTT is offline");

    const refusal = within(dialog()).getByRole("status", {
      name: "Not created",
    });
    expect(refusal.textContent).toContain("Zigbee2MQTT is offline");
    expect(nameField()).toHaveProperty("value", "Attic");
    // The call is quiet: the dialog says why, not the host too.
    expect(host.notices).toEqual([]);
  });
});

describe("a rename", () => {
  async function startRename(name = "Landing") {
    show();
    await settle();
    fireEvent.click(
      within(panel(name)).getByRole("button", { name: `Rename ${name}` }),
    );
    return within(panel(name)).getByRole("textbox", { name: "Group name" });
  }

  it("is sent and shows at once", async () => {
    const field = await startRename();

    fireEvent.change(field, { target: { value: "Hallway" } });
    fireEvent.submit(field);

    expect(callsOf("zigbee.rename_group")).toEqual([
      { group: LANDING.id, name: "Hallway" },
    ]);
    expect(panel("Hallway")).toBeTruthy();
    await last("zigbee.rename_group").end();
    expect(screen.getByRole("heading", { name: "Hallway" })).toBeTruthy();
  });

  it("is checked as the hub checks it", async () => {
    const field = await startRename();

    fireEvent.change(field, { target: { value: "Downstairs" } });
    fireEvent.submit(field);

    expect(screen.getByRole("alert").textContent).toBe(
      "A device or a group has this name",
    );
    expect(callsOf("zigbee.rename_group")).toEqual([]);
  });

  it("that fails puts the old name back and says so", async () => {
    const field = await startRename();

    fireEvent.change(field, { target: { value: "Hallway" } });
    fireEvent.submit(field);
    await last("zigbee.rename_group").fail("refused");

    expect(screen.getByRole("alert").textContent).toBe("Not renamed");
    expect(screen.queryByRole("region", { name: "Hallway" })).toBeNull();
    expect(panel("Landing")).toBeTruthy();
  });

  it("is cancelled by Escape, and the focus goes back to Rename", async () => {
    const field = await startRename();

    fireEvent.keyDown(field, { key: "Escape" });

    expect(document.activeElement).toBe(
      within(panel("Landing")).getByRole("button", { name: "Rename Landing" }),
    );
    expect(callsOf("zigbee.rename_group")).toEqual([]);
  });
});

describe("a removal", () => {
  it("asks first, says what goes, then deletes the group and moves the focus on", async () => {
    show();
    await settle();

    fireEvent.click(
      within(panel("Landing")).getByRole("button", { name: "Delete Landing" }),
    );
    const dialog = screen.getByRole("alertdialog", { name: "Delete Landing?" });
    expect(dialog.textContent).toContain(
      "The group leaves Zigbee2MQTT and the network, and its ID 2 is free again. Its 1 member no longer answers to it. Its lights and switches stay",
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete group" }),
    );

    expect(held.at(-1)).toMatchObject({
      op: "zigbee.delete_group",
      args: { group: LANDING.id },
      confirmed: true,
    });
    await last("zigbee.delete_group").end();

    expect(screen.queryByRole("region", { name: "Landing" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "New group" }),
    );
    hubRemoves(LANDING.id);
    await settle();
    expect(screen.queryByRole("region", { name: "Landing" })).toBeNull();
  });

  it("that fails keeps the group", async () => {
    show();
    await settle();

    fireEvent.click(
      within(panel("Garden")).getByRole("button", { name: "Delete Garden" }),
    );
    const dialog = screen.getByRole("alertdialog", { name: "Delete Garden?" });
    expect(dialog.textContent).toContain("It has no members.");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete group" }),
    );
    await last("zigbee.delete_group").fail("no such group");

    expect(panel("Garden")).toBeTruthy();
    expect(host.notices).toEqual(["Error: no such group"]);
  });
});

describe("the members", () => {
  const picker = () => screen.getByRole("dialog", { name: "Add to Landing" });
  const search = () =>
    within(picker()).getByRole("searchbox", {
      name: "Search the lights and switches",
    });

  async function openPicker() {
    show();
    await settle();
    fireEvent.click(
      within(panel("Landing")).getByRole("button", {
        name: "Add lights or switches",
      }),
    );
  }

  it("may join by device and endpoint, and those already in the group say so", async () => {
    await openPicker();

    const candidates = within(picker()).getByRole("list", {
      name: "Lights and switches",
    });
    const stairs = within(candidates).getByRole("list", {
      name: "Endpoints of Stairs",
    });
    expect(
      within(stairs)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["left · endpoint 1In the group", "right · endpoint 2Add"]);
    // An unavailable device shows, but does not join until it answers.
    expect(
      within(candidates)
        .getByRole("button", { name: "Add Kitchen plug" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  it("are searched by every word in a device's names, model and endpoints", async () => {
    await openPicker();

    fireEvent.change(search(), { target: { value: "tuya right" } });
    const candidates = within(picker()).getByRole("list", {
      name: "Lights and switches",
    });
    expect(
      within(candidates)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Add Stairs right"]);

    fireEvent.change(search(), { target: { value: "nothing like it" } });
    expect(
      within(picker()).getByText("No light or switch matches"),
    ).toBeTruthy();
    fireEvent.click(
      within(picker()).getByRole("button", { name: "Clear the search" }),
    );
    expect(search()).toHaveProperty("value", "");
  });

  it("join through the picker: one shows at once, then as the group's state has it", async () => {
    await openPicker();

    fireEvent.click(
      within(picker()).getByRole("button", { name: "Add Stairs right" }),
    );

    expect(callsOf("zigbee.add_to_group")).toEqual([
      { group: LANDING.id, member: STAIRS_RIGHT.id },
    ]);
    expect(within(picker()).getAllByText("Adding…")).toHaveLength(1);
    expect(memberTexts("Landing")).toEqual([
      "Stairsleft · endpoint 1Off",
      "Stairsright · endpoint 2Adding…",
    ]);
    await last("zigbee.add_to_group").end();
    host.setValue(LANDING.id, {
      ...LANDING_STATE,
      on: true,
      members: [STAIRS_LEFT.id, STAIRS_RIGHT.id],
    });
    await settle();

    expect(memberTexts("Landing")).toEqual([
      "Stairsleft · endpoint 1Off",
      "Stairsright · endpoint 2On",
    ]);
    expect(
      within(picker())
        .getAllByText("In the group")
        .map((mark) => mark.closest("li")?.textContent),
    ).toEqual([
      "left · endpoint 1In the group",
      "right · endpoint 2In the group",
    ]);
  });

  it("that joined goes 3 s after its call when the group's state never says so", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await openPicker();

    fireEvent.click(
      within(picker()).getByRole("button", { name: "Add Stairs right" }),
    );
    await last("zigbee.add_to_group").end();
    await act(async () => vi.advanceTimersByTime(2999));
    expect(memberTexts("Landing")).toHaveLength(2);
    await act(async () => vi.advanceTimersByTime(1));

    expect(memberTexts("Landing")).toEqual(["Stairsleft · endpoint 1Off"]);
  });

  it("keep the focus on Add while it joins, and say how it went", async () => {
    await openPicker();
    const add = within(picker()).getByRole("button", {
      name: "Add Stairs right",
    });
    add.focus();

    fireEvent.click(add);
    expect(document.activeElement).toBe(add);
    expect(add.getAttribute("aria-label")).toBe("Adding Stairs right…");
    expect(within(picker()).getByRole("status").textContent).toBe(
      "Adding Stairs right…",
    );
    await last("zigbee.add_to_group").end();
    host.setValue(LANDING.id, {
      ...LANDING_STATE,
      members: [STAIRS_LEFT.id, STAIRS_RIGHT.id],
    });
    await settle();

    expect(document.activeElement).toBe(add);
    expect(add.getAttribute("aria-label")).toBe("Stairs right is in the group");
    expect(within(picker()).getByRole("status").textContent).toBe(
      "Stairs right is in the group",
    );
  });

  it("offered to a group of lights, a switch says the group then only switches", async () => {
    show();
    await settle();
    fireEvent.click(
      within(panel("Downstairs")).getByRole("button", {
        name: "Add lights or switches",
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "Add to Downstairs" });

    const right = within(dialog).getByRole("button", {
      name: "Add Stairs right",
    });
    expect(
      document.getElementById(right.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("The group then only switches");
    expect(
      within(dialog)
        .getByRole("button", { name: "Ceiling is in the group" })
        .hasAttribute("aria-describedby"),
    ).toBe(false);
  });

  it("that fails to join goes, and the group says so", async () => {
    await openPicker();

    fireEvent.click(
      within(picker()).getByRole("button", { name: "Add Ceiling" }),
    );
    expect(memberTexts("Landing")).toHaveLength(2);
    await last("zigbee.add_to_group").fail("device did not answer");

    expect(memberTexts("Landing")).toEqual(["Stairsleft · endpoint 1Off"]);
    expect(
      within(panel("Landing")).getByText("Ceiling was not added"),
    ).toBeTruthy();
    expect(host.notices).toEqual(["Error: device did not answer"]);
  });

  it("is removed in place, and comes back when the removal fails", async () => {
    show();
    await settle();
    const remove = () =>
      within(panel("Downstairs")).getByRole("button", {
        name: "Remove Ceiling from Downstairs",
      });

    fireEvent.click(remove());
    expect(callsOf("zigbee.remove_from_group")).toEqual([
      { group: DOWNSTAIRS.id, member: CEILING.id },
    ]);
    expect(memberTexts("Downstairs")).toEqual([
      "Ceiling9290022166 · PhilipsRemoving…",
    ]);
    await last("zigbee.remove_from_group").fail("refused");

    expect(memberTexts("Downstairs")).toEqual([
      "Ceiling9290022166 · PhilipsOn",
    ]);
    expect(
      within(panel("Downstairs")).getByText("Ceiling was not removed"),
    ).toBeTruthy();

    fireEvent.click(remove());
    await last("zigbee.remove_from_group").end();
    host.setValue(DOWNSTAIRS.id, {
      ...DOWNSTAIRS_STATE,
      kind: null,
      members: [],
    });
    await settle();
    expect(within(panel("Downstairs")).queryByRole("list")).toBeNull();
    expect(panel("Downstairs").textContent).toContain("No members yet");
  });

  it("move the focus on once a removed one goes: to the next, else to Add", async () => {
    show({
      entities: [DOWNSTAIRS, ...NETWORK.filter((e) => e.id !== DOWNSTAIRS.id)],
    });
    await settle();
    host.setValue(DOWNSTAIRS.id, {
      ...DOWNSTAIRS_STATE,
      members: [CEILING.id, STAIRS_LEFT.id],
    });
    await settle();
    const remove = (name: string) =>
      within(panel("Downstairs")).getByRole("button", {
        name: `Remove ${name} from Downstairs`,
      });

    remove("Ceiling").focus();
    fireEvent.click(remove("Ceiling"));
    expect(document.activeElement).toBe(remove("Ceiling"));
    await last("zigbee.remove_from_group").end();
    host.setValue(DOWNSTAIRS.id, {
      ...DOWNSTAIRS_STATE,
      members: [STAIRS_LEFT.id],
    });
    await settle();
    expect(document.activeElement).toBe(remove("Stairs left"));

    fireEvent.click(remove("Stairs left"));
    await last("zigbee.remove_from_group").end();
    host.setValue(DOWNSTAIRS.id, { ...DOWNSTAIRS_STATE, members: [] });
    await settle();
    expect(document.activeElement).toBe(
      within(panel("Downstairs")).getByRole("button", {
        name: "Add lights or switches",
      }),
    );
  });

  it("an unavailable member says so, and one not in Shelter is still removed", async () => {
    show();
    await settle();
    host.setValue(LANDING.id, {
      ...LANDING_STATE,
      members: [PLUG.id, "zigbee.0x00124b0000000001-switch"],
    });
    await settle();

    expect(memberTexts("Landing")).toEqual([
      "Kitchen plugTS011F_plug_1 · TuyaUnavailable",
      "zigbee.0x00124b0000000001-switchNot in Shelter",
    ]);
    fireEvent.click(
      within(panel("Landing")).getByRole("button", {
        name: "Remove zigbee.0x00124b0000000001-switch from Landing",
      }),
    );
    expect(callsOf("zigbee.remove_from_group")).toEqual([
      { group: LANDING.id, member: "zigbee.0x00124b0000000001-switch" },
    ]);
  });
});

describe("the page's states", () => {
  it("shows its skeleton until Zigbee2MQTT's status comes, with no group yet", async () => {
    show({ entities: NETWORK, status: new Promise(() => undefined) });
    await settle();

    expect(
      screen.getByRole("status", { name: "Loading the groups" }),
    ).toBeTruthy();
  });

  it("with no group, says what a group is for and creates one", async () => {
    show({ entities: NETWORK });
    await settle();

    expect(screen.getByText("No groups yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New group" }));
    expect(screen.getByRole("dialog", { name: "New group" })).toBeTruthy();
  });

  it("says when Zigbee2MQTT's status does not come, and reads it again", async () => {
    show({ entities: NETWORK, status: new Error("no answer") });
    await settle();

    expect(screen.getByText("Zigbee2MQTT's status did not come")).toBeTruthy();
    expect(screen.getByText("no answer")).toBeTruthy();
  });

  it("while Zigbee2MQTT is offline, shows the groups and waits with every change", async () => {
    show({
      status: { ...ONLINE, online: false, problem: "Zigbee2MQTT stopped." },
    });
    await settle();

    const note = screen.getByRole("status", { name: "Zigbee2MQTT is offline" });
    expect(note.textContent).toContain("Zigbee2MQTT stopped.");
    expect(
      screen
        .getByRole("button", { name: "New group" })
        .hasAttribute("disabled"),
    ).toBe(true);
    const landing = within(panel("Landing"));
    for (const name of [
      "Rename Landing",
      "Add lights or switches",
      "Delete Landing",
      "Remove Stairs left from Landing",
    ])
      expect(
        landing.getByRole("button", { name }).hasAttribute("disabled"),
      ).toBe(true);
    expect(landing.getByRole("switch").hasAttribute("disabled")).toBe(true);
  });

  it("shows the restart card while a change waits for Zigbee2MQTT to restart", async () => {
    show({ status: { ...ONLINE, restart_required: true } });
    await settle();

    expect(
      screen.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
    ).toBeTruthy();
  });

  it("leads to Pairing from the picker while no light or switch has joined", async () => {
    show({ entities: [GARDEN] });
    await settle();

    fireEvent.click(
      within(panel("Garden")).getByRole("button", {
        name: "Add lights or switches",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));

    expect(pagesOpened).toEqual(["pairing"]);
  });
});
