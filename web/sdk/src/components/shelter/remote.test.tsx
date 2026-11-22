import { fireEvent, render, screen } from "@testing-library/react";
import { PlusIcon } from "@phosphor-icons/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DPad } from "./DPad";
import { IconButton } from "./IconButton";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "./repeat";
import { Rocker } from "./Rocker";

afterEach(() => vi.useRealTimers());

const hold = (button: HTMLElement, ms: number) => {
  fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
  vi.advanceTimersByTime(ms);
  fireEvent.pointerUp(button, { pointerId: 1 });
  fireEvent.click(button); // the click after a held press
};

describe("IconButton with repeat", () => {
  it("clicks after the delay and again while held, and not on the click that follows", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />);
    hold(screen.getByRole("button", { name: "Volume up" }), REPEAT_DELAY_MS + 2 * REPEAT_EVERY_MS + 10);
    expect(onClick).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000); // released: no more
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("clicks once for a tap", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />);
    hold(screen.getByRole("button", { name: "Volume up" }), 100);
    vi.advanceTimersByTime(1000);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not click for a touch that turns into a scroll, nor swallow the next press", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Volume up" });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    vi.advanceTimersByTime(REPEAT_DELAY_MS + 10);
    fireEvent.pointerCancel(button, { pointerId: 1 });
    vi.advanceTimersByTime(1000);
    expect(onClick).toHaveBeenCalledTimes(1); // the hold had begun to repeat
    fireEvent.click(button); // a keyboard or remote press
    expect(onClick).toHaveBeenCalledTimes(2);

    onClick.mockClear();
    fireEvent.pointerDown(button, { button: 0, pointerId: 2 });
    vi.advanceTimersByTime(100);
    fireEvent.pointerCancel(button, { pointerId: 2 });
    vi.advanceTimersByTime(1000);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps the caller's pointer handlers", () => {
    const onPointerDown = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat onPointerDown={onPointerDown} onClick={() => undefined} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Volume up" }), { button: 0, pointerId: 1 });
    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });

  it("clicks once for a keyboard or remote press", () => {
    const onClick = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Volume up" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not repeat when disabled", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<IconButton icon={PlusIcon} label="Volume up" repeat disabled onClick={onClick} />);
    hold(screen.getByRole("button", { name: "Volume up" }), 1000);
    expect(onClick).not.toHaveBeenCalled();
  });
});

const KEYS = { up: "Up", down: "Down", left: "Left", right: "Right", ok: "OK" };

describe("DPad", () => {
  it("presses each key by name", () => {
    const onPress = vi.fn();
    render(<DPad label="Arrows" keys={KEYS} onPress={onPress} />);
    expect(screen.getByRole("group", { name: "Arrows" })).toBeTruthy();
    for (const name of ["Up", "Left", "OK", "Right", "Down"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(onPress.mock.calls.flat()).toEqual(["up", "left", "ok", "right", "down"]);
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
    render(<DPad label="Arrows" keys={KEYS} onPress={() => undefined} disabled />);
    for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Rocker", () => {
  it("shows its name and presses up and down, repeating while held", () => {
    vi.useFakeTimers();
    const onPress = vi.fn();
    render(<Rocker label="vol" keys={{ up: "Volume up", down: "Volume down" }} onPress={onPress} />);
    expect(screen.getByRole("group", { name: "vol" }).textContent).toBe("vol");
    fireEvent.click(screen.getByRole("button", { name: "Volume up" }));
    hold(screen.getByRole("button", { name: "Volume down" }), REPEAT_DELAY_MS + REPEAT_EVERY_MS + 10);
    expect(onPress.mock.calls.flat()).toEqual(["up", "down", "down"]);
  });
});
