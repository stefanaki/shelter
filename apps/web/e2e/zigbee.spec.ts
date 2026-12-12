import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("the network map draws the mesh, and a node opens its device", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.network", { cards: true });
  const mesh = page.getByRole("group", { name: "Zigbee mesh" });
  await expect(mesh.getByRole("group", { name: "Coordinator" })).toBeVisible();
  await expect(page.getByText("Routers: 4 · End devices: 8")).toBeVisible();
  // A device the hub does not know is named as such; the devices the scan missed are
  // listed beside the map, and the legend is in it from md.
  await expect(
    mesh.getByRole("group", { name: "Unknown device, End device" }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: /^Not on the map: \d+$/ }),
  ).toContainText("Blind");
  await expect(page.getByText("React Flow")).toHaveCount(0);
  await checkScreen(page, "network-map");

  // A phone shows no facts, which would cover its view, and starts at the coordinator.
  const wide = (page.viewportSize()?.width ?? 0) >= 768;
  if (wide) {
    await mesh.getByRole("group", { name: "Ceiling, Router" }).hover();
    const facts = mesh.getByRole("region", { name: "Ceiling" });
    await expect(facts).toContainText("Router · 9290022166 · Philips");
    await expect(facts.getByRole("list", { name: "Neighbours" })).toContainText(
      "Coordinator168",
    );
    await checkScreen(page, "network-map-hover");
  }

  await mesh.getByRole("group", { name: "Ceiling, Router" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
});

test("the network map as lists", async ({ page }) => {
  await openShell(page, "/#/page/zigbee.network/list", { cards: true });
  await expect(page.getByRole("list", { name: "Routers: 4" })).toBeVisible();
  await expect(
    page.getByRole("list", { name: /^Not on the map: \d+$/ }),
  ).toContainText("Blind");
  await checkScreen(page, "network-map-list");

  await page.getByRole("button", { name: /^Stairs/ }).click();
  await expect(page.getByRole("dialog", { name: "Stairs" })).toBeVisible();
});

test("the pairing page opens the network, and the simulator's door sensor joins", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.pairing", { cards: true });
  await expect(
    page.getByRole("heading", { name: "The network is closed" }),
  ).toBeVisible();
  await expect(page.getByText("No device has joined yet")).toBeVisible();
  await checkScreen(page, "pairing-closed");

  await page.getByRole("button", { name: "Open the network" }).click();
  await expect(
    page.getByRole("heading", { name: "The network is open" }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText("4:14");

  // The page reads the joins every few seconds while the network is open.
  const joins = page.getByRole("list", { name: "Joining devices" });
  await expect(joins.getByText("Interviewing", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(joins.getByText("Paired", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(joins.getByRole("heading", { name: "Back door" })).toBeVisible();
  await expect(joins).toContainText("MCCGQ11LM · Aqara");
  await checkScreen(page, "pairing-joined");

  await joins.getByRole("button", { name: "Open the device" }).click();
  await expect(page.getByRole("dialog", { name: "Back door" })).toBeVisible();
});

test("the pairing page opens the network through one router", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.pairing", { cards: true });
  await page.getByRole("combobox", { name: "Join through" }).click();
  await page.getByRole("option", { name: "Repeater (default)" }).click();
  await page.getByRole("button", { name: "Open the network" }).click();

  await expect(
    page.getByText(/New devices near Repeater \(default\) can join until/),
  ).toBeVisible();
});

test("an install code is checked as typed, and added", async ({ page }) => {
  await openShell(page, "/#/page/zigbee.pairing", { cards: true });
  const form = page.getByRole("region", { name: "Install code" });
  const code = form.getByRole("textbox", { name: "Code" });
  await code.fill("Z:0017880109ABCDEF$I:83FED340");
  await code.blur();
  await expect(form.getByRole("alert")).toHaveText(
    "Its key is not 6, 8, 12 or 16 bytes in hex, with its CRC or without it.",
  );
  await form.evaluate((section) => section.scrollIntoView({ block: "start" }));
  await checkScreen(page, "install-code-invalid");

  await code.fill(
    "0017880109ABCDEF|83FE-D340-7A93-9723 A5C6-39B2-6916-D505 C3B5",
  );
  await expect(form).toContainText("Reads as the code of 0x0017880109abcdef");
  await form.getByRole("button", { name: "Add the code" }).click();
  const added = form.getByRole("status", {
    name: "Install code added for 0x0017880109abcdef",
  });
  await expect(added).toBeVisible();
  await form.evaluate((section) => section.scrollIntoView({ block: "start" }));
  await checkScreen(page, "install-code-added");

  await added.getByRole("button", { name: "To Open the network" }).click();
  await expect(
    page.getByRole("button", { name: "Open the network", exact: true }),
  ).toBeFocused();
});

test("while a change waits, the card restarts Zigbee2MQTT once confirmed, and follows it until it is back", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.pairing", {
    cards: true,
    restartWaits: true,
  });
  const waiting = page.getByRole("region", {
    name: "Zigbee2MQTT waits for a restart",
  });
  await expect(waiting).toContainText(
    "Every device is out of reach until Zigbee2MQTT is back",
  );
  await checkScreen(page, "restart-waiting");

  await waiting.getByRole("button", { name: "Restart" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Restart Zigbee2MQTT?",
  });
  await checkScreen(page, "restart-confirm");
  await dialog.getByRole("button", { name: "Restart" }).click();

  const running = page.getByRole("region", {
    name: "Restarting Zigbee2MQTT…",
  });
  await expect(running).toContainText("0:00 of up to 1:30");
  await expect(
    running.getByRole("heading", { name: "Restarting Zigbee2MQTT…" }),
  ).toBeFocused();
  await checkScreen(page, "restart-running");

  const back = page.getByRole("region", { name: "Zigbee2MQTT is back" });
  await expect(back).toBeVisible({ timeout: 15_000 });
  await checkScreen(page, "restart-back");
  await back.getByRole("button", { name: "Dismiss" }).click();
  await expect(back).toBeHidden();
});

test("the network map shows the restart card while a change waits", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.network", {
    cards: true,
    restartWaits: true,
  });
  await expect(
    page.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
  ).toBeVisible();
});

