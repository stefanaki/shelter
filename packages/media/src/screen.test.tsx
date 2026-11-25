// A screen (the media plugin's `media.screen`) registers no entry of its own: the
// `media.player` entry draws its card and its detail.
import { type CardSizes } from "@shelter/sdk";
import { Card, Detail, entity, recordingHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { playerTone } from "./tone";
import { mediaUi } from "./ui";

const PLAYER = "media.tv";
const TYPES = ["media.screen", "media.player"];
const FEATURES = { streams: true, seek: true, stop: true };
const playing = {
  state: "playing",
  position: 60,
  duration: 5400,
  features: FEATURES,
  item: {
    id: "jellyfin.library:item:x",
    source: "jellyfin.library",
    kind: "movie",
    title: "The 400 Blows",
  },
};

const show = (size: keyof CardSizes) => {
  const host = recordingHost([
    entity(PLAYER, TYPES, playing, { name: "Living room TV" }),
  ]);
  const view = render(<Card ui={mediaUi} id={PLAYER} size={size} />);
  return { host, view };
};

test("a screen's card shows what plays and pauses it", () => {
  const { host } = show("min");
  expect(screen.getByText("The 400 Blows")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(host.sent).toEqual([
    { target: PLAYER, op: "media.player.control", args: { command: "toggle" } },
  ]);
});

test("the card adds the position, then the transport, as it grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const { view } = show(size);
    const found = [
      !!screen.queryByRole("slider", { name: "Position" }),
      !!screen.queryByRole("button", { name: "Forward 10 seconds" }),
    ];
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    [false, false],
    [true, false],
    [true, true],
  ]);
});

test("a screen's detail is the player's full controls", () => {
  recordingHost([entity(PLAYER, TYPES, playing, { name: "Living room TV" })]);
  render(<Detail ui={mediaUi} id={PLAYER} />);
  expect(screen.getByRole("heading", { name: "The 400 Blows" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
});

test("a screen that plays is toned; one that is idle is not", () => {
  const tone = mediaUi.entities["media.player"].tone;
  expect(tone(entity(PLAYER, TYPES, playing))).toEqual(
    playerTone(entity(PLAYER, TYPES, playing)),
  );
  expect(tone(entity(PLAYER, TYPES, playing))).not.toBeNull();
  expect(tone(entity(PLAYER, TYPES, { state: "idle" }))).toBeNull();
});
