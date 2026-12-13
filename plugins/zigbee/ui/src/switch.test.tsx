import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { powerTone, type CardSizes } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { SwitchState } from "./types.gen";

const IEEE = "0xa4c1380b6c5e9d01";
const PLUG = `zigbee.${IEEE}-switch`;
const LEFT = `zigbee.0x54ef44100059c8a2-switch-left`;
const RIGHT = `zigbee.0x54ef44100059c8a2-switch-right`;
// A metered plug that stores its power and energy.
const METERED: SwitchState = {
  on: true,
  power: 412.6,
  energy: 128.4,
  voltage: 231.8,
  current: 1.84,
  measured: ["power", "energy"],
};
// A relay of a two-gang wall switch: no meter.
const RELAY: SwitchState = { on: false, measured: [] };
const SERIES = { kind: "series", unit: "W", times: [], series: [] };

let host: ReturnType<typeof fakeHost>;
let sent: { target: string; op: string; args: object }[] = [];
let queried: [string, object][] = [];

const show = (
  id: string,
  size: keyof CardSizes | "detail" = "detail",
  values: Partial<Record<string, SwitchState>> = {},
) => {
  queried = [];
  sent = [];
  host = fakeHost(
    [
      entity(
        PLUG,
        "zigbee.switch",
        { ...(values[PLUG] ?? METERED) },
        {
          name: "Washer",
        },
      ),
      entity(LEFT, "zigbee.switch", { ...RELAY }, { name: "Stairs left" }),
      entity(
        RIGHT,
        "zigbee.switch",
        { on: true, measured: [] },
        {
          name: "Stairs right",
        },
      ),
    ],
    {
      answer: (target, op, args) => {
        if (op.endsWith(".history")) {
          queried.push([op, args]);
          return SERIES;
        }
        sent.push({ target, op, args });
        return new Promise(() => undefined);
      },
    },
  );
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={id} />
    ) : (
      <Card ui={ZigbeeUi} id={id} size={size} />
    ),
  );
};

test("a metered plug shows its power, and its other readings on a wide card", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(PLUG, size);
    const found = {
      power: !!screen.queryByText("413 W"),
      energy: !!screen.queryByText("128 kWh"),
      volts: !!screen.queryByText("232 V"),
      amps: !!screen.queryByText("1.8 A"),
    };
    view.unmount();
    return found;
  });
  const all = { power: true, energy: true, volts: true, amps: true };
  expect(seen).toEqual([
    { power: true, energy: false, volts: false, amps: false },
    all,
    all,
  ]);
  expect(ZigbeeUi.entities["zigbee.switch"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 2],
  });
});

test("a relay without a meter shows whether it is on, and no readings", () => {
  show(LEFT, "max");
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.queryByText("Energy")).toBeNull();
  expect(screen.queryByText(/ W$/)).toBeNull();
});

test("a meter that has not sent a reading yet still shows its place", () => {
  show(PLUG, "default", {
    [PLUG]: { on: true, measured: ["power", "energy"] },
  });
  expect(screen.getByText("Energy")).toBeTruthy();
  expect(screen.getAllByText("—")).toHaveLength(2);
});

test("the switch sets the state it shows at once", () => {
  show(PLUG, "min");
  const power = screen.getByRole("switch", { name: "Power" });
  fireEvent.click(power);
  expect(sent).toEqual([
    { target: PLUG, op: "zigbee.switch.set", args: { on: false } },
  ]);
  expect(power.getAttribute("aria-checked")).toBe("false");
});

test("a failed call puts the switch back", async () => {
  host = fakeHost([entity(LEFT, "zigbee.switch", { ...RELAY })]);
  render(<Card ui={ZigbeeUi} id={LEFT} size="min" />);
  const power = screen.getByRole("switch", { name: "Power" });
  fireEvent.click(power);
  expect(power.getAttribute("aria-checked")).toBe("true");
  host.calls[0]!.reject();
  await waitFor(() => expect(power.getAttribute("aria-checked")).toBe("false"));
});

test("the detail charts each stored field over a chosen range", async () => {
  show(PLUG);
  await waitFor(() => expect(queried).toHaveLength(1));
  const [op, args] = queried[0]!;
  expect(op).toBe("zigbee.switch.history");
  expect(args).toMatchObject({ field: "power" });
  const day = (args as { since: number }).since;
  expect(Date.now() / 1000 - day).toBeGreaterThanOrEqual(86400);
  expect(Date.now() / 1000 - day).toBeLessThan(86400 + 300);

  fireEvent.click(screen.getByRole("radio", { name: "Energy" }));
  await waitFor(() =>
    expect(queried.at(-1)?.[1]).toMatchObject({ field: "energy" }),
  );
  fireEvent.click(screen.getByRole("radio", { name: "7 days" }));
  await waitFor(() =>
    expect(
      Date.now() / 1000 - (queried.at(-1)![1] as { since: number }).since,
    ).toBeGreaterThanOrEqual(7 * 86400),
  );
});

test("a relay's detail has no history, and switches the device's other relays", () => {
  show(LEFT);
  expect(screen.queryByText("History")).toBeNull();
  expect(queried).toEqual([]);
  const other = screen.getByRole("switch", { name: "Stairs right" });
  expect(other.getAttribute("aria-checked")).toBe("true");
  expect(screen.queryByRole("switch", { name: "Washer" })).toBeNull();
  fireEvent.click(other);
  expect(sent).toEqual([
    { target: RIGHT, op: "zigbee.switch.set", args: { on: false } },
  ]);
});

test("a plug alone on its device lists no other switches", () => {
  show(PLUG);
  expect(screen.queryByText("Its other switches")).toBeNull();
});

test("a switch that is on is warm by what it draws; off, unknown or offline, none", () => {
  const tone = ZigbeeUi.entities["zigbee.switch"].tone!;
  const plug = (
    value: Partial<SwitchState>,
    status: "live" | "offline" = "live",
  ) =>
    entity(
      PLUG,
      "zigbee.switch",
      {},
      {
        state: { status, value: { ...METERED, ...value }, at: 0 },
      },
    );
  expect(tone(plug({}))).toEqual(powerTone(412.6));
  expect(tone(plug({ power: null }))).toEqual(powerTone());
  expect(tone(plug({ on: false }))).toBeNull();
  expect(tone(plug({ on: null }))).toBeNull();
  expect(tone(plug({}, "offline"))).toBeNull();
});
