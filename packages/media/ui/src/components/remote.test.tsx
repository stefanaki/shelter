import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "@shelter/sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DPad } from "./DPad";
import { Rocker } from "./Rocker";

afterEach(() => vi.useRealTimers());

const hold = (button: HTMLElement, ms: number) => {
  fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
  vi.advanceTimersByTime(ms);
  fireEvent.pointerUp(button, { pointerId: 1 });
  fireEvent.click(button); // the click after a held press
};

const KEYS = { up: "Up", down: "Down", left: "Left", right: "Right", ok: "OK" };

describe("DPad", () => {
  it("presses each key by name", () => {
    const onPress = vi.fn();
    render(<DPad label="Arrows" keys={KEYS} onPress={onPress} />);
    expect(screen.getByRole("group", { name: "Arrows" })).toBeTruthy();
    for (const name of ["Up", "Left", "OK", "Right", "Down"])
      fireEvent.click(screen.getByRole("button", { name }));
    expect(onPress.mock.calls.flat()).toEqual([
      "up",
      "left",
      "ok",
      "right",
      "down",
    ]);
  });

  it("repeats a held arrow but not OK", () => {
    vi.useFakeTimers();
    const onPress = vi.fn();
    render(<DPad label="Arrows" keys={KEYS} onPress={onPress} />);
    const held = REPEAT_DELAY_MS + REPEAT_EVERY_MS + 10;
    hold(screen.getByRole("button", { name: "Right" }), held);
    hold(screen.getByRole("button", { name: "OK" }), held);
    expect(onPress.mock.calls.flat()).toEqual(["right", "right", "ok"]);
  });

  it("disables every key", () => {
    render(
      <DPad label="Arrows" keys={KEYS} onPress={() => undefined} disabled />,
    );
    for (const button of screen.getAllByRole("button"))
      expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Rocker", () => {
  it("shows its name and presses up and down, repeating while held", () => {
    vi.useFakeTimers();
    const onPress = vi.fn();
    render(
      <Rocker
        label="vol"
        keys={{ up: "Volume up", down: "Volume down" }}
        onPress={onPress}
      />,
    );
    expect(screen.getByRole("group", { name: "vol" }).textContent).toBe("vol");
    fireEvent.click(screen.getByRole("button", { name: "Volume up" }));
    hold(
      screen.getByRole("button", { name: "Volume down" }),
      REPEAT_DELAY_MS + REPEAT_EVERY_MS + 10,
    );
    expect(onPress.mock.calls.flat()).toEqual(["up", "down", "down"]);
  });
});
