import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  powerTone,
  signalTone,
  type CardSizes,
  type EntityUi,
} from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import TapoUi from "./index";
import type { PlugState } from "./types.gen";

const ID = "tapo.p110_d1fc0b";
const PLUG_UI: EntityUi = TapoUi.entities["tapo.plug"];
const SERIES = { kind: "series", unit: "W", times: [], series: [] };
const MACHINES: PlugState = {
  on: true,
  kept_on: true,
  on_since: 1_795_815_322,
  power: 181.7,
  voltage: 239.2,
  current: 0.905,
  energy_today: 0.5,
  energy_month: 12,
  overloaded: false,
  auto_off_range: { min: 1, max: 1440 },
  protection_range: { min: 0, max: 4025 },
  config: {
    led: true,
    auto_off: false,
    auto_off_minutes: 120,
    protection: 0,
    auto_update: false,
    after_power_cut: "on",
  },
  info: {
    model: "P110",
    firmware: "1.4.0",
    latest_firmware: "1.5.0",
    update_available: true,
    signal_level: 3,
    rssi: -32,
    cloud: true,
  },
};
interface Sent {
  op: string;
  args: object;
  confirmed: boolean;
}
// Every call and query, answered at once.
let calls: Sent[] = [];
const sent = () => calls.filter(({ op }) => !op.endsWith("_history"));
const queried = () =>
  calls
    .filter(({ op }) => op.endsWith("_history"))
    .map(({ op, args }) => [op, args]);

const show = (
  value: Partial<PlugState> = {},
  size: keyof CardSizes | "detail" = "detail",
  role: "owner" | "guest" = "owner",
) => {
  calls = [];
  fakeHost(
    [entity(ID, "tapo.plug", { ...MACHINES, ...value }, { name: "Machines" })],
    {
      role,
      answer: (_target, op, args, confirmed) => {
        calls.push({ op, args, confirmed });
        return op.endsWith("_history") ? SERIES : null;
      },
    },
  );
  return render(
    size === "detail" ? (
      <Detail ui={TapoUi} id={ID} />
    ) : (
      <Card ui={TapoUi} id={ID} size={size} />
    ),
  );
};

const power = () => screen.getByRole("switch", { name: "Power" });
const setting = (name: string) => screen.getByRole("switch", { name });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;

test("a wide card shows every reading in two rows; a narrow one the power", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show({}, size);
    const found = {
      power: !!screen.queryByText("182 W"),
      today: !!screen.queryByText("0.5 kWh"),
      volts: !!screen.queryByText("239 V"),
    };
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    { power: true, today: false, volts: false },
    { power: true, today: true, volts: true },
    { power: true, today: true, volts: true },
  ]);
  expect(PLUG_UI.sizes).toEqual({ min: [2, 2], default: [4, 2], max: [4, 2] });
});

test("a plug kept on says so and its switch cannot turn it off", () => {
  show({}, "min");
  expect(screen.getByText("On · Kept on")).toBeTruthy();
  expect(power().hasAttribute("disabled")).toBe(true);
});

test("a plug kept on that is off can switch on", () => {
  show({ on: false }, "min");
  fireEvent.click(power());
  expect(sent()).toEqual([
    { op: "tapo.plug.toggle", args: {}, confirmed: false },
  ]);
});

test("on a plug kept on, what can cut its power is off and the rest works", () => {
  show();
  expect(
    screen.getByText(/Kept on: Shelter does not switch it off/),
  ).toBeTruthy();
  for (const name of [
    "Auto-off",
    "Overload protection",
    "Firmware auto-update",
  ]) {
    expect(setting(name).hasAttribute("disabled")).toBe(true);
  }
  expect(button("Install").disabled).toBe(true);
  expect(button("Restart").disabled).toBe(true);

  fireEvent.click(setting("Status light"));
  fireEvent.click(button("Check"));
  expect(sent()).toEqual([
    { op: "tapo.plug.set", args: { led: false }, confirmed: false },
    { op: "tapo.plug.check_firmware", args: {}, confirmed: false },
  ]);
});

test("a plug that may switch off switches off, protects itself and restarts", async () => {
  show({ kept_on: false });
  fireEvent.click(power());
  fireEvent.click(setting("Overload protection"));
  fireEvent.click(button("Restart"));
  fireEvent.click(await screen.findByRole("button", { name: "Restart" }));
  await waitFor(() =>
    expect(sent()).toEqual([
      { op: "tapo.plug.toggle", args: {}, confirmed: false },
      { op: "tapo.plug.set", args: { protection: 2000 }, confirmed: false },
      { op: "tapo.plug.reboot", args: {}, confirmed: true },
    ]),
  );
});

test("a guest sees the readings and changes nothing", () => {
  show({ kept_on: false }, "detail", "guest");
  expect(power().hasAttribute("disabled")).toBe(true);
  expect(screen.queryByText("Settings")).toBeNull();
  expect(screen.queryByText("Device")).toBeNull();
  expect(screen.getByText("Today")).toBeTruthy();
});

test("the detail charts the plug's history and asks again for another range", async () => {
  show();
  await waitFor(() =>
    expect(queried()).toEqual([
      ["tapo.plug.power_history", { range: "24h" }],
      ["tapo.plug.energy_history", { range: "30d" }],
    ]),
  );
  fireEvent.click(screen.getByRole("radio", { name: "7 days" }));
  await waitFor(() =>
    expect(queried().at(-1)).toEqual([
      "tapo.plug.power_history",
      { range: "7d" },
    ]),
  );
});

test("a plug that is on is warm by what it draws; off, none; overloaded, a warning", () => {
  const tone = PLUG_UI.tone!;
  const plug = (value: Partial<PlugState>) =>
    entity(ID, "tapo.plug", { ...MACHINES, ...value });
  expect(tone(plug({}))).toEqual(powerTone(181.7));
  expect(tone(plug({ power: null }))).toEqual(powerTone());
  expect(tone(plug({ on: false }))).toBeNull();
  expect(tone(plug({ on: false, overloaded: true }))).toEqual(
    signalTone("warning"),
  );
});
