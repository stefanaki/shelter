import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SunIcon } from "@phosphor-icons/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entity, fakeHost, recordingHost } from "../../testing";
import { Choices } from "./Choices";
import { ColourInput } from "./ColourInput";
import { Icon } from "./Icon";
import { Grid, Inline, Stack, Text } from "./layout";
import { PlayerCard } from "./PlayerCard";
import { RangeBars } from "./RangeBars";
import { RangeSlider } from "./RangeSlider";
import { Stat } from "./values";

describe("Icon", () => {
  it("is hidden from screen readers unless it has a label", () => {
    const { container } = render(<Icon icon={SunIcon} />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    render(<Icon icon={SunIcon} label="Clear" />);
    expect(screen.getByRole("img", { name: "Clear" })).toBeTruthy();
  });

  it("takes a status tone", () => {
    render(<Icon icon={SunIcon} tone="destructive" label="Critical" />);
    expect(screen.getByRole("img", { name: "Critical" }).getAttribute("class")).toContain("text-destructive");
  });
});

describe("Grid", () => {
  it("keeps to its narrow columns below md", () => {
    const { container } = render(
      <Grid columns={5} narrow={2}>
        <span />
      </Grid>,
    );
    expect((container.firstChild as HTMLElement).className.split(" ")).toEqual(expect.arrayContaining(["grid-cols-2", "md:grid-cols-5"]));
  });
});

describe("Stack", () => {
  it("keeps a form to a readable width, and takes the full width otherwise", () => {
    const { container } = render(
      <>
        <Stack width="form" />
        <Stack />
      </>,
    );
    const [form, full] = [...container.children] as HTMLElement[];
    expect(form!.className.split(" ")).toContain("max-w-3xl");
    expect(full!.className).not.toContain("max-w");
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
    const [stack, inline, grid, text] = [...container.children].map((e) => e.className.split(" "));
    expect(stack).toEqual(expect.arrayContaining(["gap-4", "py-1"]));
    expect(stack).not.toContain("gap-2");
    expect(inline).toContain("items-start");
    expect(inline).not.toContain("items-center");
    expect(grid).toContain("grid-cols-3");
    expect(grid).not.toContain("grid-cols-2");
    expect(text).toEqual(expect.arrayContaining(["text-muted-foreground", "line-clamp-2", "text-xs"]));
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

  it("marks the selected choice and reports every press, the selected one's too", () => {
    const onSelect = vi.fn();
    render(<Choices label="Connection" choices={choices} selected="wired" onSelect={onSelect} />);
    expect(screen.getByRole("radiogroup", { name: "Connection" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Cable" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Bluetooth" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cable" }));
    expect(onSelect.mock.calls).toEqual([["bluetooth"], ["wired"]]);
    // Controlled: the selection follows the caller, not the press.
    expect(screen.getByRole("radio", { name: "Cable" }).getAttribute("aria-checked")).toBe("true");
  });

  it("with `multiple`, marks each selected choice, read out by its name", () => {
    const onSelect = vi.fn();
    const days = [
      { id: "sat", label: "Sat", name: "Saturday" },
      { id: "sun", label: "Sun", name: "Sunday" },
    ];
    render(<Choices label="Days" choices={days} multiple selected={["sun"]} onSelect={onSelect} />);
    expect(screen.getByRole("group", { name: "Days" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sunday" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Saturday" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Sunday" }));
    expect(onSelect.mock.calls).toEqual([["sun"]]);
  });

  it("disables every choice", () => {
    render(<Choices label="Connection" choices={choices} selected={null} onSelect={() => undefined} disabled />);
    for (const radio of screen.getAllByRole("radio")) expect((radio as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ColourInput", () => {
  it("reports the colour once picked, and follows a new value", () => {
    const onPick = vi.fn();
    const view = render(<ColourInput label="Color" value="#ffffff" onPick={onPick} />);
    const input = screen.getByLabelText("Color") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "#00ff00" } });
    expect(onPick).toHaveBeenCalledWith("#00ff00");
    view.rerender(<ColourInput label="Color" value="#ff0000" onPick={onPick} />);
    expect(input.value).toBe("#ff0000");
    fireEvent.change(input, { target: { value: "#0000ff" } });
    expect(onPick.mock.calls).toEqual([["#00ff00"], ["#0000ff"]]);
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
    expect(rows.map((r) => r.textContent)).toEqual(["Today10°20°", "Sat15°30°"]);
    const bars = [...container.querySelectorAll<HTMLElement>("[style]")];
    expect(bars.map((b) => [b.style.left, b.style.width])).toEqual([
      ["0%", "50%"],
      ["25%", "75%"],
    ]);
  });

  it("draws nothing without rows", () => {
    const { container } = render(<RangeBars rows={[]} format={String} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("PlayerCard", () => {
  afterEach(() => vi.restoreAllMocks());
  const ID = "screen.tv";
  const playing = (state = "playing") => ({
    state,
    position: 60,
    position_at: 0,
    duration: 600,
    item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
  });
  const show = (size: { w: number; h: number }, value: Record<string, unknown> = playing(), capabilities = ["seek", "next_previous"]) => {
    const host = recordingHost([entity(ID, "media_player", value, { name: "Living room TV", capabilities })]);
    render(<PlayerCard entity={host.entity(ID)} size={size} />);
    return host;
  };

  it("at its least size shows the title and pauses", () => {
    const host = show({ w: 3, h: 2 });
    expect(screen.getByText("The 400 Blows")).toBeTruthy();
    expect(screen.getByText("1959 · Playing")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(host.sent).toEqual([{ action: "media.control", args: { player: ID, command: "toggle" } }]);
  });

  it("wider, shows the position; taller, skips and seeks", () => {
    const host = show({ w: 6, h: 3 });
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(screen.getByText("10:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(host.sent).toEqual([
      { action: "media.control", args: { player: ID, command: "next" } },
      { action: "media.control", args: { player: ID, command: "previous" } },
    ]);
  });

  it("offers no skip a player cannot do", () => {
    show({ w: 6, h: 3 }, playing(), []);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back 10 seconds" })).toBeNull();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("a paused player resumes, optimistically", () => {
    const host = fakeHost([entity(ID, "media_player", playing("paused"), { name: "Living room TV" })]);
    const view = render(<PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    view.rerender(<PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("shows the sound of a player that can while it plays, in place of a short card's position", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const host = show({ w: 4, h: 2 }, playing(), ["seek", "spectrum"]);
    expect(screen.getByRole("img", { name: "Sound levels" })).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(host.watched()).toEqual(["screen.spectrum screen.tv"]);
    cleanup();

    show({ w: 4, h: 3 }, playing(), ["seek", "spectrum"]);
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sound levels" })).toBeTruthy();
  });

  it("keeps the sound's place while paused, listening to nothing, so the card keeps its layout", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    for (const h of [2, 3]) {
      const playingHost = show({ w: 4, h }, playing(), ["seek", "spectrum"]);
      const shown = [...document.body.querySelectorAll("[role=img], [role=slider], button")].map((e) => e.getAttribute("aria-label"));
      expect(playingHost.watched()).toEqual(["screen.spectrum screen.tv"]);
      cleanup();

      const pausedHost = show({ w: 4, h }, playing("paused"), ["seek", "spectrum"]);
      const paused = [...document.body.querySelectorAll("[role=img], [role=slider], button")].map((e) => e.getAttribute("aria-label"));
      expect(paused).toEqual(shown.map((l) => (l === "Pause" ? "Play" : l)));
      expect(pausedHost.watched()).toEqual([]);
      cleanup();
    }
  });

  it("shows no sound for a player that cannot", () => {

    const plain = show({ w: 4, h: 2 });
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(plain.watched()).toEqual([]);
  });

  it("says where the player's sound goes", () => {
    const speakers = entity("pipewire.speakers", "audio_output", { active: true, connected: true }, { name: "Speakers", options: { players: [ID] } });
    const host = recordingHost([entity(ID, "media_player", playing(), { name: "PC" }), speakers]);
    render(<PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />);
    expect(screen.getByText("1959 · Playing · on Speakers")).toBeTruthy();
  });

  it("a camera shown live is named, can pause and stop, and has no position", () => {
    const host = show({ w: 6, h: 3 }, { state: "playing", video: "webcam.desk", title: "Desk" }, ["seek", "stop"]);
    expect(screen.getByText("Desk")).toBeTruthy();
    expect(screen.getByText("Playing")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back 10 seconds" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(host.sent).toEqual([{ action: "media.control", args: { player: ID, command: "toggle" } }]);
  });

  it("an idle player says so and offers nothing", () => {
    show({ w: 6, h: 3 }, { state: "idle" });
    expect(screen.getByText("Nothing playing")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("RangeSlider", () => {
  const slider = (ranges: Record<string, { min: number; max: number }>, narrow: { min?: number; max?: number } = {}) => {
    const e = entity("tapo.lamp", "tapo.light", {}, { ranges });
    render(<RangeSlider entity={e} range="brightness" label="Brightness" value={null} onCommit={() => undefined} {...narrow} />);
    const thumb = screen.getByRole("slider", { name: "Brightness" });
    return [thumb.getAttribute("aria-valuemin"), thumb.getAttribute("aria-valuemax")];
  };

  it("takes its bounds from the entity's range", () => {
    expect(slider({ brightness: { min: 10, max: 80 } })).toEqual(["10", "80"]);
  });

  it("is a percent for an entity without the range", () => {
    expect(slider({})).toEqual(["0", "100"]);
  });

  it("narrows the range, never widens it", () => {
    expect(slider({ brightness: { min: 0, max: 100 } }, { min: 1, max: 200 })).toEqual(["1", "100"]);
  });

  it("shows a dash without a value", () => {
    slider({});
    expect(screen.getByText("—")).toBeTruthy();
  });
});
