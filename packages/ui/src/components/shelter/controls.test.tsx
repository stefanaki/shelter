import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { colourName, kelvinGradient } from "../../colours";
import { entity, fakeHost } from "../../testing";
import { Choices } from "./Choices";
import { ColourSwatches } from "./ColourSwatches";
import { RangeSlider } from "./RangeSlider";

const LAMP = entity("tapo.lamp", "tapo.light", {
  on: false,
  brightness: 40,
  colors: ["#ff0000", "#00ff00"],
  effect: "none",
});

describe("a light's colours and whites", () => {
  it("offers named light colours, marks the one near the light's, and a custom one", () => {
    fakeHost([LAMP]);
    const sent: string[] = [];
    render(
      <ColourSwatches
        label="Colour"
        // A bulb reports back a colour near the one it was sent.
        selected="#5a8bfe"
        custom
        onSelect={(colour) => sent.push(colour)}
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Colour" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual([
      "Red",
      "Orange",
      "Gold",
      "Green",
      "Cyan",
      "Blue",
      "Purple",
      "Pink",
    ]);
    expect(
      screen.getByRole("radio", { name: "Blue" }).getAttribute("aria-checked"),
    ).toBe("true");

    const custom = screen.getByLabelText("Custom colour");
    fireEvent.change(custom, { target: { value: "#123456" } });
    expect(sent).toEqual(["#123456"]);
  });

  it("names a device's own colours by their hue", () => {
    expect(
      ["#ff0000", "#00ff00", "#0000ff", "#f5f5f5"].map(colourName),
    ).toEqual(["red", "green", "blue", "white"]);
  });

  it("draws a white slider's track from warm to cool", () => {
    fakeHost([LAMP]);
    const { container } = render(
      <RangeSlider
        entity={LAMP}
        label="White"
        value={3000}
        min={2700}
        max={6500}
        track={kelvinGradient(2700, 6500)}
        onCommit={() => undefined}
      />,
    );
    const track = container.firstElementChild as HTMLElement;
    const gradient = track.style.getPropertyValue("--slider-track");
    expect(gradient).toMatch(/^linear-gradient\(to right, rgb\(255 167 87\), /);
    expect(gradient).toMatch(/rgb\(255 254 250\)\)$/);
  });
});

describe("many choices", () => {
  it("are chips that wrap, never a select", () => {
    fakeHost([LAMP]);
    const effects = ["none", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const sent: string[] = [];
    render(
      <Choices
        label="Effect"
        choices={effects.map((id) => ({ id, label: id.toUpperCase() }))}
        selected="none"
        onSelect={(effect) => sent.push(effect)}
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Effect" });
    expect(group.className).toContain("flex-wrap");
    expect(screen.getAllByRole("radio")).toHaveLength(effects.length);
    fireEvent.click(screen.getByRole("radio", { name: "C" }));
    expect(sent).toEqual(["c"]);
  });

  it("show a choice that cannot be picked, disabled", () => {
    fakeHost([LAMP]);
    render(
      <Choices
        label="Through"
        choices={[
          { id: "every", label: "Every router" },
          { id: "hall", label: "Hall plug (away)", disabled: true },
        ]}
        selected="every"
        onSelect={() => undefined}
      />,
    );
    expect(
      screen.getByRole<HTMLButtonElement>("radio", { name: "Hall plug (away)" })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("radio", { name: "Every router" })
        .disabled,
    ).toBe(false);
  });
});
