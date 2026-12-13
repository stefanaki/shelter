import { expect, test } from "vitest";
import { hexTone, kelvinTone, powerTone, signalTone } from "./tone";

test("a hex colour gives its channels, at a level when given", () => {
  expect(hexTone("#ff6b5e")).toEqual({ rgb: [255, 107, 94] });
  expect(hexTone("#7FB8FF", 0.7)).toEqual({ rgb: [127, 184, 255], level: 0.7 });
});

test("a level is held between 0 and 1", () => {
  expect(hexTone("#000000", 1.5)?.level).toBe(1);
  expect(kelvinTone(4000, -0.2).level).toBe(0);
});

test("a colour that is not #rrggbb gives no tone", () => {
  expect(hexTone("red")).toBeNull();
  expect(hexTone("#fff")).toBeNull();
  expect(hexTone("#gg0000")).toBeNull();
});

test("a warm white is orange, a cool white near white", () => {
  expect(kelvinTone(2700)).toEqual({ rgb: [255, 167, 87] });
  expect(kelvinTone(6500, 0.5)).toEqual({ rgb: [255, 254, 250], level: 0.5 });
  expect(kelvinTone(10000).rgb[2]).toBe(255);
  expect(kelvinTone(1500).rgb[2]).toBe(0);
});

test("a signal names what is wrong, at a level held between 0 and 1", () => {
  expect(signalTone("alarm")).toEqual({ signal: "alarm" });
  expect(signalTone("warning", 1.4)).toEqual({ signal: "warning", level: 1 });
});

test("power is warm, fuller as it draws more, and full when its draw is unknown", () => {
  expect(powerTone()).toEqual({ rgb: [245, 181, 68] });
  expect(powerTone(null)).toEqual({ rgb: [245, 181, 68] });
  expect(powerTone(0).level).toBeCloseTo(0.3);
  const lamp = powerTone(8).level ?? 0;
  const heater = powerTone(1500).level ?? 0;
  expect(lamp).toBeGreaterThan(0.3);
  expect(heater).toBeGreaterThan(lamp);
  expect(powerTone(5000).level).toBe(1);
  expect(powerTone(-3).level).toBeCloseTo(0.3);
});
