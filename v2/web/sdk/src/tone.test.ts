import { expect, test } from "vitest";
import { entity } from "./testing";
import { hexTone, kelvinTone, playerTone } from "./tone";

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

test("a player has one tone while it plays or loads, fainter while paused, and none otherwise", () => {
  const player = (state: string) => entity("spotify.pc", "media_player", { state });
  const playing = playerTone(player("playing"));
  expect(playing?.rgb).toHaveLength(3);
  expect(playerTone(entity("screen.tv", "media_player", { state: "playing" }))).toEqual(playing);
  expect(playerTone(player("buffering"))).toEqual(playing);
  const paused = playerTone(player("paused"));
  expect(paused?.rgb).toEqual(playing?.rgb);
  expect(paused?.level).toBeLessThan(playing?.level ?? 1);
  expect(playerTone(player("idle"))).toBeNull();
  expect(playerTone(entity("tapo.strip", "tapo.light", { state: "playing" }))).toBeNull();
});
