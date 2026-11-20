import type { PluginUi } from "@shelter/sdk";
import { render, screen } from "@testing-library/react";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import JellyfinUi from "./index";

const LIB = "jellyfin.library";

test("the library's card is the media browser, with artwork through the hub", async () => {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const host = fakeHost([entity(LIB, "media_source", { server: "Den" }, { name: "Films" })], {
    answer(action, args) {
      calls.push({ action, args });
      return {
        source: LIB,
        items: [
          { id: `${LIB}:view:1`, source: LIB, kind: "folder", title: "Movies", image: "a/Primary/1", playable: false, browsable: true },
        ],
      };
    },
  });
  const { container } = render(<>{JellyfinUi.card!({ entity: host.entity(LIB), size: { w: 4, h: 2 }, surface: "mobile" })}</>);

  expect(await screen.findByText("Movies")).toBeTruthy();
  expect(container.querySelector("h3")?.textContent).toBe("Films");
  expect(calls).toEqual([{ action: "media.browse", args: { source: LIB } }]);
  expect(container.querySelector(".media-poster img")?.getAttribute("src")).toBe(
    "/api/media/jellyfin.library/image/a/Primary/1?w=240",
  );
});

test("pages and the idle screen are not drawn", () => {
  fakeHost([entity(LIB, "media_source")]);
  expect((JellyfinUi as PluginUi).page).toBeUndefined();
  expect((JellyfinUi as PluginUi).idle).toBeUndefined();
});
