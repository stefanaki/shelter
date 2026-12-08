import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { DeviceState, FanState } from "./types.gen";

const IEEE = "0x00158d000100000e";
const FAN = `zigbee.${IEEE}-fan`;
const NOW_S = Date.now() / 1000;

// A ceiling fan with modes, as inventory 2.3 describes it: running low.
const CEILING: FanState = {
  on: true,
  mode: "low",
  modes: ["off", "low", "medium", "high", "auto"],
};
// A fan with a speed of 1 to 254 instead of modes, at half.
const DESK: FanState = {
  on: true,
  speed: 127,
  modes: [],
  speed_range: { min: 1, max: 254 },
};
// A fan of four speeds, off.
const TOWER: FanState = {
  on: false,
  speed: 2,
  modes: [],
  speed_range: { min: 1, max: 4 },
};
// A fan with the fewest fields: it has said nothing and offers no mode or speed.
const BARE: FanState = { modes: [] };

const DEVICE: DeviceState = {
  battery: null,
  link_quality: 150,
  last_seen: NOW_S - 120,
  writable: [],
  info: {
    ieee_address: IEEE,
    device_type: "Router",
    interview_state: "SUCCESSFUL",
    supported: true,
    supports_ota: false,
  },
  config: [],
  values: [],
  options: [],
  restart_required: false,
  endpoints: [],
};

let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ op, args }) => ({ op, args }));

const show = (
  value: FanState,
  size: keyof CardSizes | "detail" = "detail",
  more: { device?: DeviceState | null; extra?: Partial<Entity> } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  host = fakeHost([
    entity(FAN, "zigbee.fan", { ...value }, { name: "Ceiling", ...more.extra }),
    ...(device === null
      ? []
      : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={FAN} />
    ) : (
      <Card ui={ZigbeeUi} id={FAN} size={size} />
    ),
  );
};
const power = () => screen.getByRole("switch", { name: "Power" });
const modes = () => screen.getByRole("radiogroup", { name: "Mode" });
const radio = (name: string) =>
  within(modes()).getByRole("radio", { name }) as HTMLButtonElement;
const turning = (container: HTMLElement) =>
  container.querySelectorAll(".motion-safe\\:animate-spin").length;
const fanUi = ZigbeeUi.entities["zigbee.fan"];

test("a fan shows how hard it blows, its modes from four cells wide, and its facts from three rows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(CEILING, size);
    const found = {
      low: screen.getAllByText("Low").length > 0,
      running: !!screen.queryByText("Running"),
      turning: turning(view.container),
      modes: !!screen.queryByRole("radiogroup", { name: "Mode" }),
      facts: !!screen.queryByRole("list", { name: "Device" }),
    };
    view.unmount();
    return found;
  });
  const small = { low: true, running: true, turning: 1, modes: false };
  expect(seen).toEqual([
    { ...small, facts: false },
    { ...small, modes: true, facts: false },
    { ...small, modes: true, facts: true },
  ]);
  expect(fanUi.sizes).toEqual({ min: [2, 2], default: [4, 2], max: [4, 3] });
});

test("the modes leave out off and on, which the switch does", () => {
  show(CEILING, "default");
  expect(
    within(modes())
      .getAllByRole("radio")
      .map((r) => r.textContent),
  ).toEqual(["Low", "Medium", "High", "Auto"]);
  expect(radio("Low").getAttribute("aria-checked")).toBe("true");
});

test("a mode shows at once and runs the fan, and goes back when refused", async () => {
  show({ ...CEILING, on: false }, "default");
  expect(screen.getByText("Off")).toBeTruthy();
  // Off, it runs in no mode.
  expect(radio("Low").getAttribute("aria-checked")).toBe("false");
  fireEvent.click(radio("High"));
  expect(sent()).toEqual([
    { op: "zigbee.fan.set", args: { on: true, mode: "high" } },
  ]);
  expect(radio("High").getAttribute("aria-checked")).toBe("true");
  expect((power() as HTMLButtonElement).getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
  act(() => host.calls[0]!.reject("Ceiling did not answer"));
  await waitFor(() => expect(screen.getByText("Off")).toBeTruthy());
  expect(host.notices).toEqual(["Error: Ceiling did not answer"]);
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
});

test("the switch turns the fan off at once, and its blades stop", () => {
  const view = show(CEILING, "default");
  fireEvent.click(power());
  expect(sent()).toEqual([{ op: "zigbee.fan.set", args: { on: false } }]);
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.queryByText("Running")).toBeNull();
  expect(turning(view.container)).toBe(0);
});

