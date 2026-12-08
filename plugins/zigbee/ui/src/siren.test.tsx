import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SirenIcon } from "@phosphor-icons/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ZigbeeUi from "./index";
import type { DeviceState, SirenState } from "./types.gen";

const IEEE = "0x00158d000100000d";
const SIREN = `zigbee.${IEEE}-siren`;
const NOW_S = Date.now() / 1000;
const LEVELS = ["low", "medium", "high", "very_high"];

// An outdoor siren that takes every part of a warning, bounded at half an hour.
const OUTDOOR: SirenState = {
  alarm_until: null,
  modes: ["burglar", "fire", "emergency", "police_panic"],
  levels: LEVELS,
  strobe_levels: LEVELS,
  strobe_duty_cycle_range: { min: 0, max: 10 },
  seconds_range: { min: 1, max: 1800 },
  features: { strobe: true },
};
// A siren with the fewest fields: one mode, no levels and no strobe.
const PLAIN: SirenState = {
  modes: ["emergency"],
  levels: [],
  strobe_levels: [],
  seconds_range: { min: 1, max: 65535 },
  features: { strobe: false },
};
// Sounding for four minutes and a half yet.
const SOUNDING: SirenState = { ...OUTDOOR, alarm_until: NOW_S + 270 };

const DEVICE: DeviceState = {
  battery: 100,
  link_quality: 130,
  last_seen: NOW_S - 120,
  writable: ["max_duration"],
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

// The clock holds still, so a countdown reads the same however long a test takes.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_S * 1000);
});
afterEach(() => vi.useRealTimers());

let host: ReturnType<typeof fakeHost>;
const sent = () =>
  host.calls.map(({ op, args, confirmed }) => ({ op, args, confirmed }));

const show = (
  value: SirenState,
  size: keyof CardSizes | "detail" = "detail",
  more: { device?: DeviceState | null; extra?: Partial<Entity> } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  host = fakeHost([
    entity(
      SIREN,
      "zigbee.siren",
      { ...value },
      { name: "Hall siren", ...more.extra },
    ),
    ...(device === null
      ? []
      : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={SIREN} />
    ) : (
      <Card ui={ZigbeeUi} id={SIREN} size={size} />
    ),
  );
};
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const confirm = async () => {
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Sound" }));
  await waitFor(() => expect(host.calls).toHaveLength(1));
};
const sirenUi = ZigbeeUi.entities["zigbee.siren"];

test("a quiet siren says what its button sounds, at each size", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(OUTDOOR, size);
    const found = {
      quiet: !!screen.queryByText("Quiet"),
      line: screen.queryByText(/Burglar/)?.textContent ?? null,
      sound: button("Sound").textContent,
    };
    view.unmount();
    return found;
  });
  const line = "Burglar · Medium · Strobe · 1 min";
  expect(seen).toEqual([
    { quiet: true, line, sound: "" },
    { quiet: true, line, sound: "" },
    { quiet: true, line, sound: "Sound" },
  ]);
  expect(sirenUi.sizes).toEqual({
    min: [2, 2],
    default: [3, 2],
    max: [4, 2],
  });
  expect(sirenUi.icon()).toBe(SirenIcon);
});

test("a sounding siren counts down, pulses, and offers to stop at every size", () => {
  for (const size of ["min", "default", "max"] as const) {
    const view = show(SOUNDING, size);
    expect(screen.getByText("Sounding").className).toMatch(/text-destructive/);
    expect(screen.getByText("Ends in 4:30")).toBeTruthy();
    expect(button("Stop").textContent).toBe("Stop");
    // The pulse holds still where motion is reduced.
    const pulse = view.container.querySelector(".motion-safe\\:animate-ping");
    expect(pulse).toBeTruthy();
    view.unmount();
  }
});

