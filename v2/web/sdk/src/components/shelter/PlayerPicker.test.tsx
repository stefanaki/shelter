import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { entity, fakeHost } from "../../testing";
import { PlayerPicker, usePlayerPick } from "./PlayerPicker";

const library = entity("jellyfin.library", "media_source", {}, { capabilities: ["browse", "stream"] });
const screenOf = (id: string, name: string) => entity(id, "media_player", { state: "idle" }, { name, capabilities: ["play", "stream"] });

function Pick() {
  return <PlayerPicker {...usePlayerPick(library.id)} />;
}

test("this client's own player comes first, as This device, and is picked", () => {
  fakeHost([library, screenOf("screen.tv", "Living room"), screenOf("screen.owner_phone", "Owner phone")], {
    ownPlayer: "screen.owner_phone",
  });

  render(<Pick />);

  fireEvent.click(screen.getByRole("button", { name: /^This device/ }));
  const radios = screen.getAllByRole("radio");
  expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(["This device", "Living room"]);
  expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
});

test("another device's web player keeps its name", () => {
  fakeHost([library, screenOf("screen.tv", "Living room"), screenOf("screen.laptop", "Laptop")]);

  render(<Pick />);

  fireEvent.click(screen.getByRole("button", { name: /^Living room/ }));
  expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["Living room", "Laptop"]);
});
