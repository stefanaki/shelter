import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { CoverState } from "./types.gen";

const ID = "zigbee.0xa4c138d2e5f60718-cover";
// A venetian blind: position and tilt.
const BLIND: CoverState = {
  state: "open",
  position: 60,
  tilt: 30,
  features: { position: true, tilt: true },
};
// A curtain motor that only opens, stops and closes, and has not said its state.
const CURTAIN: CoverState = { features: { position: false, tilt: false } };

let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ op, args }) => ({ op, args }));
const show = (
  value: CoverState,
  size: keyof CardSizes | "detail" = "detail",
  extra: Partial<Entity> = {},
) => {
  host = fakeHost([entity(ID, "zigbee.cover", { ...value }, extra)]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={ID} />
    ) : (
      <Card ui={ZigbeeUi} id={ID} size={size} />
    ),
  );
};
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const sliders = () =>
  screen.queryAllByRole("slider").map((s) => s.getAttribute("aria-label"));

test("a blind shows its position, then its sliders as the card grows", () => {
  const seen = (["min", "default", "max", "detail"] as const).map((size) => {
    const view = show(BLIND, size);
    // The headline, and the position slider's value where it shows.
    expect(screen.getAllByText("60%").length).toBeGreaterThan(0);
    expect(screen.getByText("Open")).toBeTruthy();
    const found = sliders();
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    [],
    ["Position"],
    ["Position", "Tilt"],
    ["Position", "Tilt"],
  ]);
  expect(ZigbeeUi.entities["zigbee.cover"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 3],
  });
});

test("a curtain with the fewest fields has its buttons and no sliders", () => {
  show(CURTAIN);
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  expect(sliders()).toEqual([]);
  for (const name of ["Open", "Stop", "Close"])
    expect(button(name)).toBeTruthy();
});

test("each button moves the cover and shows where it goes until the hub says", () => {
  show(CURTAIN);
  fireEvent.click(button("Open"));
  expect(screen.getByText("Open")).toBeTruthy();
  fireEvent.click(button("Stop"));
  expect(screen.getByText("Stopped")).toBeTruthy();
  fireEvent.click(button("Close"));
  expect(screen.getByText("Closed")).toBeTruthy();
  expect(sent()).toEqual([
    { op: "zigbee.cover.open", args: {} },
    { op: "zigbee.cover.stop", args: {} },
    { op: "zigbee.cover.close", args: {} },
  ]);
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
});

test("a refused move puts the state back", async () => {
  show(BLIND);
  fireEvent.click(button("Close"));
  expect(screen.getByText("Closed")).toBeTruthy();
  host.calls[0]!.reject("Blind has no STOP");
  await waitFor(() => expect(screen.getByText("Open")).toBeTruthy());
  expect(host.notices).toEqual(["Error: Blind has no STOP"]);
});

test("the sliders go from closed to open and send the position or the tilt", () => {
  show(BLIND);
  const position = screen.getByRole("slider", { name: "Position" });
  expect([
    position.getAttribute("aria-valuemin"),
    position.getAttribute("aria-valuemax"),
    position.getAttribute("aria-valuenow"),
  ]).toEqual(["0", "100", "60"]);
  fireEvent.keyDown(position, { key: "ArrowRight" });
  fireEvent.keyDown(screen.getByRole("slider", { name: "Tilt" }), {
    key: "Home",
  });
  expect(sent()).toEqual([
    { op: "zigbee.cover.set", args: { position: 61 } },
    { op: "zigbee.cover.set", args: { tilt: 0 } },
  ]);
});

test("an offline cover's buttons and sliders wait", () => {
  show(BLIND, "detail", {
    state: { value: { ...BLIND }, status: "offline", at: 0 },
  });
  expect(button("Open").disabled).toBe(true);
  expect(
    screen
      .getByRole("slider", { name: "Position" })
      .hasAttribute("data-disabled"),
  ).toBe(true);
});
