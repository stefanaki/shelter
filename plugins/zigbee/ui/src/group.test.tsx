import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { powerTone, type CardSizes } from "@shelter/sdk";
import {
  Card,
  Detail,
  entity,
  fakeHost,
  recordingHost,
} from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { GroupState, LightState } from "./types.gen";

const GROUP = "zigbee.group-1";
const BULB = "zigbee.0x0017880108a1b2c3-light";
const DIMMER = "zigbee.0x000b57fffec6a5b2-light";
const LIGHTS: GroupState = {
  group_id: 1,
  kind: "light",
  on: true,
  brightness: 40,
  color_temp: 3000,
  color_temp_range: { min: 2203, max: 4000 },
  members: [BULB, DIMMER, "zigbee.gone"],
};
const bulb = (color: boolean, brightness = true): LightState => ({
  on: true,
  brightness: 40,
  features: { brightness, color },
});

let host: ReturnType<typeof recordingHost>;
const show = (
  value: GroupState,
  size: keyof CardSizes | "detail" = "detail",
  colour = true,
) => {
  host = recordingHost([
    entity(GROUP, "zigbee.group", { ...value }, { name: "Downstairs" }),
    entity(BULB, "zigbee.light", { ...bulb(colour) }, { name: "Ceiling" }),
    entity(
      DIMMER,
      "zigbee.light",
      { ...bulb(false), on: false },
      {
        name: "Lamp",
      },
    ),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={GROUP} />
    ) : (
      <Card ui={ZigbeeUi} id={GROUP} size={size} />
    ),
  );
};

test("a group of lights draws as a light, and sends to the group", () => {
  show(LIGHTS);
  expect(
    screen.getByRole("slider", { name: "White" }).getAttribute("aria-valuemax"),
  ).toBe("4000");
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(host.sent).toEqual([
    { target: GROUP, op: "zigbee.group.set", args: { on: false } },
  ]);
  expect(screen.queryByRole("group", { name: "Effect" })).toBeNull();
});

test("its colour shows when one of its lights takes colour", () => {
  const view = show(LIGHTS, "detail", true);
  expect(screen.queryByLabelText("Colour")).toBeTruthy();
  view.unmount();
  show(LIGHTS, "detail", false);
  expect(screen.queryByLabelText("Colour")).toBeNull();
});

test("the detail lists its members with their state; one gone from Shelter says so", () => {
  show(LIGHTS);
  const members = screen.getByRole("list", { name: "Members" });
  expect(members.textContent).toBe("CeilingOnLampOffzigbee.goneNot in Shelter");
});

test("the card keeps its members for the detail", () => {
  show(LIGHTS, "max");
  expect(screen.queryByRole("list", { name: "Members" })).toBeNull();
  expect(ZigbeeUi.entities["zigbee.group"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 4],
  });
});

test("a group of switches draws as a switch, its members on a tall card", () => {
  const switches: GroupState = {
    group_id: 1,
    kind: "switch",
    on: false,
    members: [BULB],
  };
  const view = show(switches, "min");
  expect(screen.queryByRole("slider")).toBeNull();
  expect(screen.queryByRole("list", { name: "Members" })).toBeNull();
  view.unmount();
  show(switches, "max");
  expect(screen.getByRole("list", { name: "Members" })).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(host.sent).toEqual([
    { target: GROUP, op: "zigbee.group.set", args: { on: true } },
  ]);
});

test("a group with no members says so and has no controls", () => {
  show({ group_id: 1, kind: null, members: [] }, "min");
  expect(
    screen.getByText("No lights or switches in this group yet."),
  ).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
});

test("a group of lights that is on is toned; a group of switches warm while on", () => {
  const tone = ZigbeeUi.entities["zigbee.group"].tone!;
  expect(tone(entity(GROUP, "zigbee.group", { ...LIGHTS }))?.level).toBe(0.4);
  const switches = (on: boolean) =>
    tone(entity(GROUP, "zigbee.group", { kind: "switch", on, members: [] }));
  expect(switches(true)).toEqual(powerTone());
  expect(switches(false)).toBeNull();
});

test("brightness, white and colour go to the group, shown at once", () => {
  show(LIGHTS);
  fireEvent.keyDown(screen.getByRole("slider", { name: "Brightness" }), {
    key: "ArrowRight",
  });
  fireEvent.keyDown(screen.getByRole("slider", { name: "White" }), {
    key: "End",
  });
  const colour = screen.getByLabelText("Custom colour") as HTMLInputElement;
  colour.value = "#00ff00";
  colour.dispatchEvent(new Event("change", { bubbles: true }));
  expect(host.sent.map(({ args }) => args)).toEqual([
    { brightness: 41 },
    { color_temp: 4000 },
    { color: "#00ff00" },
  ]);
  expect(host.entity(GROUP).state?.value).toMatchObject({
    on: true,
    brightness: 41,
    color: "#00ff00",
    color_temp: null,
  });
});

test("a group whose lights do not dim has no brightness", () => {
  host = recordingHost([
    entity(GROUP, "zigbee.group", { ...LIGHTS, members: [BULB] }),
    entity(BULB, "zigbee.light", { ...bulb(false, false) }),
  ]);
  render(<Detail ui={ZigbeeUi} id={GROUP} />);
  expect(screen.queryByRole("slider", { name: "Brightness" })).toBeNull();
});

test("a refused change puts the group back", async () => {
  const failing = fakeHost([
    entity(GROUP, "zigbee.group", { ...LIGHTS }, { name: "Downstairs" }),
  ]);
  render(<Card ui={ZigbeeUi} id={GROUP} size="min" />);
  const power = screen.getByRole("switch", { name: "Power" });
  fireEvent.click(power);
  expect(power.getAttribute("aria-checked")).toBe("false");
  failing.calls[0]!.reject("Zigbee2MQTT did not answer");
  await waitFor(() => expect(power.getAttribute("aria-checked")).toBe("true"));
  expect(failing.notices).toEqual(["Error: Zigbee2MQTT did not answer"]);
});
