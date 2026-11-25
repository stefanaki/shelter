import { entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { mediaClient } from "../testing";
import { PlayerPicker, usePlayerPick } from "./PlayerPicker";

const library = entity("jellyfin.library", "media.library", {
  features: { streams: true },
});
const screenOf = (id: string, name: string) =>
  entity(
    id,
    "media.player",
    { state: "idle", features: { streams: true } },
    { name },
  );

function Pick() {
  return <PlayerPicker {...usePlayerPick(library.id)} />;
}

test("this client's own player comes first, as This device, and is picked", () => {
  fakeHost([
    library,
    screenOf("screen.tv", "Living room"),
    screenOf("screen.owner_phone", "Owner phone"),
  ]);

  render(<Pick />, {
    wrapper: mediaClient({ ownPlayer: "screen.owner_phone" }),
  });

  fireEvent.click(screen.getByRole("button", { name: /^This device/ }));
  const radios = screen.getAllByRole("radio");
  expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
    "This device",
    "Living room",
  ]);
  expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
});

test("another device's web player keeps its name", () => {
  fakeHost([
    library,
    screenOf("screen.tv", "Living room"),
    screenOf("screen.laptop", "Laptop"),
  ]);

  render(<Pick />);

  fireEvent.click(screen.getByRole("button", { name: /^Living room/ }));
  expect(
    screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")),
  ).toEqual(["Living room", "Laptop"]);
});