test("the devices page lists the devices, sorts and filters them, and opens one", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.devices", { cards: true });
  const summary = page.getByRole("list", { name: "The devices at a glance" });
  await expect(
    summary.getByRole("button", { name: /^Devices: / }),
  ).toBeVisible();
  await checkScreen(page, "devices");

  const wide = (page.viewportSize()?.width ?? 0) >= 1280;
  if (wide) {
    const table = page.getByRole("table", { name: "Zigbee devices" });
    const battery = table.getByRole("columnheader", { name: "Battery" });
    await battery.getByRole("button").click();
    await expect(battery).toHaveAttribute("aria-sort", "ascending");
    await expect(page).toHaveURL(/zigbee\.devices\/by-battery$/);
    await checkScreen(page, "devices-by-battery");
  } else {
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Sort and filter" });
    await sheet.getByRole("combobox", { name: "Sort by" }).click();
    await page.getByRole("option", { name: "Battery" }).click();
    await checkScreen(page, "devices-sheet");
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("Sorted by Battery, ascending")).toBeVisible();
  }

  await summary.getByRole("button", { name: /^Low battery: / }).click();
  await expect(page).toHaveURL(/attention-battery$/);
  await expect(page.getByText(/^\d+ of \d+ devices$/)).toBeVisible();
  await checkScreen(page, "devices-low-battery");

  await page
    .getByRole("searchbox", { name: "Search the devices" })
    .fill("nothing like it");
  await expect(page.getByText("No device matches")).toBeVisible();
  await page
    .getByRole("button", { name: "Clear the search and the filters" })
    .click();

  const list = wide
    ? page.getByRole("table", { name: "Zigbee devices" })
    : page.getByRole("list", { name: "Zigbee devices" });
  await list
    .getByRole("button", { name: "Pantry sensor (default)", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Pantry sensor (default)" }),
  ).toBeVisible();
});

test("the devices page shows the restart card while a change waits", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.devices", {
    cards: true,
    restartWaits: true,
  });
  await expect(
    page.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
  ).toBeVisible();
});

// Greek's column headers and values are the widest of the shell's languages.
const TABLE_WORDS = [
  {
    locale: "en",
    sidebar: "Toggle the sidebar",
    table: "Zigbee devices",
    suffix: "",
  },
  {
    locale: "el",
    sidebar: "Εναλλαγή πλαϊνής στήλης",
    table: "Συσκευές Zigbee",
    suffix: "-el",
  },
];

