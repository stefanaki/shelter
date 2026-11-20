import type { PluginUi } from "@shelter/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { Card, entity, fakeHost, recordingHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import SpotifyUi from "./index";

const LIB = "spotify.library";
const PC = "spotify.pc";
const COVER = "ab67616d0000b2731111";

test("the library's card is the media browser, with artwork through the hub", async () => {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const host = fakeHost([entity(LIB, "media_source", { server: "Giorgos" }, { name: "Music" })], {
    answer(action, args) {
      calls.push({ action, args });
      return {
        source: LIB,
        items: [
          { id: `${LIB}:spotify:album:1`, source: LIB, kind: "album", title: "Pastel Blues", image: COVER, playable: true, browsable: true },
        ],
      };
    },
  });
  const { container } = render(<>{SpotifyUi.card!({ entity: host.entity(LIB), size: { w: 4, h: 2 }, surface: "mobile" })}</>);

  expect(await screen.findByText("Pastel Blues")).toBeTruthy();
  expect(container.querySelector("h3")?.textContent).toBe("Music");
  expect(calls).toEqual([{ action: "media.browse", args: { source: LIB } }]);
  expect(container.querySelector(".media-poster img")?.getAttribute("src")).toBe(
    `/api/media/spotify.library/image/${COVER}?w=240`,
  );
});

test("a player's card shows what plays and pauses it", () => {
  const playing = {
    state: "playing",
    position: 30,
    position_at: Date.now() / 1000,
    duration: 200,
    volume: 50,
    item: { id: `${LIB}:spotify:track:1`, source: LIB, kind: "track", title: "Sinnerman", subtitle: "Nina Simone" },
  };
  const host = recordingHost([entity(PC, "media_player", playing, { name: "PC" })]);
  render(<Card ui={SpotifyUi} id={PC} />);

  expect(screen.getByText(/Sinnerman/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(host.sent).toEqual([{ action: "media.control", args: { player: PC, command: "toggle" } }]);
});

test("pages, the idle screen and other entities are not drawn", () => {
  const host = fakeHost([entity(LIB, "media_source"), entity("spotify.x", "tv")]);
  expect(SpotifyUi.card!({ entity: host.entity("spotify.x"), size: { w: 4, h: 2 }, surface: "mobile" })).toBeNull();
  expect((SpotifyUi as PluginUi).page).toBeUndefined();
  expect((SpotifyUi as PluginUi).idle).toBeUndefined();
});
