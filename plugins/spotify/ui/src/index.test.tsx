import { render, screen } from "@testing-library/react";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import SpotifyUi from "./index";

const LIB = "spotify.library";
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
  const { container } = render(<>{SpotifyUi({ slot: "card", entity: host.entity(LIB), surface: "mobile" })}</>);

  expect(await screen.findByText("Pastel Blues")).toBeTruthy();
  expect(container.querySelector("h3")?.textContent).toBe("Music");
  expect(calls).toEqual([{ action: "media.browse", args: { source: LIB } }]);
  expect(container.querySelector(".media-poster img")?.getAttribute("src")).toBe(
    `/api/media/spotify.library/image/${COVER}?w=240`,
  );
});

test("players, pages and the idle screen are not drawn yet", () => {
  const host = fakeHost([entity(LIB, "media_source"), entity("spotify.pc", "media_player", { state: "idle" })]);
  expect(SpotifyUi({ slot: "card", entity: host.entity("spotify.pc"), surface: "mobile" })).toBeNull();
  expect(SpotifyUi({ slot: "page", page: LIB, surface: "mobile" })).toBeNull();
  expect(SpotifyUi({ slot: "idle", entity: host.entity(LIB), surface: "tv" })).toBeNull();
});
