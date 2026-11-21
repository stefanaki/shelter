import { act, fireEvent, render, screen } from "@testing-library/react";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import PipewireUi from "./index";

const BT = "pipewire.bluetooth";
const PAGE = { id: BT, connection: "pipewire", title: "Bluetooth", icon: "bluetooth", entities: [BT], queries: [] };
const SONY = { address: "00:00:00:00:00:04", name: "Sony WH-1000XM5", paired: false, rssi: -48 };
const BUDS = { address: "00:00:00:00:00:03", name: "REDMI Buds 8 Lite", paired: true, rssi: null };

const show = (value: Record<string, unknown>) => {
  const host = fakeHost([entity(BT, "pipewire.bluetooth", value, { name: "Bluetooth" })], { pages: [PAGE] });
  render(<>{PipewireUi.page!({ page: BT, surface: "mobile" })}</>);
  return host;
};

test("before a scan the page says how to start, and Scan asks the hub to look", () => {
  const host = show({ scanning: false, devices: [] });
  expect(screen.getByText("No audio devices found")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Scan" }));
  expect(host.calls[0]).toMatchObject({ action: "pipewire.scan_bluetooth", args: { bluetooth: BT } });
});

test("devices show as the scan finds them, with their signal", () => {
  const host = show({ scanning: true, devices: [SONY] });
  expect((screen.getByRole("button", { name: "Scanning…" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Strong signal")).toBeTruthy();

  act(() => host.setValue(BT, { scanning: false, devices: [SONY, BUDS] }));
  expect(screen.getByText("REDMI Buds 8 Lite")).toBeTruthy();
  expect(screen.getByText("Paired · Not in range")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Scan" })).toBeTruthy();
});

test("adding a device pairs it, one device at a time", async () => {
  const host = show({ scanning: false, devices: [SONY, BUDS] });

  fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0]!);
  expect(host.calls[0]).toMatchObject({
    action: "pipewire.add_bluetooth",
    args: { bluetooth: BT, address: SONY.address },
  });
  expect(screen.getByRole("button", { name: "Pairing…" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);

  await act(async () => host.calls[0]!.resolve());
  expect(screen.getAllByRole("button", { name: "Add" })).toHaveLength(2);
});
