import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { translator } from "./i18n";
import { Idle } from "./Idle";
import { clock, nightDim } from "./time";

const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 21, h, m, s);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("the clock and the date, in the hub's language, ticking", () => {
  vi.setSystemTime(at(14, 5, 9));
  const { container, rerender } = render(
    <Idle t={translator("en")} locale="en" />,
  );

  expect(container.querySelector(".clock")?.textContent).toBe("14:0509");
  expect(container.querySelector(".date")?.textContent).toBe(
    "Saturday, 21 November 2026",
  );
  act(() => vi.advanceTimersByTime(1000));
  expect(container.querySelector(".clock")?.textContent).toBe("14:0510");

  rerender(<Idle t={translator("el")} locale="el" />);
  expect(container.querySelector(".date")?.textContent).toBe(
    "Σάββατο, 21 Νοεμβρίου 2026",
  );
});

test("what is paused shows under the clock", () => {
  vi.setSystemTime(at(20));
  const item = {
    id: "jf:1",
    source: "jf",
    kind: "movie" as const,
    title: "The 400 Blows",
    subtitle: "1959",
  };
  const { container } = render(
    <Idle t={translator("en")} locale="en" paused={item} />,
  );

  expect(container.querySelector("[data-paused]")?.textContent).toBe(
    "PausedThe 400 Blows1959",
  );
});

test("the screen dims at night", () => {
  vi.setSystemTime(at(2));
  const { container } = render(<Idle t={translator("en")} locale="en" />);

  expect((container.querySelector(".night") as HTMLElement).style.opacity).toBe(
    "0.7",
  );
});

test("night dimming ramps in the evening and out in the morning", () => {
  expect(nightDim(at(12))).toBe(0);
  expect(nightDim(at(21, 59))).toBe(0);
  expect(nightDim(at(22, 45))).toBeCloseTo(0.35, 2);
  expect(nightDim(at(2))).toBe(0.7);
  expect(nightDim(at(6, 30))).toBeCloseTo(0.35, 2);
  expect(nightDim(at(7))).toBe(0);
});

test("positions read as minutes, or hours from an hour", () => {
  expect(clock(0)).toBe("0:00");
  expect(clock(605.4)).toBe("10:05");
  expect(clock(5400)).toBe("1:30:00");
  expect(clock(-3)).toBe("0:00");
});
