import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { intlTag } from "@shelter/sdk";
import {
  DOOR,
  LAMP,
  log,
  NOW_S,
  ONLINE,
  opened,
  pagesOpened,
  routePath,
  rows,
  settle,
  show,
  shownNames,
  table,
} from "./devices.fixtures";
import {
  ALL_DEVICES,
  placeOf,
  viewOf,
  type FleetView,
  type SortKey,
} from "./fleet";

const LAMP_ = "Ceiling lamp";
const DOOR_ = "Door sensor";
const HALL_ = "Hall sensor";
const PLUG_ = "Kitchen plug";
const REMOTE_ = "Remote";

function atNow() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_S * 1000);
}

/** Picks a sort or a filter's chip in the sheet, opening it first and closing it after
 * unless it was open. */
function choose(name: string, option: string) {
  const open = screen.queryByRole("dialog") !== null;
  if (!open) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  const sheet = screen.getByRole("dialog", { name: "Sort and filter" });
  fireEvent.click(
    within(within(sheet).getByRole("radiogroup", { name })).getByRole("radio", {
      name: option,
    }),
  );
  if (!open)
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
}

const header = (name: string) =>
  within(table()).getByRole("columnheader", { name });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the table", () => {
  it("lists every device by name, with each column's facts", async () => {
    atNow();
    show();
    await settle();

    expect(shownNames()).toEqual([LAMP_, DOOR_, HALL_, PLUG_, REMOTE_]);
    const cells = rows().map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    );
    expect(cells[0]).toEqual([
      "Ceiling lamp9290022166 · Philips",
      "RouterMains",
      "—No battery",
      "", // bars, their number in a tooltip
      "1 minute ago" + exactly(NOW_S - 60),
      "1.122.2Update available",
      "Available",
    ]);
    expect(cells[1]).toEqual([
      "Door sensorMCCGQ11LM · Aqara",
      "End deviceBattery",
      "12%12%, low",
      "",
      "1 hour ago" + exactly(NOW_S - 3600),
      "Image 0x00000003", // up to date: no badge; no build, so its OTA image

      "Available",
    ]);
    expect(cells[2]).toEqual([
      "Hall sensorNot described yet",
      "—Not reported yet",
      "—No battery",
      "—Not reported yet",
      "—Not reported yet",
      "—Not reported yet",
      "Unavailable",
    ]);
    expect(cells[3]?.[5]).toBe("Updating, 42% · about 13 min left");
    expect(cells[3]?.[6]).toBe("Unavailable");
    expect(cells[4]?.[5]).toBe("—Not reported");
    const links = rows().map((row) => within(row).getAllByRole("cell")[3]!);
    expect(
      within(links[0]!).getByRole("img", { name: "168 of 255, good" }),
    ).toBeTruthy();
    expect(
      within(links[1]!).getByRole("img", { name: "30 of 255, weak" }),
    ).toBeTruthy();
  });

  it("marks a low battery and a weak link in the warning colour", async () => {
    show();
    await settle();

    const door = rows()[1]!;
    expect(within(door).getByText("12%").parentElement!.className).toContain(
      "text-warning",
    );
    expect(
      within(door).getByRole("img", { name: /weak/ }).getAttribute("class"),
    ).toContain("text-warning");
    const lamp = rows()[0]!;
    expect(
      within(lamp).getByRole("img", { name: /good/ }).getAttribute("class"),
    ).not.toContain("text-warning");
  });

  const ORDERS: [SortKey, string, string[], string[]][] = [
    [
      "name",
      "Device",
      [LAMP_, DOOR_, HALL_, PLUG_, REMOTE_],
      [REMOTE_, PLUG_, HALL_, DOOR_, LAMP_],
    ],
    [
      "type",
      "Type",
      [LAMP_, PLUG_, DOOR_, REMOTE_, HALL_],
      [DOOR_, REMOTE_, LAMP_, PLUG_, HALL_],
    ],
    [
      "battery",
      "Battery",
      [DOOR_, REMOTE_, LAMP_, HALL_, PLUG_],
      [REMOTE_, DOOR_, LAMP_, HALL_, PLUG_],
    ],
    [
      "link",
      "Link",
      [DOOR_, PLUG_, REMOTE_, LAMP_, HALL_],
      [LAMP_, REMOTE_, PLUG_, DOOR_, HALL_],
    ],
    [
      "seen",
      "Last seen",
      [REMOTE_, DOOR_, LAMP_, PLUG_, HALL_],
      [PLUG_, LAMP_, DOOR_, REMOTE_, HALL_],
    ],
    [
      "firmware",
      "Firmware",
      [PLUG_, LAMP_, DOOR_, REMOTE_, HALL_],
      [REMOTE_, DOOR_, LAMP_, PLUG_, HALL_],
    ],
    [
      "availability",
      "Availability",
      [HALL_, PLUG_, LAMP_, DOOR_, REMOTE_],
      [LAMP_, DOOR_, REMOTE_, HALL_, PLUG_],
    ],
  ];

  it.each(ORDERS)(
    "sorts by %s from its header, then the other way; a device that has not said goes last",
    async (key, column, ascending, descending) => {
      show({ path: key === "name" ? ["by-type"] : [] });
      await settle();

      fireEvent.click(within(header(column)).getByRole("button"));
      expect(shownNames()).toEqual(ascending);
      expect(header(column).getAttribute("aria-sort")).toBe("ascending");
      expect(routePath()).toBe(
        placeOf({ ...ALL_DEVICES, sort: key }).join("/"),
      );
      expect(screen.getByText(`Sorted by ${column}, ascending`)).toBeTruthy();

      fireEvent.click(within(header(column)).getByRole("button"));
      expect(shownNames()).toEqual(descending);
      expect(header(column).getAttribute("aria-sort")).toBe("descending");
      expect(
        within(table())
          .getAllByRole("columnheader")
          .filter((th) => th.hasAttribute("aria-sort")),
      ).toHaveLength(1);
    },
  );

  it("opens a device's detail from its row, and from its name by the keyboard", async () => {
    show();
    await settle();

    fireEvent.click(within(rows()[1]!).getAllByRole("cell")[3]!);
    expect(opened).toEqual([{ entity: DOOR.id, at: null }]);

    const name = within(rows()[0]!).getByRole("button", { name: LAMP_ });
    // A native button: Enter and Space click it, and the click reaches the row.
    expect(name.tagName).toBe("BUTTON");
    name.focus();
    expect(document.activeElement).toBe(name);
    fireEvent.click(name);
    expect(opened.at(-1)).toEqual({ entity: LAMP.id, at: null });
    expect(opened).toHaveLength(2);
  });

  it("shows the moment a device was last seen while its row holds the focus", async () => {
    atNow();
    show();
    await settle();

    const seen = within(rows()[0]!).getByText("1 minute ago");
    expect(seen.tagName).toBe("TIME");
    expect(seen.getAttribute("dateTime")).toBe(
      new Date((NOW_S - 60) * 1000).toISOString(),
    );
    const moment = seen.nextElementSibling!;
    expect(moment.textContent).toBe(exactly(NOW_S - 60));
    expect(moment.className).toContain("group-focus-within:block");
    expect(rows()[0]!.className).toContain("group");
  });
});