test("an alarm whose time has passed reads quiet", () => {
  show({ ...OUTDOOR, alarm_until: NOW_S - 5 }, "default");
  expect(screen.getByText("Quiet")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
});

test("a siren with the fewest fields sounds its one mode for a minute", () => {
  show(PLAIN, "max");
  expect(screen.getByText("Emergency · 1 min")).toBeTruthy();
});

test("sound asks first, and sends nothing when the person cancels", () => {
  show(OUTDOOR, "min");
  fireEvent.click(button("Sound"));
  const dialog = screen.getByRole("alertdialog", { name: "Sound Hall siren?" });
  expect(
    within(dialog).getByText(
      "Burglar · Medium · Strobe · 1 min. Everyone nearby will hear it until it ends or someone stops it.",
    ),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(sent()).toEqual([]);
});

test("a confirmed sound from the card sends the defaults and shows it sounding at once", async () => {
  show(OUTDOOR, "default");
  fireEvent.click(button("Sound"));
  await confirm();
  expect(sent()).toEqual([
    {
      op: "zigbee.siren.alarm",
      args: {
        seconds: 60,
        mode: "burglar",
        level: "medium",
        strobe: true,
        strobe_level: "medium",
        strobe_duty_cycle: 5,
      },
      confirmed: true,
    },
  ]);
  expect(screen.getByText("Sounding")).toBeTruthy();
  expect(screen.getByText("Ends in 1:00")).toBeTruthy();
  act(() => host.calls[0]!.resolve());
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("a refused sound goes back to quiet and keeps the question open", async () => {
  show(OUTDOOR, "default");
  fireEvent.click(button("Sound"));
  await confirm();
  act(() => host.calls[0]!.reject("Hall siren did not answer"));
  await waitFor(() => expect(screen.getByText("Quiet")).toBeTruthy());
  expect(host.notices).toEqual(["Error: Hall siren did not answer"]);
  expect(screen.getByRole("alertdialog")).toBeTruthy();
});

test("stop quiets the siren at once, waits, and goes back when refused", async () => {
  show(SOUNDING, "max");
  fireEvent.click(button("Stop"));
  expect(sent()).toEqual([
    { op: "zigbee.siren.stop", args: {}, confirmed: false },
  ]);
  expect(screen.getByText("Quiet")).toBeTruthy();
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
  act(() => host.calls[0]!.reject("Hall siren did not answer"));
  await waitFor(() => expect(screen.getByText("Sounding")).toBeTruthy());
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
});

test("the detail sounds the alarm a person chooses", async () => {
  show(OUTDOOR, "detail");
  const pick = (group: string, name: string) =>
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: group })).getByRole(
        "radio",
        {
          name,
        },
      ),
    );
  pick("Type", "Fire");
  pick("Volume", "Very high");
  pick("Strobe brightness", "Low");
  pick("Duration", "5 min");
  expect(
    (
      screen.getByRole("textbox", {
        name: "Duration seconds",
      }) as HTMLInputElement
    ).value,
  ).toBe("300");
  const flash = screen.getByRole("slider", { name: "Flash length" });
  fireEvent.keyDown(flash, { key: "ArrowRight" });
  expect(screen.getByText("60%")).toBeTruthy();
  fireEvent.click(button("Sound the alarm"));
  expect(
    within(screen.getByRole("alertdialog")).getByText(
      /^Fire · Very high · Strobe · 5 min\./,
    ),
  ).toBeTruthy();
  await confirm();
  expect(sent()).toEqual([
    {
      op: "zigbee.siren.alarm",
      args: {
        seconds: 300,
        mode: "fire",
        level: "very_high",
        strobe: true,
        strobe_level: "low",
        strobe_duty_cycle: 6,
      },
      confirmed: true,
    },
  ]);
});

test("without the strobe, its brightness and flash length go, and the call says so", async () => {
  show(OUTDOOR, "detail");
  fireEvent.click(screen.getByRole("switch", { name: "Strobe" }));
  expect(
    screen.queryByRole("radiogroup", { name: "Strobe brightness" }),
  ).toBeNull();
  expect(screen.queryByRole("slider", { name: "Flash length" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Duration seconds" }), {
    target: { value: "45" },
  });
  fireEvent.click(button("Sound the alarm"));
  await confirm();
  expect(host.calls[0]!.args).toEqual({
    seconds: 45,
    mode: "burglar",
    level: "medium",
    strobe: false,
  });
});

test("the detail of a siren with the fewest fields asks only how long", async () => {
  show(PLAIN, "detail");
  expect(screen.queryByRole("radiogroup", { name: "Type" })).toBeNull();
  expect(screen.queryByRole("radiogroup", { name: "Volume" })).toBeNull();
  expect(screen.queryByRole("switch", { name: "Strobe" })).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(button("Sound the alarm"));
  await confirm();
  expect(host.calls[0]!.args).toEqual({ seconds: 60, mode: "emergency" });
});

test("a duration outside the siren's range is refused before it is sent", () => {
  show({ ...OUTDOOR, seconds_range: { min: 1, max: 120 } }, "detail");
  const presets = within(screen.getByRole("radiogroup", { name: "Duration" }));
  expect(presets.getAllByRole("radio").map((r) => r.textContent)).toEqual([
    "30 s",
    "1 min",
  ]);
  const input = screen.getByRole("textbox", { name: "Duration seconds" });
  fireEvent.change(input, { target: { value: "500" } });
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("From 1 to 120 seconds.").className).toMatch(
    /text-destructive/,
  );
  expect(button("Sound the alarm").disabled).toBe(true);
  fireEvent.change(input, { target: { value: "90" } });
  expect(button("Sound the alarm").disabled).toBe(false);
});

