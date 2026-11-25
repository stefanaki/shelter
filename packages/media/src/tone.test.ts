import { entity } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { playerTone } from "./tone";

test("a player has one tone while it plays or loads, fainter while paused, and none otherwise", () => {
  const player = (state: string) =>
    entity("spotify.pc", ["spotify.player", "media.player"], { state });
  const playing = playerTone(player("playing"));
  expect(playing?.rgb).toHaveLength(3);
  expect(
    playerTone(entity("screen.tv", "media.player", { state: "playing" })),
  ).toEqual(playing);
  expect(playerTone(player("buffering"))).toEqual(playing);
  const paused = playerTone(player("paused"));
  expect(paused?.rgb).toEqual(playing?.rgb);
  expect(paused?.level).toBeLessThan(playing?.level ?? 1);
  expect(playerTone(player("idle"))).toBeNull();
  expect(
    playerTone(entity("tapo.strip", "tapo.light", { state: "playing" })),
  ).toBeNull();
});
