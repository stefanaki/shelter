import { fakeHost } from "@shelter/sdk/testing";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Spectrum } from "./Spectrum";

/** A 2D context that keeps the bars drawn since the last clear, as [x, y, w, h]. */
function fakeContext() {
  const rects: number[][] = [];
  const ctx = {
    fillStyle: "",
    globalAlpha: 1,
    clearRect: () => void rects.splice(0),
    fillRect: (...r: number[]) => void rects.push(r),
  };
  return { ctx, rects };
}

let frames: FrameRequestCallback[] = [];
const flush = () => {
  const due = frames;
  frames = [];
  due.forEach((f) => f(performance.now()));
};

beforeEach(() => {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) =>
    frames.push(f),
  );
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
  // Reduced motion: a frame is drawn at once, without easing.
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) => ({ matches: true, media }) as MediaQueryList,
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Spectrum", () => {
  it("watches its topic while it is shown", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const host = fakeHost();

    const { unmount } = render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
      />,
    );
    expect(screen.getByRole("img", { name: "Spectrum" })).toBeTruthy();
    expect(host.watched()).toEqual(["spotify.spectrum spotify.pc"]);

    unmount();
    expect(host.watched()).toEqual([]);
  });

  it("draws one bar per band, as tall as its level", () => {
    const { ctx, rects } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      100,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    const host = fakeHost();
    render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
      />,
    );

    host.publish("spotify.spectrum", "spotify.pc", { bands: [255, 0, 128] });
    flush();

    const [loud, quiet, half] = rects.slice(0, 3).map((r) => r[3]!);
    expect(rects).toHaveLength(6); // three bars, then their peaks
    expect(loud).toBeGreaterThan(half!);
    expect(half).toBeGreaterThan(quiet!);
  });

  it("lets its bars fall when the frames stop", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { ctx, rects } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      100,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    const host = fakeHost();
    render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
      />,
    );
    host.publish("spotify.spectrum", "spotify.pc", { bands: [255] });
    flush();

    vi.advanceTimersByTime(300);
    flush();

    expect(rects[0]![3]).toBe(1); // the floor: one device pixel
  });

  it("paused, watches nothing and lets its bars fall to rest", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { ctx, rects } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      100,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    const host = fakeHost();
    const spectrum = (paused: boolean) => (
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
        paused={paused}
      />
    );
    const view = render(spectrum(false));
    host.publish("spotify.spectrum", "spotify.pc", { bands: [255] });
    flush();

    view.rerender(spectrum(true));
    expect(host.watched()).toEqual([]);
    vi.advanceTimersByTime(300);
    flush();
    expect(rects[0]![3]).toBe(1);
  });

  it("before any frame, draws a row at rest across its width", () => {
    const { ctx, rects } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      100,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    fakeHost();
    render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
        paused
      />,
    );
    flush();

    const bars = rects.slice(0, rects.length / 2);
    expect(bars.length).toBeGreaterThan(1);
    expect(bars.every((r) => r[3] === 1)).toBe(true);
    const last = bars[bars.length - 1]!;
    expect(last[0]! + last[2]!).toBeCloseTo(100);
  });

  it("takes the card's colour again when it starts after resting", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { ctx } = fakeContext();
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      get: () => fills.at(-1) ?? "",
      set: (v: string) => void fills.push(v),
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      100,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    let on = "rgb(250 204 21)";
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () =>
        ({
          getPropertyValue: (name: string) =>
            name === "--on" ? on : "rgb(255 255 255)",
        }) as CSSStyleDeclaration,
    );
    const host = fakeHost();
    render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
      />,
    );
    host.publish("spotify.spectrum", "spotify.pc", { bands: [255] });
    flush();
    vi.advanceTimersByTime(300); // the frames stop: the bars fall and the drawing rests
    for (
      let at = performance.now();
      frames.length > 0 && at < performance.now() + 10_000;
    ) {
      const due = frames;
      frames = [];
      due.forEach((f) => f((at += 100)));
    }
    expect(frames).toEqual([]);

    on = "rgb(167 139 250)"; // the card takes its tone
    fills.length = 0;
    host.publish("spotify.spectrum", "spotify.pc", { bands: [255] });
    flush();
    expect(fills[0]).toBe("rgb(167 139 250)");
  });

  it("gives neighbouring bands one bar where the width is short", () => {
    const { ctx, rects } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
      40,
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientHeight",
      "get",
    ).mockReturnValue(40);
    const host = fakeHost();
    render(
      <Spectrum
        channel="spotify.spectrum"
        topic="spotify.pc"
        label="Spectrum"
      />,
    );

    host.publish("spotify.spectrum", "spotify.pc", {
      bands: [...Array<number>(63).fill(0), 255],
    });
    flush();

    // 40 px holds ten bars: 64 bands in bars of seven, the last one holding the loud band.
    expect(rects).toHaveLength(20);
    expect(rects[9]![3]).toBeGreaterThan(rects[0]![3]!);
  });
});