describe("the filters", () => {
  const FILTERS: [string, string, string[]][] = [
    ["Type", "Router", [LAMP_, PLUG_]],
    ["Type", "End device", [DOOR_, REMOTE_]],
    ["Power source", "Battery", [DOOR_, REMOTE_]],
    ["Power source", "Mains or DC", [LAMP_, PLUG_]],
    ["Availability", "Available", [LAMP_, DOOR_, REMOTE_]],
    ["Availability", "Unavailable", [HALL_, PLUG_]],
    ["Needs a look", "Low battery", [DOOR_]],
    ["Needs a look", "Weak link", [DOOR_]],
    ["Needs a look", "Firmware update", [LAMP_, PLUG_]],
    ["Needs a look", "Failed interview", [REMOTE_]],
  ];

  it.each(FILTERS)(
    "keeps the devices by %s: %s",
    async (filter, choice, kept) => {
      show();
      await settle();

      choose(filter, choice);
      expect(shownNames()).toEqual(kept);
      expect(screen.getByText(`${kept.length} of 5 devices`)).toBeTruthy();

      fireEvent.click(
        screen.getByRole("button", { name: "Clear the filters" }),
      );
      expect(shownNames()).toHaveLength(5);
      expect(routePath()).toBe("");
    },
  );

  it("keeps the sort and the filters in the page's route", async () => {
    show({ path: ["by-battery", "desc", "power-battery"] });
    await settle();

    expect(shownNames()).toEqual([REMOTE_, DOOR_]);
    choose("Needs a look", "Low battery");
    expect(routePath()).toBe("by-battery/desc/power-battery/attention-battery");
    expect(shownNames()).toEqual([DOOR_]);
  });

  it("searches the names, models, makers and IEEE addresses", async () => {
    show();
    await settle();
    const search = screen.getByRole("searchbox", {
      name: "Search the devices",
    });

    fireEvent.change(search, { target: { value: "kitchen" } });
    expect(shownNames()).toEqual([PLUG_]);
    fireEvent.change(search, { target: { value: "MCCGQ" } });
    expect(shownNames()).toEqual([DOOR_]);
    fireEvent.change(search, { target: { value: "ikea" } });
    expect(shownNames()).toEqual([REMOTE_]);
    fireEvent.change(search, { target: { value: "0x0017880108" } });
    expect(shownNames()).toEqual([LAMP_]);
    fireEvent.change(search, { target: { value: "sensor aqara" } });
    expect(shownNames()).toEqual([DOOR_]);

    fireEvent.keyDown(search, { key: "Escape" });
    expect(shownNames()).toHaveLength(5);
  });

  it("says when no device matches, and clears the search and the filters", async () => {
    show({ path: ["type-Router"] });
    await settle();

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "aqara" },
    });
    expect(screen.getByText("No device matches")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Clear the search and the filters" }),
    );
    expect(shownNames()).toHaveLength(5);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
});

