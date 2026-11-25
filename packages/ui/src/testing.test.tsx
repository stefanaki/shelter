import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { PluginUi } from "./plugin-ui";
import { Card, Detail, entity, fakeHost } from "./testing";

const PLAYER = entity("spotify.pc", ["spotify.player", "media.player"], {
  state: "playing",
});
const TV = entity("lgtv.tv", ["lgtv.tv", "media.player"], { state: "idle" });

const UI: PluginUi = {
  entities: {
    "media.player": { card: () => <p>a player</p> },
    "spotify.player": {
      sizes: { min: [2, 1], default: [3, 2], max: [4, 4] },
      card: ({ size }) => (
        <p>
          spotify {size.w}x{size.h}
        </p>
      ),
      detail: () => <p>spotify detail</p>,
    },
  },
};

test("an entity is drawn by the entry of its first type that the UI registers", () => {
  fakeHost([PLAYER, TV]);
  render(
    <>
      <Card ui={UI} id="spotify.pc" size="min" />
      <Card ui={UI} id="lgtv.tv" />
      <Detail ui={UI} id="spotify.pc" />
      <Detail ui={UI} id="lgtv.tv" />
    </>,
  );
  expect(screen.getByText("spotify 2x1")).toBeTruthy();
  expect(screen.getByText("a player")).toBeTruthy();
  expect(screen.getAllByText(/detail/)).toHaveLength(1);
});
