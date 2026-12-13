import { entity } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { outputTone, playerTone } from "./tone";
import type { AudioOutputState } from "./types.gen";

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

test("an output takes the playing colour while sound goes to it, fainter while only chosen", () => {
  const output = (value: Partial<AudioOutputState>) =>
    entity("pipewire.speakers", ["pipewire.output", "media.audio_output"], {
      active: false,
      connected: true,
      ...value,
    });
  const player = playerTone(
    entity("spotify.pc", "media.player", { state: "playing" }),
  );
  const playing = outputTone(output({ active: true, players: ["spotify.pc"] }));
  expect(playing).toEqual(player);
  const chosen = outputTone(output({ active: true }));
  expect(chosen?.rgb).toEqual(player?.rgb);
  expect(chosen?.level).toBeLessThan(1);
  expect(outputTone(output({}))).toBeNull();
  expect(outputTone(output({ connected: false }))).toBeNull();
});

test("a connected Bluetooth output that is not chosen has a faint tone of its own", () => {
  const headset = (value: Partial<AudioOutputState>) =>
    entity("pipewire.headset", "media.audio_output", {
      active: false,
      connected: true,
      connection: "bluetooth",
      ...value,
    });
  const there = outputTone(headset({}));
  expect(there?.level).toBeLessThan(1);
  expect(there?.rgb).not.toEqual(outputTone(headset({ active: true }))?.rgb);
  expect(outputTone(headset({ connected: false }))).toBeNull();
  expect(
    outputTone(entity("tapo.strip", "tapo.light", { active: true })),
  ).toBeNull();
});
