import { fireEvent, render, screen } from "@testing-library/react";
import { PlusIcon } from "@phosphor-icons/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "./IconButton";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "./repeat";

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
    render(
      <IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />,
    );
    hold(
      screen.getByRole("button", { name: "Volume up" }),
      REPEAT_DELAY_MS + 2 * REPEAT_EVERY_MS + 10,
    );
    expect(onClick).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000); // released: no more
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("clicks once for a tap", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(
      <IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />,
    );
    hold(screen.getByRole("button", { name: "Volume up" }), 100);
    vi.advanceTimersByTime(1000);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not click for a touch that turns into a scroll, nor swallow the next press", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(
      <IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />,
    );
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
    render(
      <IconButton
        icon={PlusIcon}
        label="Volume up"
        repeat
        onPointerDown={onPointerDown}
        onClick={() => undefined}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Volume up" }), {
      button: 0,
      pointerId: 1,
    });
    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });

  it("clicks once for a keyboard or remote press", () => {
    const onClick = vi.fn();
    render(
      <IconButton icon={PlusIcon} label="Volume up" repeat onClick={onClick} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Volume up" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not repeat when disabled", () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(
      <IconButton
        icon={PlusIcon}
        label="Volume up"
        repeat
        disabled
        onClick={onClick}
      />,
    );
    hold(screen.getByRole("button", { name: "Volume up" }), 1000);
    expect(onClick).not.toHaveBeenCalled();
  });
});
