import { render, screen, within } from "@testing-library/react";
import { BroadcastIcon, CellTowerIcon, CpuIcon } from "@phosphor-icons/react";
import { type CardSizes, type Entity } from "@shelter/sdk";
import { Card, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import { BARE, DEVICE, FULL } from "./device.fixtures";
import type { DeviceState, FirmwareUpdate } from "./types.gen";

const withUpdate = (update: FirmwareUpdate | null): DeviceState => ({
  ...FULL,
  info: { ...FULL.info, update },
});

const show = (
  value: DeviceState,
  size: keyof CardSizes = "default",
  more: { extra?: Partial<Entity>; typed?: Entity[] } = {},
) => {
  fakeHost([
    entity(
      DEVICE,
      "zigbee.device",
      { ...value },
      { name: "Hall", ...more.extra },
    ),
    ...(more.typed ?? []),
  ]);
  return render(<Card ui={ZigbeeUi} id={DEVICE} size={size} />);
};
const deviceUi = ZigbeeUi.entities["zigbee.device"];

test("a device card shows its model, maker and facts, then what it is and its marks as it grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(FULL, size);
    const found = {
      model: !!screen.queryByText("WSDCGQ11LM"),
      maker: !!screen.queryByText("Aqara"),
      update: screen.queryAllByText("Update available").length,
      description: !!screen.queryByText(
        "Temperature, humidity and pressure sensor",
      ),
      facts: !!screen.queryByRole("list", { name: "Device" }),
      marks: screen.queryByRole("list", { name: "Status" })?.textContent,
    };
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    // A short card says the update in its line, in place of the maker; a tall one names the
    // maker and gives the update a mark.
    {
      model: true,
      maker: false,
      update: 1,
      description: false,
      facts: true,
      marks: undefined,
    },
    {
      model: true,
      maker: false,
      update: 1,
      description: false,
      facts: true,
      marks: undefined,
    },
    {
      model: true,
      maker: true,
      update: 1,
      description: true,
      facts: true,
      marks: "Update available",
    },
  ]);
  expect(deviceUi.sizes).toEqual({
    min: [2, 2],
    default: [3, 2],
    max: [4, 3],
  });
});

test("a device's foot line has its battery, link and last seen", () => {
  show(FULL, "max");
  const facts = screen.getByRole("list", { name: "Device" });
  expect(facts.textContent).toBe(
    "Battery: 86%Link quality: GoodLast seen: 4 minutes ago",
  );
});

test("a device with the fewest facts says it is unknown, and that its interview failed", () => {
  const short = show(BARE, "default");
  expect(screen.getByText("Unknown model")).toBeTruthy();
  expect(screen.getByText("Interview failed").className).toContain(
    "text-warning",
  );
  short.unmount();
  show(BARE, "max");
  expect(screen.getByText("Maker not known")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Status" }).textContent).toBe(
    "Not supported by Zigbee2MQTTInterview failed",
  );
  // Only the last seen, which the device has not said.
  expect(screen.getByRole("list", { name: "Device" }).textContent).toBe(
    "Last seen: Not reported yet",
  );
});

test("a low battery and a weak link warn in the card's foot line at each size", () => {
  const weak = { ...FULL, battery: 12, link_quality: 20 };
  for (const size of ["min", "default", "max"] as const) {
    const view = show(weak, size);
    const facts = screen.getByRole("list", { name: "Device" });
    const [battery, link, lastSeen] = within(facts).getAllByRole("listitem");
    expect(battery!.className).toContain("text-warning");
    expect(link!.className).toContain("text-warning");
    expect(lastSeen!.className).not.toContain("text-warning");
    view.unmount();
  }
});

test("an unavailable device says so, and when it was last seen, in the warning colour", () => {
  show(FULL, "min", {
    extra: { state: { value: { ...FULL }, status: "offline", at: 0 } },
  });
  expect(screen.getByText("Unavailable").className).toContain("text-warning");
  const facts = screen.getByRole("list", { name: "Device" });
  expect(
    within(facts).getByText("Unavailable, last seen 4 minutes ago"),
  ).toBeTruthy();
});

test("a firmware update shows in each of its states", () => {
  const states: [FirmwareUpdate | null, string | null][] = [
    [null, null],
    [{ state: "idle" }, null],
    [{ state: "available" }, "Update available"],
    [{ state: "scheduled" }, "Update scheduled"],
    [{ state: "updating" }, "Updating firmware"],
  ];
  const said = ["Update available", "Update scheduled", "Updating firmware"];
  for (const [update, text] of states) {
    const view = show(withUpdate(update), "max");
    const shown = said.filter((phrase) =>
      view.container.textContent.includes(phrase),
    );
    expect(shown).toEqual(text === null ? [] : [text]);
    view.unmount();
  }
});

test("an update that runs shows its progress and the time it has left", () => {
  show(
    withUpdate({ state: "updating", progress: 42.4, remaining: 754 }),
    "max",
  );
  const bar = screen.getByRole("progressbar", { name: "Firmware update" });
  expect(bar.getAttribute("aria-valuenow")).toBe("42.4");
  expect(bar.getAttribute("aria-valuetext")).toBe("42%, about 13 min left");
  expect(screen.getByText("42% · about 13 min left")).toBeTruthy();
});

test("a short card says an update's percent in its line", () => {
  show(withUpdate({ state: "updating", progress: 7 }), "default");
  const line = screen.getByText("Updating firmware, 7%");
  expect(line.className).toContain("text-info");
});

test("the card's glyph is its typed entity's, else a router's mast or a chip", () => {
  const glyphOf = () =>
    document.querySelector("span[aria-hidden] > svg")?.outerHTML;
  const expected = (Glyph: typeof CpuIcon) => {
    const view = render(<Glyph />);
    const html = view.container.innerHTML;
    view.unmount();
    return html;
  };
  let view = show(FULL, "default", {
    typed: [entity(`${DEVICE}-sensor`, "zigbee.sensor", { fields: [] })],
  });
  const sensor = glyphOf();
  view.unmount();
  view = show(BARE, "default");
  expect(glyphOf()).toBe(expected(CellTowerIcon));
  view.unmount();
  show(FULL, "default");
  expect(glyphOf()).toBe(expected(CpuIcon));
  expect(sensor).toBe(expected(BroadcastIcon));
});

test("a device described while unavailable says so on its card", () => {
  show(FULL, "default", { extra: { state: null } });
  expect(screen.getByText("Unavailable").className).toContain("text-warning");
  expect(
    screen.getByText("Its facts come back when it reports again."),
  ).toBeTruthy();
});

test("an update's time left rounds to the hour", () => {
  show(withUpdate({ state: "updating", progress: 90, remaining: 3590 }), "max");
  expect(screen.getByText("90% · about 1 h left")).toBeTruthy();
});
