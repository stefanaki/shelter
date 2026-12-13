import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { SunIcon } from "@phosphor-icons/react";
import { describe, expect, it, vi } from "vitest";
import { entity, fakeHost } from "../../testing";
import { Choices } from "./Choices";
import { ColourSwatches } from "./ColourSwatches";
import { Icon } from "./Icon";
import { Grid, Inline, Stack, Text } from "./layout";
import { RangeBars } from "./RangeBars";
import { RangeSlider } from "./RangeSlider";
import { Stat } from "./values";

describe("Icon", () => {
  it("is hidden from screen readers unless it has a label", () => {
    const { container } = render(<Icon icon={SunIcon} />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    render(<Icon icon={SunIcon} label="Clear" />);
    expect(screen.getByRole("img", { name: "Clear" })).toBeTruthy();
  });

  it("takes a status tone", () => {
    render(<Icon icon={SunIcon} tone="destructive" label="Critical" />);
    expect(
      screen.getByRole("img", { name: "Critical" }).getAttribute("class"),
    ).toContain("text-destructive");
  });
});

describe("Grid", () => {
  it("keeps to its narrow columns below md", () => {
    const { container } = render(
      <Grid columns={5} narrow={2}>
        <span />
      </Grid>,
    );
    expect((container.firstChild as HTMLElement).className.split(" ")).toEqual(
      expect.arrayContaining(["grid-cols-2", "md:grid-cols-5"]),
    );
  });
});

describe("className on the layout", () => {
  it("merges a plugin's classes last, so they win over the component's own", () => {
    const { container } = render(
      <>
        <Stack gap={2} className="gap-4 py-1" />
        <Inline align="center" className="items-start" />
        <Grid columns={2} className="grid-cols-3" />
        <Text role="muted" className="line-clamp-2 text-xs" />
      </>,
    );
    const [stack, inline, grid, text] = [...container.children].map((e) =>
      e.className.split(" "),
    );
    expect(stack).toEqual(expect.arrayContaining(["gap-4", "py-1"]));
    expect(stack).not.toContain("gap-2");
    expect(inline).toContain("items-start");
    expect(inline).not.toContain("items-center");
    expect(grid).toContain("grid-cols-3");
    expect(grid).not.toContain("grid-cols-2");
    expect(text).toEqual(
      expect.arrayContaining([
        "text-muted-foreground",
        "line-clamp-2",
        "text-xs",
      ]),
    );
    expect(text).not.toContain("text-sm");
  });
});

describe("Stat", () => {
  it("leaves out its label on a card, whose frame names it", () => {
    const { container } = render(<Stat value="4.8" unit="%" />);
    expect(container.textContent).toBe("4.8%");
    expect(container.firstElementChild!.children).toHaveLength(1); // the value row only
  });
});

describe("Choices", () => {
  const choices = [
    { id: "wired", label: "Cable" },
    { id: "bluetooth", label: "Bluetooth" },
  ];

  it("edges the chosen one in the foreground, not in a fill alone", () => {
    fakeHost();
    render(
      <Choices
        label="Link"
        choices={choices}
        selected="wired"
        onSelect={() => {}}
      />,
    );
    const [cable, bluetooth] = screen.getAllByRole("radio");
    expect(cable!.dataset.state).toBe("on");
    expect(cable!.className).toContain("data-[state=on]:border-foreground");
    expect(bluetooth!.dataset.state).toBe("off");
  });

  it("marks the selected choice and reports every press, the selected one's too", () => {
    const onSelect = vi.fn();
    render(
      <Choices
        label="Connection"
        choices={choices}
        selected="wired"
        onSelect={onSelect}
      />,
    );
    expect(screen.getByRole("radiogroup", { name: "Connection" })).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "Cable" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Bluetooth" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cable" }));
    expect(onSelect.mock.calls).toEqual([["bluetooth"], ["wired"]]);
    // Controlled: the selection follows the caller, not the press.
    expect(
      screen.getByRole("radio", { name: "Cable" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("with `multiple`, marks each selected choice, read out by its name", () => {
    const onSelect = vi.fn();
    const days = [
      { id: "sat", label: "Sat", name: "Saturday" },
      { id: "sun", label: "Sun", name: "Sunday" },
    ];
    render(
      <Choices
        label="Days"
        choices={days}
        multiple
        selected={["sun"]}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByRole("group", { name: "Days" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Sunday" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Saturday" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Sunday" }));
    expect(onSelect.mock.calls).toEqual([["sun"]]);
  });

  it("disables every choice", () => {
    render(
      <Choices
        label="Connection"
        choices={choices}
        selected={null}
        onSelect={() => undefined}
        disabled
      />,
    );
    for (const radio of screen.getAllByRole("radio"))
      expect((radio as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("RangeBars", () => {
  it("draws each row's low and high, and places its bar on the shared scale", () => {
    const { container } = render(
      <RangeBars
        format={(n) => `${n}°`}
        rows={[
          { key: "a", label: "Today", low: 10, high: 20 },
          { key: "b", label: "Sat", low: 15, high: 30 },
        ]}
      />,
    );
    const rows = screen.getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Today10°20°",
      "Sat15°30°",
    ]);
    const bars = [...container.querySelectorAll<HTMLElement>("[style]")];
    expect(bars.map((b) => [b.style.left, b.style.width])).toEqual([
      ["0%", "50%"],
      ["25%", "75%"],
    ]);
  });

  it("names a row's glyph when it has words for it", () => {
    render(
      <RangeBars
        format={String}
        rows={[
          {
            key: "a",
            label: "Mon",
            icon: SunIcon,
            iconLabel: "Clear",
            low: 1,
            high: 2,
          },
          { key: "b", label: "Tue", icon: SunIcon, low: 1, high: 2 },
        ]}
      />,
    );
    const [named, bare] = screen.getAllByRole("row");
    expect(named!.querySelector("svg")!.getAttribute("aria-label")).toBe(
      "Clear",
    );
    expect(screen.getByRole("img", { name: "Clear" })).toBeTruthy();
    expect(bare!.querySelector("svg")!.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("draws nothing without rows", () => {
    const { container } = render(<RangeBars rows={[]} format={String} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("RangeSlider", () => {
  const slider = (
    state: Record<string, unknown>,
    narrow: { min?: number; max?: number } = {},
  ) => {
    const e = entity("tapo.lamp", "tapo.light", state);
    render(
      <RangeSlider
        entity={e}
        range="color_temp_range"
        label="White"
        value={null}
        onCommit={() => undefined}
        {...narrow}
      />,
    );
    const thumb = screen.getByRole("slider", { name: "White" });
    return [
      thumb.getAttribute("aria-valuemin"),
      thumb.getAttribute("aria-valuemax"),
    ];
  };

  it("takes its bounds from the Range in the entity's state", () => {
    expect(slider({ color_temp_range: { min: 2500, max: 6500 } })).toEqual([
      "2500",
      "6500",
    ]);
  });

  it.each([{}, { color_temp_range: null }])(
    "is a percent for an entity without the range: %j",
    (state) => {
      expect(slider(state)).toEqual(["0", "100"]);
    },
  );

  it("is a percent when it names no range field", () => {
    const e = entity("zigbee.blind", "zigbee.cover", { position: 40 });
    render(
      <RangeSlider
        entity={e}
        label="Position"
        value={40}
        onCommit={() => undefined}
      />,
    );
    const thumb = screen.getByRole("slider", { name: "Position" });
    expect([
      thumb.getAttribute("aria-valuemin"),
      thumb.getAttribute("aria-valuemax"),
      thumb.getAttribute("aria-valuenow"),
    ]).toEqual(["0", "100", "40"]);
  });

  it("narrows the range, never widens it", () => {
    expect(
      slider({ color_temp_range: { min: 0, max: 100 } }, { min: 1, max: 200 }),
    ).toEqual(["1", "100"]);
  });

  it("shows a dash without a value", () => {
    slider({});
    expect(screen.getByText("—")).toBeTruthy();
  });

  it.each([
    ["on", ""],
    ["heat", "var(--heat)"],
    ["cool", "var(--cool)"],
  ] as const)("fills in the %s colour", (fill, colour) => {
    const e = entity("zigbee.hall", "zigbee.climate", {});
    render(
      <RangeSlider
        entity={e}
        label="Heat to"
        value={21}
        fill={fill}
        onCommit={() => undefined}
      />,
    );
    const wrapper = screen.getByText("Heat to").parentElement?.parentElement;
    const set = wrapper?.className.match(/\[--on:(.+?)\]/)?.[1] ?? "";
    expect(set).toBe(colour);
  });
});

describe("ColourSwatches", () => {
  it("offers the colours listed in the entity's state, the selected one checked", () => {
    const onSelect = vi.fn();
    const e = entity("tapo.strip", "tapo.light", {
      colors: ["#FF0000", "#00ff00"],
    });
    fakeHost([e]);
    render(
      <ColourSwatches
        entity={e}
        list="colors"
        label="Colour"
        selected="#ff0000"
        onSelect={onSelect}
      />,
    );
    const swatches = screen.getAllByRole("radio");
    expect(
      swatches.map((s) => [
        s.getAttribute("aria-label"),
        s.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      // Named by their hue, not read out as hex (D5).
      ["Red", "true"],
      ["Green", "false"],
    ]);
    fireEvent.click(screen.getByRole("radio", { name: "Green" }));
    expect(onSelect).toHaveBeenCalledWith("#00ff00");
  });

  it("is one Tab stop, and the arrow keys move the choice", async () => {
    const onSelect = vi.fn();
    fakeHost();
    render(
      <>
        <button>Before</button>
        <ColourSwatches label="Colour" selected="#ffc95a" onSelect={onSelect} />
        <button>After</button>
      </>,
    );
    // One Tab stop: the group, which hands the focus to the chosen swatch.
    const group = screen.getByRole("radiogroup", { name: "Colour" });
    const stops = [...document.querySelectorAll("[tabindex]")].filter(
      (e) => e.getAttribute("tabindex") === "0",
    );
    expect(stops).toEqual([group]);
    const gold = screen.getByRole("radio", { name: "Gold" });
    act(() => group.focus());
    expect(document.activeElement).toBe(gold);
    fireEvent.keyDown(gold, { key: "ArrowRight" });
    const green = screen.getByRole("radio", { name: "Green" });
    await waitFor(() => expect(document.activeElement).toBe(green));
    expect(onSelect).toHaveBeenCalledWith("#6fdc8c");
  });

  it("tells apart two colours of one name by their place", () => {
    const e = entity("tapo.strip", "tapo.light", {
      colors: ["#ff0000", "#00ff00", "#e01010"],
    });
    fakeHost([e]);
    render(
      <ColourSwatches
        entity={e}
        list="colors"
        label="Colour"
        selected={null}
        onSelect={() => undefined}
      />,
    );
    expect(
      screen.getAllByRole("radio").map((s) => s.getAttribute("aria-label")),
    ).toEqual(["Red 1", "Green", "Red 2"]);
  });

  it("offers none for an entity without the list", () => {
    fakeHost([]);
    render(
      <ColourSwatches
        entity={entity("tapo.bulb", "tapo.light", {})}
        list="colors"
        label="Colour"
        selected={null}
        onSelect={() => undefined}
      />,
    );
    expect(
      screen.getByRole("radiogroup", { name: "Colour" }).children,
    ).toHaveLength(0);
  });
});
