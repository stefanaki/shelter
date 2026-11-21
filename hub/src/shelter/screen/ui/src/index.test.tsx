import { playerTone, type CardSizes, type PluginUi } from "@shelter/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Card, entity, recordingHost } from "@shelter/sdk/testing";
import ScreenUi from "./index";

const PLAYER = "screen.tv";
const playing = {
  state: "playing",
  position: 60,
  duration: 5400,
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows" },
};

const show = (size: keyof CardSizes) => {
  const host = recordingHost([entity(PLAYER, "media_player", playing, { name: "Living room TV", capabilities: ["seek"] })]);
  const view = render(<Card ui={ScreenUi} id={PLAYER} size={size} />);
  return { host, view };
};

test("a screen player's card shows what plays and pauses it", () => {
  const { host } = show("min");
  expect(screen.getByText("The 400 Blows")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(host.sent).toEqual([{ action: "media.control", args: { player: PLAYER, command: "toggle" } }]);
});

test("the card adds the position, then the transport, as it grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const { view } = show(size);
    const found = [!!screen.queryByRole("slider", { name: "Position" }), !!screen.queryByRole("button", { name: "Forward 10 seconds" })];
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    [false, false],
    [true, false],
    [true, true],
  ]);
});

test("pages, the idle screen, the detail and other entities are not drawn", () => {
  const host = recordingHost([entity(PLAYER, "media_player"), entity("screen.x", "tv")]);
  expect((ScreenUi as PluginUi).page).toBeUndefined();
  expect((ScreenUi as PluginUi).idle).toBeUndefined();
  expect((ScreenUi as PluginUi).detail).toBeUndefined();
  expect(ScreenUi.card({ entity: host.entity("screen.x"), size: { w: 4, h: 2 }, surface: "mobile" })).toBeNull();
});

test("a screen that plays is toned; one that is idle is not", () => {
  expect(ScreenUi.tone(entity(PLAYER, "media_player", playing))).toEqual(playerTone(entity(PLAYER, "media_player", playing)));
  expect(ScreenUi.tone(entity(PLAYER, "media_player", playing))).not.toBeNull();
  expect(ScreenUi.tone(entity(PLAYER, "media_player", { state: "idle" }))).toBeNull();
});
