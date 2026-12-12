import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  ConfirmDialog,
  OpenPageContext,
  ResponsiveDialog,
  useEntity,
  type Entity,
} from "@shelter/sdk";
import { Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import { zigbee } from "./calls";
import names from "../../tests/group_names.json";
import { BUTTONS, POWER } from "./bindings.fixtures";
import { BARE, DEVICE, FULL } from "./device.fixtures";
import ZigbeeUi from "./index";
import type { DeviceState, FirmwareUpdate } from "./types.gen";

let host: ReturnType<typeof fakeHost>;
// The rename reads the status once it opens, for the coordinator's address; the tests answer
// it where it matters.
const changes = () => host.calls.filter((call) => call.op !== "zigbee.status");
const sent = () =>
  changes().map(({ op, args, confirmed }) => ({ op, args, confirmed }));

const show = (
  value: DeviceState = FULL,
  more: {
    role?: "owner" | "guest";
    extra?: Partial<Entity>;
    close?(): void;
  } = {},
) => {
  host = fakeHost(
    [
      entity(
        DEVICE,
        "zigbee.device",
        { ...value },
        { name: "Hall", ...more.extra },
      ),
    ],
    { role: more.role ?? "owner" },
  );
  return render(<Detail ui={ZigbeeUi} id={DEVICE} close={more.close} />);
};
function InDialog({ closed }: { closed: boolean[] }) {
  const name = useEntity(DEVICE)?.name;
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => void closed.push(open)}
      title={name}
    >
      <Detail ui={ZigbeeUi} id={DEVICE} />
    </ResponsiveDialog>
  );
}
const showInDialog = () => {
  const closed: boolean[] = [];
  host = fakeHost(
    [entity(DEVICE, "zigbee.device", { ...FULL }, { name: "Hall" })],
    { role: "owner" },
  );
  render(<InDialog closed={closed} />);
  return closed;
};
const withUpdate = (update: FirmwareUpdate | null): DeviceState => ({
  ...FULL,
  info: { ...FULL.info, update },
});
const button = (name: string, within_: HTMLElement = document.body) =>
  within(within_).getByRole("button", { name }) as HTMLButtonElement;
const PORCH_IEEE = "0x00124b0000000099";
const COORDINATOR = "0x00124b0000000001";
const REFUSED: Record<string, string> = {
  long: "At most 100 characters",
  slash: "It cannot start or end with /",
  number:
    "It cannot end with / and a number, which Zigbee2MQTT reads as an endpoint",
  wildcard: "No + or #: MQTT reads them as wildcards",
  control: "No tabs or other control characters",
};
const offline: Partial<Entity> = {
  state: { value: { ...FULL }, status: "offline", at: 0 },
};

test("the detail says what the device is, its health, its address and its firmware", () => {
  show();
  expect(
    screen.getByText("Temperature, humidity and pressure sensor"),
  ).toBeTruthy();
  expect(screen.getByText("Aqara · WSDCGQ11LM")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Health" }).textContent).toBe(
    "Battery86%Link quality142 of 255, goodLast seen4 minutes ago",
  );
  const about = screen.getByRole("list", { name: "About" });
  expect(
    within(about)
      .getAllByRole("listitem")
      .map((row) => row.textContent),
  ).toEqual([
    "NameHall",
    "IEEE address0x00158d0001a2b3c4",
    "Role in the networkEnd device",
    "Power sourceBattery",
  ]);
  // The model by its name and description, never its id.
  expect(screen.queryByText(/lumi\.weather/)).toBeNull();
  const firmware = screen.getByRole("list", { name: "Firmware" });
  expect(within(firmware).getByText("3000-0001 · 20191205")).toBeTruthy();
  expect(within(firmware).getByText("Update available")).toBeTruthy();
  expect(within(firmware).getByText("0x00000017 → 0x00000019")).toBeTruthy();
});