// The device's Max duration setting ends any alarm after 45 seconds.
const CAPPED: SirenState = {
  ...OUTDOOR,
  seconds_range: { min: 1, max: 45 },
  max_duration: 45,
};

test("a siren's max duration bounds the card's alarm and its countdown", async () => {
  show(CAPPED, "default");
  expect(screen.getByText("Burglar · Medium · Strobe · 45 s")).toBeTruthy();
  fireEvent.click(button("Sound"));
  await confirm();
  expect(host.calls[0]!.args).toMatchObject({ seconds: 45 });
  expect(screen.getByText("Ends in 0:45")).toBeTruthy();
});

test("the detail offers durations within the siren's max duration and names it", () => {
  show(CAPPED, "detail");
  const presets = within(screen.getByRole("radiogroup", { name: "Duration" }));
  expect(presets.getAllByRole("radio").map((r) => r.textContent)).toEqual([
    "30 s",
  ]);
  expect(
    (
      screen.getByRole("textbox", {
        name: "Duration seconds",
      }) as HTMLInputElement
    ).value,
  ).toBe("45");
  expect(
    screen.getByText(
      "From 1 to 45 seconds. The device's Max duration setting ends an alarm by then.",
    ),
  ).toBeTruthy();
});

test("a max duration that caps nothing goes unnamed", () => {
  show({ ...OUTDOOR, max_duration: 0 }, "detail");
  expect(screen.getByText("From 1 to 1800 seconds.")).toBeTruthy();
});

test("a quiet siren's detail still offers to stop it, as it may sound unknown to Shelter", () => {
  show(OUTDOOR, "detail");
  expect(button("Stop").dataset.variant).toBe("outline");
  fireEvent.click(button("Stop"));
  expect(sent()).toEqual([
    { op: "zigbee.siren.stop", args: {}, confirmed: false },
  ]);
});

test("a sounding siren's detail counts down and stops it", () => {
  show(SOUNDING, "detail");
  expect(button("Stop").dataset.variant).toBe("default");
  expect(screen.getByText("Ends in 4:30")).toBeTruthy();
  fireEvent.click(button("Stop"));
  expect(sent()).toEqual([
    { op: "zigbee.siren.stop", args: {}, confirmed: false },
  ]);
});

test("the detail lists the device's facts", () => {
  show(OUTDOOR, "detail");
  const facts = screen.getByRole("list", { name: "Device" });
  expect(within(facts).getByText("100%")).toBeTruthy();
  expect(within(facts).getByText("2 minutes ago")).toBeTruthy();
});

test("a low battery and a weak link mark a small card", () => {
  show(OUTDOOR, "min", {
    device: { ...DEVICE, battery: 15, link_quality: 30 },
  });
  expect(screen.getByRole("img", { name: "Battery low: 15%" })).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Weak link to the network" }),
  ).toBeTruthy();
});

test("an unavailable siren says when it was last seen, and its controls wait", () => {
  const offline: Partial<Entity> = {
    state: { value: { ...SOUNDING }, status: "offline", at: 0 },
  };
  const view = show(SOUNDING, "default", { extra: offline });
  expect(screen.getByText("Unavailable, last seen 2 minutes ago")).toBeTruthy();
  expect(button("Stop").disabled).toBe(true);
  view.unmount();
  show(OUTDOOR, "detail", { extra: offline });
  expect(button("Sound the alarm").disabled).toBe(true);
});

test("a siren reads in Greek", () => {
  show(SOUNDING, "default");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Ηχεί")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Διακοπή" })).toBeTruthy();
});

test("a sounding siren tones its card as an alarm; a quiet or unavailable one does not", () => {
  const tone = (value: SirenState, status: "live" | "offline" = "live") =>
    sirenUi.tone(
      entity(
        SIREN,
        "zigbee.siren",
        {},
        { state: { value: { ...value }, status, at: 0 } },
      ),
    );
  expect(tone(SOUNDING)).toEqual({ signal: "alarm" });
  expect(tone(OUTDOOR)).toBeNull();
  expect(tone({ ...OUTDOOR, alarm_until: NOW_S - 5 })).toBeNull();
  expect(tone(SOUNDING, "offline")).toBeNull();
});
