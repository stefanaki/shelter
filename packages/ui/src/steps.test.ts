import { expect, test } from "vitest";
import { stepLabel } from "./steps";

test("step labels name the target and the entities in the arguments, and skip ids", () => {
  const entities = {
    "spotify.pc": { name: "PC" },
    "pipewire.speakers": { name: "Speakers" },
  };
  expect(
    stepLabel(
      {
        target: "spotify.pc",
        op: "media.player.play",
        args: { item: "spotify.library:x", resume: true },
      },
      entities,
    ),
  ).toBe("media.player.play · PC · resume");
  expect(
    stepLabel(
      {
        target: "jellyfin.library",
        op: "media.library.search",
        args: { query: "1900" },
      },
      entities,
    ),
  ).toBe("media.library.search · jellyfin.library · “1900”");
  expect(
    stepLabel(
      {
        target: "x.y",
        op: "tapo.light.set",
        args: { on: false, brightness: 25 },
      },
      {},
    ),
  ).toBe("tapo.light.set · x.y · on: off · brightness 25");
  expect(
    stepLabel(
      {
        target: "spotify.pc",
        op: "media.player.play_on",
        args: { output: "pipewire.speakers" },
      },
      entities,
    ),
  ).toBe("media.player.play_on · PC · Speakers");
});

test("an assistant's own tool has no target", () => {
  expect(
    stepLabel(
      { target: null, op: "remember", args: { fact: "the cat is Miso" } },
      {},
    ),
  ).toBe("remember · “the cat is Miso”");
  expect(
    stepLabel(
      { target: null, op: "show", args: { entities: ["x.y"] } },
      { "x.y": { name: "Lamp" } },
    ),
  ).toBe("show · Lamp");
});
