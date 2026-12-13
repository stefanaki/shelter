import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import PipewireUi from "./index";
import type { BluetoothState } from "./types.gen";

const BT = "pipewire.bluetooth";
const SONY = {
  address: "00:00:00:00:00:04",
  name: "Sony WH-1000XM5",
  paired: false,
  rssi: -48,
};
const BUDS = {
  address: "00:00:00:00:00:03",
  name: "REDMI Buds 8 Lite",
  paired: true,
  rssi: null,
};

const Page = PipewireUi.pages.find((p) => p.id === "bluetooth")!.view;

const HEADSET = "pipewire.headset";
const EDIFIER = {
  address: "00:00:00:00:00:02",
  name: "EDIFIER WH700NB Pro",
  output: HEADSET,
};
const headset = (connected: boolean) =>
  entity(
    HEADSET,
    "pipewire.output",
    {
      active: false,
      connected,
      connection: "bluetooth",
      connections: ["bluetooth"],
      features: { bluetooth: true },
      players: [],
    },
    { name: "EDIFIER WH700NB Pro" },
  );

const show = (value: BluetoothState, connected = false) => {
  const host = fakeHost([
    entity(BT, "pipewire.bluetooth", { ...value }, { name: "Bluetooth" }),
    headset(connected),
  ]);
  render(<Page connection="pipewire" />);
  return host;
};

test("before a scan the page says how to start, and Scan asks the hub to look", () => {
  const host = show({ scanning: false, devices: [], paired: [] });
  expect(screen.getByText("No audio devices paired")).toBeTruthy();
  expect(screen.getByText("No other audio devices found")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Scan" }));
  expect(host.calls[0]).toMatchObject({
    target: BT,
    op: "pipewire.bluetooth.scan",
    args: {},
  });
});

test("devices show as the scan finds them, with their signal", () => {
  const host = show({ scanning: true, devices: [SONY], paired: [] });
  expect(
    (screen.getByRole("button", { name: "Scanning…" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(screen.getByText("Strong signal")).toBeTruthy();

  act(() =>
    host.setValue(BT, { scanning: false, devices: [SONY, BUDS], paired: [] }),
  );
  expect(screen.getByText("REDMI Buds 8 Lite")).toBeTruthy();
  expect(screen.getByText("Paired · Not in range")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Scan" })).toBeTruthy();
});

test("adding a device pairs it, one device at a time", async () => {
  const host = show({ scanning: false, devices: [SONY, BUDS], paired: [] });

  fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0]!);
  expect(host.calls[0]).toMatchObject({
    target: BT,
    op: "pipewire.bluetooth.add",
    args: { address: SONY.address },
  });
  // A named device's output takes the name BlueZ gives, which the hub reads itself.
  expect(host.calls[0]!.args).toEqual({ address: SONY.address });
  expect(screen.getByRole("button", { name: "Pairing…" })).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled,
  ).toBe(true);

  await act(async () => host.calls[0]!.resolve());
  expect(screen.getAllByRole("button", { name: "Add" })).toHaveLength(2);
});

test("the page shows the Bluetooth entity of its own connection", () => {
  fakeHost([
    entity("den.bluetooth", "pipewire.bluetooth", {
      scanning: false,
      devices: [SONY],
    }),
  ]);
  render(<Page connection="den" />);
  expect(screen.getByText("Sony WH-1000XM5")).toBeTruthy();
});

test("paired devices come first: an output connects, disconnects and is forgotten", async () => {
  const host = show(
    {
      scanning: false,
      devices: [SONY, BUDS],
      paired: [
        EDIFIER,
        { address: BUDS.address, name: BUDS.name, output: null },
      ],
    },
    false,
  );
  const headings = screen.getAllByRole("heading").map((h) => h.textContent);
  expect(headings).toEqual(["Paired", "In range"]);
  expect(screen.getByText("EDIFIER WH700NB Pro")).toBeTruthy();
  expect(screen.getByText("Not connected")).toBeTruthy();
  // The buds are paired: listed once, among the paired, with Add.
  expect(screen.getAllByText("REDMI Buds 8 Lite")).toHaveLength(1);
  expect(screen.getByText("Paired, not added as an output")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(host.calls[0]).toMatchObject({
    target: HEADSET,
    op: "media.audio_output.connect",
    args: { connected: true },
  });
  await act(async () => host.calls[0]!.resolve());

  fireEvent.click(screen.getAllByRole("button", { name: "Forget" })[0]!);
  const dialog = screen.getByRole("alertdialog");
  expect(dialog.textContent).toContain("Forget EDIFIER WH700NB Pro?");
  fireEvent.click(within(dialog).getByRole("button", { name: "Forget" }));
  expect(host.calls[1]).toMatchObject({
    target: BT,
    op: "pipewire.bluetooth.forget",
    args: { address: EDIFIER.address },
  });
});

test("a connected output offers Disconnect, and says it is connected", () => {
  const host = show({ scanning: false, devices: [], paired: [EDIFIER] }, true);
  expect(screen.getByText("Connected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(host.calls[0]).toMatchObject({
    op: "media.audio_output.connect",
    args: { connected: false },
  });
});

test("a device that gives no name is an unknown device, never its address", () => {
  const NAMELESS = "00:00:00:00:00:07";
  const host = show({
    scanning: false,
    devices: [
      { address: "00:00:00:00:00:08", name: null, paired: false, rssi: -50 },
    ],
    paired: [{ address: NAMELESS, name: null, output: null }],
  });
  expect(screen.getAllByText("Unknown device")).toHaveLength(2);
  expect(document.body.textContent).not.toMatch(/00:00:00/);

  // Its output takes a name in the person's language, not the hub's.
  fireEvent.click(screen.getAllByRole("button", { name: "Add" })[1]!);
  expect(host.calls[0]).toMatchObject({
    op: "pipewire.bluetooth.add",
    args: { address: "00:00:00:00:00:08", name: "Bluetooth audio" },
  });

  fireEvent.click(screen.getByRole("button", { name: "Forget" }));
  expect(screen.getByRole("alertdialog").textContent).toContain(
    "Forget this device?",
  );
});