describe("the summary", () => {
  it("counts the devices and what wants a look; each count shows those devices alone", async () => {
    show();
    await settle();

    const summary = screen.getByRole("list", {
      name: "The devices at a glance",
    });
    expect(
      within(summary)
        .getAllByRole("button")
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual([
      "Devices: 5",
      "Unavailable: 2",
      "Low battery: 1",
      "Weak link: 1",
      "Firmware update: 2",
      "Failed interview: 1",
    ]);
    const tile = (name: string) =>
      within(summary).getByRole("button", { name });

    fireEvent.click(tile("Unavailable: 2"));
    expect(shownNames()).toEqual([HALL_, PLUG_]);
    expect(tile("Unavailable: 2").getAttribute("aria-pressed")).toBe("true");
    expect(tile("Devices: 5").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(tile("Firmware update: 2"));
    expect(shownNames()).toEqual([LAMP_, PLUG_]);
    expect(routePath()).toBe("attention-update");
    expect(tile("Unavailable: 2").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(tile("Firmware update: 2"));
    expect(shownNames()).toHaveLength(5);
    expect(tile("Devices: 5").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(tile("Low battery: 1"));
    choose("Type", "End device");
    expect(tile("Low battery: 1").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(tile("Low battery: 1"));
    expect(routePath()).toBe("attention-battery");
    fireEvent.click(tile("Devices: 5"));
    expect(shownNames()).toHaveLength(5);
    expect(tile("Devices: 5").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the page's states", () => {
  it("waits for the devices while Zigbee2MQTT's status is on its way", async () => {
    show({ devices: [], status: new Promise(() => undefined) });
    await settle();

    expect(
      screen.getByRole("status", { name: "Loading the devices" }),
    ).toBeTruthy();
  });

  it("with no device, leads to the Pairing page", async () => {
    show({ devices: [] });
    await settle();

    expect(screen.getByText("No device has joined yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));
    expect(pagesOpened).toEqual([{ page: "pairing", path: [] }]);
  });

  it("says when Zigbee2MQTT is offline, and keeps the list", async () => {
    show({
      status: { ...ONLINE, online: false, problem: "Mosquitto is not running" },
    });
    await settle();

    const notice = screen.getByRole("status", {
      name: "Zigbee2MQTT is offline",
    });
    expect(notice.textContent).toContain("Mosquitto is not running");
    expect(shownNames()).toHaveLength(5);
  });

  it("says when Zigbee2MQTT's status did not come, and reads it again", async () => {
    show({ status: new Error("The hub did not answer") });
    await settle();

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Zigbee2MQTT's status did not come");
    expect(alert.textContent).toContain("The hub did not answer");
    const reads = () => log.filter((op) => op === "zigbee.status").length;
    expect(shownNames()).toHaveLength(5);
    const before = reads();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await settle();
    expect(reads()).toBe(before + 1);
  });

  it("shows the restart card while a change waits for Zigbee2MQTT to restart", async () => {
    show({ status: { ...ONLINE, restart_required: true } });
    await settle();

    expect(
      screen.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
    ).toBeTruthy();
  });
});

describe("on a phone", () => {
  it("shows a card for each device, with the device card's marks", async () => {
    show({ wide: false });
    await settle();

    expect(screen.queryByRole("table")).toBeNull();
    expect(shownNames()).toEqual([LAMP_, DOOR_, HALL_, PLUG_, REMOTE_]);
    const cards = [
      ...screen.getByRole("list", { name: "Zigbee devices" }).children,
    ] as HTMLElement[];
    const card = (name: string) =>
      cards.find((item) => within(item).queryByRole("button", { name }))!;

    const door = within(card(DOOR_)).getByRole("list", { name: "Device" });
    expect(within(door).getByText("12%").parentElement!.className).toContain(
      "text-warning",
    );
    expect(
      within(card(LAMP_)).getByRole("list", { name: "Status" }).textContent,
    ).toBe("Update available");
    expect(
      within(card(PLUG_)).getByRole("progressbar", { name: "Firmware update" }),
    ).toBeTruthy();
    expect(
      within(card(REMOTE_)).getByRole("list", { name: "Status" }).textContent,
    ).toBe("Interview failed");

    fireEvent.click(card(DOOR_));
    expect(opened).toEqual([{ entity: DOOR.id, at: null }]);
  });

  it("sorts and filters in a sheet", async () => {
    show({ wide: false });
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = screen.getByRole("dialog", { name: "Sort and filter" });
    choose("Sort by", "Link");
    fireEvent.click(within(sheet).getByRole("radio", { name: "Descending" }));
    choose("Power source", "Battery");
    expect(routePath()).toBe("by-link/desc/power-battery");
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    await settle();

    // The drawer leaves the page hidden while it closes, which jsdom never ends.
    expect(shownNames({ hidden: true })).toEqual([REMOTE_, DOOR_]);
    expect(screen.getByText("Sorted by Link, descending")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Filters: 1 set", hidden: true }),
    ).toBeTruthy();
  });
});

describe("the view in the route", () => {
  it("reads back each view it writes, and leaves out what it does not know", () => {
    const views: FleetView[] = [
      ALL_DEVICES,
      { ...ALL_DEVICES, sort: "seen", descending: true },
      {
        sort: "firmware",
        descending: false,
        type: "GreenPower",
        power: "mains",
        availability: "available",
        attention: "interview",
      },
    ];
    for (const view of views) expect(viewOf(placeOf(view))).toEqual(view);
    expect(viewOf(["by-colour", "type-Lamp", "elsewhere"])).toEqual(
      ALL_DEVICES,
    );
  });
});

function exactly(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString(intlTag("en"), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