for (const words of TABLE_WORDS) {
  test(`the devices table fits beside the open sidebar from 1366 px, and cards come below it (${words.locale})`, async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "desktop", "one desktop at a time");
    await page.addInitScript((locale) => {
      localStorage.setItem("shelter.locale", locale);
    }, words.locale);
    await page.setViewportSize({ width: 1366, height: 900 });
    await openShell(page, "/#/page/zigbee.devices", { cards: true });
    await page.getByRole("button", { name: words.sidebar }).click();
    const table = page.getByRole("table", { name: words.table });
    await expect(table).toBeVisible();
    // The device's column keeps room for a name beside the six that fit their values.
    const device = table.getByRole("columnheader").first();
    expect((await device.boundingBox())!.width).toBeGreaterThanOrEqual(200);
    await checkScreen(page, `devices-1366-sidebar${words.suffix}`);

    await page.setViewportSize({ width: 1365, height: 900 });
    await expect(page.getByRole("table")).toBeHidden();
    await expect(page.getByRole("list", { name: words.table })).toBeVisible();
    await checkScreen(page, `devices-1365-sidebar${words.suffix}`);
  });
}

test("the groups page creates a group, and the simulator's two-gang switch joins it by its endpoint's name", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.groups", { zigbeeGroups: true });
  const downstairs = page.getByRole("region", { name: "Downstairs" });
  await expect(downstairs).toContainText("On · 71% · 2700 K");
  await expect(downstairs).toContainText("2 members · Lights");
  await expect(downstairs).not.toContainText("ID 1");
  await checkScreen(page, "groups");

  await page.getByRole("button", { name: "New group" }).click();
  const create = page.getByRole("dialog", { name: "New group" });
  await expect(
    create.getByRole("textbox", { name: "Group ID (optional)" }),
  ).toHaveAttribute("placeholder", "Next free: 2");
  await create
    .getByRole("textbox", { name: "Group name" })
    .fill("Kitchen switch");
  await create.getByRole("textbox", { name: "Group ID (optional)" }).click();
  await expect(
    create.getByText("A device or a group has this name"),
  ).toBeVisible();
  await checkScreen(page, "groups-new");
  await create.getByRole("textbox", { name: "Group name" }).fill("Worktop");
  await create.getByRole("button", { name: "Create group" }).click();

  const worktop = page.getByRole("region", { name: "Worktop" });
  await expect(worktop.getByRole("heading", { name: "Worktop" })).toBeFocused();
  await worktop.getByRole("button", { name: "Add lights or switches" }).click();
  const picker = page.getByRole("dialog", { name: "Add to Worktop" });
  await expect(
    picker.getByRole("list", { name: "Lights and switches" }),
  ).toContainText("Washing machine");
  await checkScreen(page, "groups-picker");
  await picker
    .getByRole("searchbox", { name: "Search the lights and switches" })
    .fill("left");
  await expect(
    picker.getByRole("list", { name: "Endpoints of Kitchen switch" }),
  ).toContainText("left · endpoint 1");
  await checkScreen(page, "groups-picker-left");
  await picker.getByRole("button", { name: "Add Kitchen switch left" }).click();
  await expect(
    picker.getByRole("button", { name: "Kitchen switch left is in the group" }),
  ).toBeFocused();
  await expect(picker.getByRole("status")).toHaveText(
    "Kitchen switch left is in the group",
  );
  await picker.getByRole("button", { name: "Done" }).click();

  await expect(
    worktop.getByRole("list", { name: "Members of Worktop" }),
  ).toContainText("Kitchen switchleft · endpoint 1Off");
  await expect(worktop).toContainText("1 member · Switches");
  await checkScreen(page, "groups-joined");
});

test("the groups page shows the restart card while a change waits", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.groups", {
    zigbeeGroups: true,
    restartWaits: true,
  });
  await expect(
    page.getByRole("region", { name: "Zigbee2MQTT waits for a restart" }),
  ).toBeVisible();
});