test("a refused switch puts the fan back as it was", async () => {
  show(CEILING, "default");
  fireEvent.click(power());
  expect(screen.getByText("Off")).toBeTruthy();
  act(() => host.calls[0]!.reject());
  await waitFor(() => expect(screen.getByText("Running")).toBeTruthy());
  expect(power().getAttribute("aria-checked")).toBe("true");
});

test("a refused speed goes back to the one the fan runs at", async () => {
  show({ ...TOWER, on: true }, "default");
  fireEvent.keyDown(screen.getByRole("slider", { name: "Speed" }), {
    key: "ArrowRight",
  });
  act(() => host.calls[0]!.reject());
  await waitFor(() =>
    expect(screen.getByText("Speed 2 of 4", { selector: "p" })).toBeTruthy(),
  );
});

test("a mode beside the switch's is a choice of its own", () => {
  show({ on: true, mode: "on", modes: ["off", "on", "auto"] }, "default");
  expect(
    within(modes())
      .getAllByRole("radio")
      .map((r) => r.textContent),
  ).toEqual(["Auto"]);
});

test("the blades turn only where motion is not reduced", () => {
  const view = show(CEILING, "default");
  const glyph = view.container.querySelector(".motion-safe\\:animate-spin");
  expect(glyph?.getAttribute("class")).not.toMatch(/(^|\s)animate-spin/);
});

test("a fan with a speed has a slider in its steps, and reads it as a percent", () => {
  show(DESK, "default");
  expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
  expect(screen.queryByRole("radiogroup")).toBeNull();
  const slider = screen.getByRole("slider", { name: "Speed" });
  expect([
    slider.getAttribute("aria-valuemin"),
    slider.getAttribute("aria-valuemax"),
  ]).toEqual(["1", "254"]);
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(sent()).toEqual([
    { op: "zigbee.fan.set", args: { on: true, speed: 128 } },
  ]);
});

test("a fan of a few speeds reads its speed as a step", () => {
  show({ ...TOWER, on: true }, "default");
  expect(screen.getAllByText("Speed 2 of 4").length).toBeGreaterThan(0);
  fireEvent.keyDown(screen.getByRole("slider", { name: "Speed" }), {
    key: "ArrowRight",
  });
  expect(sent()).toEqual([
    { op: "zigbee.fan.set", args: { on: true, speed: 3 } },
  ]);
  expect(screen.getAllByText("Speed 3 of 4").length).toBeGreaterThan(0);
});

test("a fan with the fewest fields shows it has not said, and has only its switch", () => {
  show(BARE, "max", { device: null });
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  expect((power() as HTMLButtonElement).getAttribute("aria-checked")).toBe(
    "false",
  );
  expect(screen.queryByRole("radiogroup")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
});

test("the detail has the switch, the modes and the device's facts", () => {
  show(CEILING);
  expect(power()).toBeTruthy();
  fireEvent.click(radio("Auto"));
  expect(sent()).toEqual([
    { op: "zigbee.fan.set", args: { on: true, mode: "auto" } },
  ]);
  const facts = within(screen.getByRole("list", { name: "Device" }));
  expect(facts.getByText("Last seen")).toBeTruthy();
});

test("the detail of a fan with a speed has its slider", () => {
  show(DESK);
  expect(screen.getByRole("slider", { name: "Speed" })).toBeTruthy();
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

test("a weak link marks a small card", () => {
  show(CEILING, "min", { device: { ...DEVICE, link_quality: 20 } });
  expect(
    screen.getByRole("img", { name: "Weak link to the network" }),
  ).toBeTruthy();
});

test("an unavailable fan says when it was last seen, and its controls wait", () => {
  show(CEILING, "max", {
    extra: { state: { value: { ...CEILING }, status: "offline", at: 0 } },
  });
  expect(
    screen.getAllByText("Unavailable, last seen 2 minutes ago").length,
  ).toBeGreaterThan(0);
  expect((power() as HTMLButtonElement).disabled).toBe(true);
  for (const choice of within(modes()).getAllByRole("radio"))
    expect((choice as HTMLButtonElement).disabled).toBe(true);
});

test("a fan reads in Greek", () => {
  show(CEILING, "default");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Σε λειτουργία")).toBeTruthy();
  const greek = screen.getByRole("radiogroup", { name: "Λειτουργία" });
  expect(within(greek).getByRole("radio", { name: "Υψηλή" })).toBeTruthy();
});
