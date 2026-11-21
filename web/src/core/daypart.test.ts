import { afterEach, describe, expect, it, vi } from "vitest";
import { daypartOf, followDaypart } from "./daypart";

const at = (hours: number, minutes = 0) => new Date(2026, 10, 21, hours, minutes);

describe("the daypart", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    [at(5, 59), "night"],
    [at(6, 0), "morning"],
    [at(9, 59), "morning"],
    [at(10, 0), "day"],
    [at(16, 59), "day"],
    [at(17, 0), "dusk"],
    [at(19, 59), "dusk"],
    [at(20, 0), "night"],
    [at(23, 59), "night"],
    [at(0, 0), "night"],
  ])("at %s is %s", (time, part) => {
    expect(daypartOf(time)).toBe(part);
  });

  it("marks the root now and renews the mark each minute until stopped", () => {
    vi.useFakeTimers();
    const root = document.createElement("html");
    let now = at(16, 59);
    const stop = followDaypart(root, () => now);
    expect(root.dataset.daypart).toBe("day");

    now = at(17, 0);
    vi.advanceTimersByTime(60_000);
    expect(root.dataset.daypart).toBe("dusk");

    stop();
    now = at(20, 0);
    vi.advanceTimersByTime(60_000);
    expect(root.dataset.daypart).toBe("dusk");
  });
});