test("the bindings tab shows the simulator's remote's bindings, and unbinds one once confirmed", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.groups/bindings", {
    zigbeeGroups: true,
  });
  const sources = page.getByRole("list", { name: "Devices that bind" });
  await expect(sources).toContainText(
    "Bedside remote324131092621 · Philips2 bindings · To Hall bulb, Downstairs",
  );
  await checkScreen(page, "bindings");

  await sources.getByRole("button", { name: "Bedside remote" }).click();
  const buttons = page.getByRole("region", { name: "ep1 · endpoint 1" });
  await expect(
    buttons.getByRole("list", { name: "Bindings of ep1 · endpoint 1" }),
  ).toContainText("On/OffLevel controltoHall bulbEndpoint 1");
  await expect(
    page.getByRole("note", {
      name: "Bedside remote sleeps to save its battery",
    }),
  ).toBeVisible();
  await checkScreen(page, "bindings-remote");

  await buttons
    .getByRole("button", { name: "Unbind ep1 · endpoint 1 from Hall bulb" })
    .click();
  const ask = page.getByRole("alertdialog", { name: "Unbind from Hall bulb?" });
  await expect(ask).toContainText(
    "stops sending On/Off and Level control to Hall bulb directly",
  );
  await checkScreen(page, "bindings-unbind");
  await ask.getByRole("button", { name: "Unbind" }).click();

  await expect(
    buttons.getByRole("button", {
      name: "Unbind ep1 · endpoint 1 from Hall bulb",
    }),
  ).toHaveCount(0);
  await expect(
    buttons.getByRole("button", {
      name: "Unbind ep1 · endpoint 1 from Downstairs",
    }),
  ).toBeFocused();
  await checkScreen(page, "bindings-unbound");
});

test("the bind form binds the simulator's remote to a light, which then unbinds", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.groups/bindings/0x00158d000100000c", {
    zigbeeGroups: true,
  });
  await page
    .getByRole("button", { name: "Bind Bedside remote to a device or a group" })
    .click();
  const form = page.getByRole("dialog", { name: "Bind Bedside remote" });
  await expect(form).toContainText(
    "Step 1 of 2 · Choose the device or group it controls",
  );
  await expect(
    form.getByRole("searchbox", { name: "Search the devices and groups" }),
  ).toBeFocused();
  await checkScreen(page, "bind-target");

  await form
    .getByRole("searchbox", { name: "Search the devices and groups" })
    .fill("lamp");
  await form.getByRole("button", { name: "Bind to Living room lamp" }).click();
  await expect(form.getByRole("checkbox", { name: "On/Off" })).toBeChecked();
  await expect(
    form.getByRole("checkbox", { name: "Scenes" }),
  ).not.toBeChecked();
  await expect(form).toContainText(
    "Bedside remote will control Living room lamp directly: On/Off and Level control.",
  );
  await expect(
    form.getByRole("note", { name: "Wake Bedside remote first" }),
  ).toBeVisible();
  await checkScreen(page, "bind-clusters");
  await form.getByRole("button", { name: "Bind", exact: true }).click();

  await expect(form).toBeHidden();
  const buttons = page.getByRole("region", { name: "ep1 · endpoint 1" });
  await expect(
    buttons.getByRole("list", { name: "Bindings of ep1 · endpoint 1" }),
  ).toContainText("On/OffLevel controltoLiving room lampEndpoint 11");
  await checkScreen(page, "bind-bound");

  await buttons
    .getByRole("button", {
      name: "Unbind ep1 · endpoint 1 from Living room lamp",
    })
    .click();
  await page
    .getByRole("alertdialog", { name: "Unbind from Living room lamp?" })
    .getByRole("button", { name: "Unbind" })
    .click();
  await expect(
    buttons.getByRole("button", {
      name: "Unbind ep1 · endpoint 1 from Living room lamp",
    }),
  ).toHaveCount(0);
});

test("a device's detail leads to its bindings, and its bindings to its detail", async ({
  page,
}) => {
  await openShell(page, "/#/page/zigbee.groups/bindings/0x00158d000100000c", {
    zigbeeGroups: true,
  });
  await page.getByRole("button", { name: "Open device" }).click();
  const detail = page.getByRole("dialog", { name: "Bedside remote" });
  const bindings = detail.getByRole("list", { name: "Bindings" });
  await expect(bindings).toContainText("2 bindings · To Hall bulb, Downstairs");
  await bindings.getByRole("button", { name: "Open bindings" }).click();
  await expect(detail).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Bedside remote" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Bindings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});
