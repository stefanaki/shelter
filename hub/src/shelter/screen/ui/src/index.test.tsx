import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Card, entity, recordingHost } from "@shelter/sdk/testing";
import ScreenUi from "./index";

const PLAYER = "screen.tv";

test("a screen player's card shows what plays and pauses it", () => {
  const playing = {
    state: "playing",
    position: 60,
    duration: 5400,
    item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows" },
  };
  const host = recordingHost([entity(PLAYER, "media_player", playing, { name: "Living room TV" })]);
  render(<Card ui={ScreenUi} id={PLAYER} />);

  expect(screen.getByText(/The 400 Blows/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(host.sent).toEqual([{ action: "media.control", args: { player: PLAYER, command: "toggle" } }]);
});

test("pages, the idle screen and other entities are not drawn", () => {
  const host = recordingHost([entity(PLAYER, "media_player"), entity("screen.x", "tv")]);
  expect(ScreenUi({ slot: "page", page: PLAYER, surface: "mobile" })).toBeNull();
  expect(ScreenUi({ slot: "idle", entity: host.entity(PLAYER), surface: "tv" })).toBeNull();
  expect(ScreenUi({ slot: "card", entity: host.entity("screen.x"), surface: "mobile" })).toBeNull();
});