test("a device Zigbee2MQTT does not know says so, and that its interview failed", () => {
  show(BARE);
  expect(screen.getByText("Unknown model")).toBeTruthy();
  const marks = screen.getByRole("list", { name: "Status" });
  expect(marks.textContent).toBe(
    "Not supported by Zigbee2MQTTInterview failed",
  );
  expect(screen.getByText("Router")).toBeTruthy();
  expect(screen.getByText("No updates over the air")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Check" })).toBeNull();
  // It cannot identify itself.
  expect(screen.queryByRole("button", { name: "Identify" })).toBeNull();
});

for (const { name, op, pending, done, failed } of [
  {
    name: "Identify",
    op: "zigbee.device.identify",
    pending: "Sending…",
    done: "Sent: watch for it to blink or beep",
    failed: "Not sent",
  },
  {
    name: "Interview",
    op: "zigbee.device.interview",
    pending: "Interviewing…",
    done: "Interview finished",
    failed: "Interview failed",
  },
  {
    name: "Configure",
    op: "zigbee.device.configure",
    pending: "Configuring…",
    done: "Configured",
    failed: "Not configured",
  },
]) {
  test(`${name} says that it runs, then how it ended`, async () => {
    show();
    const maintenance = screen.getByRole("list", { name: "Maintenance" });
    const run = button(name, maintenance);
    fireEvent.click(run);
    expect(sent()).toEqual([{ op, args: {}, confirmed: false }]);
    expect(run.disabled).toBe(true);
    // Read out as it changes.
    expect(
      within(maintenance).getByText(pending).closest('[role="status"]'),
    ).toBeTruthy();
    await act(async () => changes()[0]!.resolve(null));
    expect(within(maintenance).getByText(done)).toBeTruthy();
    expect(run.disabled).toBe(false);
    fireEvent.click(run);
    await act(async () => changes()[1]!.reject("no answer"));
    expect(within(maintenance).getByText(failed)).toBeTruthy();
  });
}

test("an unavailable device's actions wait for it, but it can still be removed", () => {
  show(FULL, { extra: offline });
  const maintenance = screen.getByRole("list", { name: "Maintenance" });
  for (const name of ["Identify", "Interview", "Configure"])
    expect(button(name, maintenance).disabled).toBe(true);
  expect(button("Update").disabled).toBe(true);
  expect(button("Remove").disabled).toBe(false);
});

test("a rename is checked as the hub checks it, sent, and back to the name once done", async () => {
  showInDialog();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "   " } });
  expect(screen.getByRole("alert").textContent).toBe("A name is needed");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(button("Save"));
  fireEvent.change(input, { target: { value: "x".repeat(101) } });
  expect(screen.getByRole("alert").textContent).toBe("At most 100 characters");
  fireEvent.submit(input);
  expect(sent()).toEqual([]);
  fireEvent.change(input, { target: { value: "  Hallway " } });
  fireEvent.submit(input);
  expect(sent()).toEqual([
    { op: "zigbee.device.rename", args: { name: "Hallway" }, confirmed: false },
  ]);
  expect(button("Save").getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole("dialog", { name: "Hallway" })).toBeTruthy();
  await act(async () => changes()[0]!.resolve(null));
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  expect(
    within(screen.getByRole("list", { name: "About" })).getByText("Hallway"),
  ).toBeTruthy();
  expect(document.activeElement).toBe(button("Rename"));
});

test("a rename refuses a name as Zigbee2MQTT refuses a group's, and one it finds another device or a group by", () => {
  const porch = { ...FULL, info: { ...FULL.info, ieee_address: PORCH_IEEE } };
  host = fakeHost(
    [
      entity(DEVICE, "zigbee.device", { ...FULL }, { name: "Hall" }),
      // An id that says nothing of the address: the state does.
      entity("zigbee.porch", "zigbee.device", { ...porch }, { name: "Porch" }),
      entity(
        "zigbee.group-3",
        "zigbee.group",
        { group_id: 3, kind: null, members: [] },
        { name: "Downstairs" },
      ),
    ],
    { role: "owner" },
  );
  render(<Detail ui={ZigbeeUi} id={DEVICE} />);
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  for (const { name, why } of names.refused) {
    fireEvent.change(input, { target: { value: name } });
    if (why === "empty") continue; // "   " above: the field trims it
    expect(screen.getByRole("alert").textContent, name).toBe(REFUSED[why]);
  }
  for (const name of ["Porch", PORCH_IEEE, "Downstairs", "3"]) {
    fireEvent.change(input, { target: { value: name } });
    expect(screen.getByRole("alert").textContent, name).toBe(
      "A device or a group has this name",
    );
    fireEvent.submit(input);
  }
  for (const name of names.accepted) {
    fireEvent.change(input, { target: { value: name } });
    expect(screen.queryByRole("alert"), name).toBeNull();
  }
  expect(sent()).toEqual([]);
});

