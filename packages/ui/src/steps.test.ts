import { expect, test } from "vitest";
import { stepLabel } from "./steps";

test("step labels resolve known entity arguments and honor hide/quote options", () => {
  const entities = {
    "spotify.pc": { name: "PC" },
    "pipewire.speakers": { name: "Speakers" },
    "zigbee.router": { name: "Hall router" },
  };
  expect(
    stepLabel(
      {
        target: "spotify.pc",
        op: "media.player.play",
        args: { item: "spotify.library:x", resume: true },
      },
      entities,
      { hide: ["item"] },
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
      { quote: ["query"] },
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
        args: { output: "pipewire.speakers", router: "zigbee.router" },
      },
      entities,
    ),
  ).toBe("media.player.play_on · PC · Speakers · Hall router");
});

test("a quoted argument that looks like an entity id stays a quoted text", () => {
  expect(
    stepLabel(
      {
        target: "jellyfin.library",
        op: "media.library.search",
        args: { query: "bbc.com" },
      },
      { "jellyfin.library": { name: "Films" } },
      { quote: ["query"] },
    ),
  ).toBe("media.library.search · Films · “bbc.com”");
});

test("an assistant's own tool has no target", () => {
  expect(
    stepLabel(
      { target: null, op: "remember", args: { fact: "the cat is Miso" } },
      {},
      { quote: ["fact"] },
    ),
  ).toBe("remember · “the cat is Miso”");
  expect(
    stepLabel(
      { target: null, op: "show", args: { entities: ["x.y"] } },
      { "x.y": { name: "Lamp" } },
    ),
  ).toBe("show · Lamp");
});
