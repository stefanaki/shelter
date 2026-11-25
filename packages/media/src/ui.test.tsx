import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { mediaClient } from "./testing";
import { mediaUi } from "./ui";

const film = {
  id: "jellyfin.library:item:x",
  source: "jellyfin.library",
  kind: "movie",
  title: "The 400 Blows",
};

test("a plugin's player with no entry of its own gets the player card and its full controls", () => {
  fakeHost([
    entity(
      "spotify.pc",
      ["spotify.player", "media.player"],
      { state: "playing", item: film, features: { stop: true } },
      { name: "PC" },
    ),
  ]);
  const card = render(<Card ui={mediaUi} id="spotify.pc" />);
  expect(screen.getByText("The 400 Blows")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  card.unmount();

  render(<Detail ui={mediaUi} id="spotify.pc" />);
  expect(screen.getByRole("heading", { name: "The 400 Blows" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
});

test("a player's detail closes after Stop, as the shell's dialog and the mini-player's popover need", () => {
  fakeHost([
    entity(
      "spotify.pc",
      ["spotify.player", "media.player"],
      { state: "playing", item: film, features: { stop: true } },
      { name: "PC" },
    ),
  ]);
  const close = vi.fn();
  render(<Detail ui={mediaUi} id="spotify.pc" close={close} />);
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(close).toHaveBeenCalledOnce();
});

test("a stream source's card is its picture: a still when small, live from the default size", () => {
  fakeHost([
    entity(
      "webcam.desk",
      ["webcam.camera", "media.stream_source"],
      { streaming: false },
      { name: "Desk" },
    ),
  ]);
  const small = render(<Card ui={mediaUi} id="webcam.desk" size="min" />, {
    wrapper: mediaClient(),
  });
  expect(
    small.container.querySelector("[data-video]")?.getAttribute("data-video"),
  ).toBe("still");
  small.unmount();

  const large = render(<Card ui={mediaUi} id="webcam.desk" />, {
    wrapper: mediaClient(),
  });
  expect(
    large.container.querySelector("[data-video]")?.getAttribute("data-video"),
  ).toBe("live");
});

test("a player's card takes the player's tone while it plays", () => {
  const playing = entity("spotify.pc", "media.player", {
    state: "playing",
    item: film,
  });
  expect(mediaUi.entities["media.player"].tone(playing)).not.toBeNull();
  expect(
    mediaUi.entities["media.player"].tone(
      entity("spotify.pc", "media.player", { state: "idle" }),
    ),
  ).toBeNull();
});