test("a rename refuses the coordinator's name in any case, and its address once the status gives it", async () => {
  show();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  for (const name of ["Coordinator", "coordinator"]) {
    fireEvent.change(input, { target: { value: name } });
    expect(screen.getByRole("alert").textContent, name).toBe(
      "A device or a group has this name",
    );
  }
  fireEvent.change(input, { target: { value: COORDINATOR } });
  expect(screen.queryByRole("alert")).toBeNull();

  const status = host.calls.find((call) => call.op === "zigbee.status")!;
  await act(async () =>
    status.resolve({
      online: true,
      problem: null,
      restart_required: false,
      restarting: false,
      coordinator: COORDINATOR,
    }),
  );
  fireEvent.change(input, { target: { value: "Hallway" } });
  fireEvent.change(input, { target: { value: COORDINATOR } });
  expect(screen.getByRole("alert").textContent).toBe(
    "A device or a group has this name",
  );
  expect(sent()).toEqual([]);
});

test("a refused rename puts the old name back, stays open with its name, and says it was not renamed", async () => {
  showInDialog();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "Hallway" } });
  fireEvent.submit(input);
  expect(screen.getByRole("dialog", { name: "Hallway" })).toBeTruthy();
  await act(async () => changes()[0]!.reject("name taken"));
  expect(screen.getByRole("dialog", { name: "Hall" })).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Not renamed");
  expect((input as HTMLInputElement).value).toBe("Hallway");
  fireEvent.click(button("Cancel"));
  expect(
    within(screen.getByRole("list", { name: "About" })).getByText("Hall"),
  ).toBeTruthy();
  expect(document.activeElement).toBe(button("Rename"));
});

test("Escape cancels a rename and keeps the detail open, then closes it", () => {
  const closed = showInDialog();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "Hallway" } });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  expect(closed).toEqual([]);
  expect(sent()).toEqual([]);
  expect(document.activeElement).toBe(button("Rename"));
  // The focus shows the Rename button's tooltip: Escape closes it, then the detail.
  fireEvent.keyDown(button("Rename"), { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(closed).toEqual([]);
  fireEvent.keyDown(button("Rename"), { key: "Escape" });
  expect(closed).toEqual([false]);
});

test("Escape waits while a rename is saved", async () => {
  const closed = showInDialog();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "Hallway" } });
  fireEvent.submit(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByRole("textbox", { name: "Name" })).toBe(input);
  expect(closed).toEqual([]);
  await act(async () => changes()[0]!.resolve(null));
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
});

test("a name of 100 emoji is 100 characters, as the hub counts them", () => {
  show();
  fireEvent.click(button("Rename"));
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "🏠".repeat(100) } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.change(input, { target: { value: "🏠".repeat(101) } });
  expect(screen.getByRole("alert").textContent).toBe("At most 100 characters");
});

test("the same name again closes the rename without a call", () => {
  show();
  fireEvent.click(button("Rename"));
  fireEvent.submit(screen.getByRole("textbox", { name: "Name" }));
  expect(sent()).toEqual([]);
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
});

test("removing asks first, with its options, and closes the detail once done", async () => {
  const close = vi.fn();
  show(FULL, { close });
  fireEvent.click(button("Remove"));
  const dialog = screen.getByRole("alertdialog", { name: "Remove Hall?" });
  const force = within(dialog).getByRole("switch", { name: "Force" });
  const block = within(dialog).getByRole("switch", { name: "Block" });
  expect(force.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(block);
  fireEvent.click(button("Remove", dialog));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.remove",
      args: { force: false, block: true },
      confirmed: true,
    },
  ]);
  await act(async () => changes()[0]!.resolve(null));
  expect(close).toHaveBeenCalled();
  expect(host.notices).toEqual(["Hall removed"]);
});

test("removing an unavailable device forces it by default, and a refusal keeps the detail", async () => {
  const close = vi.fn();
  show(FULL, { extra: offline, close });
  fireEvent.click(button("Remove"));
  const dialog = screen.getByRole("alertdialog");
  expect(
    within(dialog)
      .getByRole("switch", { name: "Force" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  fireEvent.click(button("Remove", dialog));
  await waitFor(() => expect(changes()).toHaveLength(1));
  await act(async () => changes()[0]!.reject("refused"));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("alertdialog")).toBeTruthy();
});

test("a firmware check says what it found, and that it failed", async () => {
  show(withUpdate({ state: "idle", installed_version: 0x19 }));
  const firmware = screen.getByRole("list", { name: "Firmware" });
  expect(within(firmware).getByText("Up to date")).toBeTruthy();
  expect(within(firmware).getByText("Image 0x00000019")).toBeTruthy();
  fireEvent.click(button("Check", firmware));
  expect(sent()).toEqual([
    { op: "zigbee.device.check_firmware", args: {}, confirmed: false },
  ]);
  expect(within(firmware).getByText("Checking…")).toBeTruthy();
  await act(async () =>
    changes()[0]!.resolve({
      update_available: true,
      release_notes: "Fixes the humidity drift.",
    }),
  );
  expect(within(firmware).getByText("A newer image is available")).toBeTruthy();
  expect(within(firmware).getByText("Fixes the humidity drift.")).toBeTruthy();
  fireEvent.click(button("Check", firmware));
  await act(async () => changes()[1]!.reject("timed out"));
  expect(within(firmware).getByText("Check failed")).toBeTruthy();
  expect(within(firmware).queryByText("Fixes the humidity drift.")).toBeNull();
});

test("an update asks first, says a battery device takes it at its next check-in, and tells it started", async () => {
  show();
  fireEvent.click(button("Update"));
  const dialog = screen.getByRole("alertdialog", {
    name: "Update the firmware of Hall?",
  });
  expect(dialog.textContent).toContain(
    "A battery device takes the update when it next checks in.",
  );
  fireEvent.click(button("Update", dialog));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(sent()).toEqual([
    { op: "zigbee.device.update_firmware", args: {}, confirmed: true },
  ]);
  await act(async () => changes()[0]!.resolve({ scheduled: true }));
  expect(host.notices).toEqual([
    "Hall: firmware update scheduled for its next check-in",
  ]);
});

test("an operation with no arguments takes none, in a call and in its confirmation", () => {
  const typeErrors = () => {
    void zigbee.call("zigbee.hall", "zigbee.device.update_firmware", {});
    void zigbee.call("zigbee.hall", "zigbee.device.update_firmware", {
      // @ts-expect-error: the update takes no argument
      force: true,
    });
    return (
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Update?"
        operations={zigbee}
        target="zigbee.hall"
        op="zigbee.device.update_firmware"
        // @ts-expect-error: the update takes no argument
        args={{ force: true }}
      />
    );
  };
  expect(typeErrors).toBeTypeOf("function");
});

test("an update the hub starts at once says it started", async () => {
  show(withUpdate({ state: "available" }));
  fireEvent.click(button("Update"));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(button("Update", dialog));
  await waitFor(() => expect(changes()).toHaveLength(1));
  await act(async () => changes()[0]!.resolve({ scheduled: false }));
  expect(host.notices).toEqual(["Hall: firmware update started"]);
});

test("a refused update keeps its question open, with no notice of a start", async () => {
  show();
  fireEvent.click(button("Update"));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(button("Update", dialog));
  await waitFor(() => expect(changes()).toHaveLength(1));
  await act(async () => changes()[0]!.reject("no image"));
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  expect(host.notices).toEqual(["Error: no image"]);
});

test("a refused stop says the update was not stopped", async () => {
  show(withUpdate({ state: "updating", progress: 30 }));
  const firmware = screen.getByRole("list", { name: "Firmware" });
  fireEvent.click(button("Stop", firmware));
  await act(async () => changes()[0]!.reject("too late"));
  expect(within(firmware).getByText("Not stopped")).toBeTruthy();
  expect(button("Stop", firmware).disabled).toBe(false);
});

test("an update that runs shows its progress and stops; a scheduled one cancels", async () => {
  const view = show(
    withUpdate({ state: "updating", progress: 30, remaining: 1500 }),
  );
  const firmware = screen.getByRole("list", { name: "Firmware" });
  expect(within(firmware).getByRole("progressbar")).toBeTruthy();
  expect(within(firmware).queryByRole("button", { name: "Check" })).toBeNull();
  fireEvent.click(button("Stop", firmware));
  expect(sent()).toEqual([
    { op: "zigbee.device.abort_firmware", args: {}, confirmed: false },
  ]);
  expect(within(firmware).getByText("Stopping…")).toBeTruthy();
  await act(async () => changes()[0]!.resolve(null));
  act(() => host.setValue(DEVICE, { ...withUpdate({ state: "idle" }) }));
  expect(within(firmware).getByText("Stopped")).toBeTruthy();
  view.unmount();
  show(withUpdate({ state: "scheduled" }));
  expect(
    screen.getByText("It starts when the device next checks in."),
  ).toBeTruthy();
  fireEvent.click(button("Cancel"));
  expect(sent()).toEqual([
    { op: "zigbee.device.abort_firmware", args: {}, confirmed: false },
  ]);
  expect(screen.getByText("Cancelling…")).toBeTruthy();
  await act(async () => changes()[0]!.resolve(null));
  act(() => host.setValue(DEVICE, { ...withUpdate({ state: "available" }) }));
  expect(screen.getByText("Cancelled")).toBeTruthy();
});

test("a scheduled update cancels while the sleeping device is unavailable", () => {
  show(withUpdate({ state: "scheduled" }), {
    extra: {
      state: {
        value: { ...withUpdate({ state: "scheduled" }) },
        status: "offline",
        at: 0,
      },
    },
  });
  expect(button("Cancel").disabled).toBe(false);
});

test("a device described while unavailable keeps its name, its rename and its removal", async () => {
  show(FULL, { extra: { state: null } });
  expect(screen.getByText("Unavailable")).toBeTruthy();
  expect(
    screen.getByText("Its facts come back when it reports again."),
  ).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Firmware" })).toBeNull();
  fireEvent.click(button("Rename"));
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Hallway" },
  });
  fireEvent.submit(screen.getByRole("textbox", { name: "Name" }));
  expect(sent()).toEqual([
    { op: "zigbee.device.rename", args: { name: "Hallway" }, confirmed: false },
  ]);
  await act(async () => changes()[0]!.resolve(null));
  fireEvent.click(button("Remove"));
  const dialog = screen.getByRole("alertdialog", { name: "Remove Hallway?" });
  expect(
    within(dialog)
      .getByRole("switch", { name: "Force" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

test("the IEEE address copies, and says whether it did", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  try {
    show();
    fireEvent.click(button("Copy the IEEE address"));
    expect(writeText).toHaveBeenCalledWith("0x00158d0001a2b3c4");
    await waitFor(() => expect(host.notices).toEqual(["IEEE address copied"]));
    writeText.mockImplementationOnce(() => Promise.reject(new Error("no")));
    fireEvent.click(button("Copy the IEEE address"));
    await waitFor(() =>
      expect(host.notices).toEqual(["IEEE address copied", "Not copied"]),
    );
  } finally {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

test("the IEEE address has no copy button where the page has no clipboard", () => {
  vi.stubGlobal("isSecureContext", false);
  try {
    show();
    expect(
      screen.queryByRole("button", { name: "Copy the IEEE address" }),
    ).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a guest sees the device's facts and firmware, and no way to change it", () => {
  show(FULL, { role: "guest" });
  expect(screen.getByRole("list", { name: "Health" })).toBeTruthy();
  expect(screen.getByText("Update available")).toBeTruthy();
  for (const name of [
    "Rename",
    "Check",
    "Update",
    "Identify",
    "Interview",
    "Remove",
  ])
    expect(screen.queryByRole("button", { name })).toBeNull();
  expect(screen.queryByRole("list", { name: "Maintenance" })).toBeNull();
  expect(
    screen.getByText(
      "Only an owner renames, maintains, updates or removes a device.",
    ),
  ).toBeTruthy();
});

test("a device that binds leads an owner to its bindings, by its address", () => {
  const opened: string[] = [];
  const v: DeviceState = { ...FULL, endpoints: [BUTTONS, POWER] };
  host = fakeHost(
    [entity(DEVICE, "zigbee.device", { ...v }, { name: "Hall" })],
    {
      role: "owner",
    },
  );
  render(
    <OpenPageContext
      value={(page, path = []) => void opened.push([page, ...path].join("/"))}
    >
      <Detail ui={ZigbeeUi} id={DEVICE} />
    </OpenPageContext>,
  );
  const bindings = screen.getByRole("list", { name: "Bindings" });
  // Its bindings point at devices this client does not list: their addresses stand in.
  expect(bindings.textContent).toContain("3 bindings · To ");
  fireEvent.click(
    within(bindings).getByRole("button", { name: "Open bindings" }),
  );
  expect(opened).toEqual([`groups/bindings/${FULL.info.ieee_address}`]);
});

test("a device that does not bind, and a guest, have no way to bindings", () => {
  show();
  expect(screen.queryByRole("list", { name: "Bindings" })).toBeNull();
  show({ ...FULL, endpoints: [BUTTONS] }, { role: "guest" });
  expect(screen.queryByRole("list", { name: "Bindings" })).toBeNull();
});
