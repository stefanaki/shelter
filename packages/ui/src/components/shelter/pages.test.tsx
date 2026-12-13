import { fireEvent, render, screen } from "@testing-library/react";
import { PlugsIcon } from "@phosphor-icons/react";
import { describe, expect, it, vi } from "vitest";
import { Table, TableHeader, TableRow } from "../ui/table";
import { DataHead } from "./DataTable";
import { Markdown } from "./Markdown";
import { Page } from "./Page";
import { fakeHost } from "../../testing";
import { ErrorState } from "./states";
import { Stat } from "./values";

describe("Page", () => {
  it.each([
    ["prose", "max-w-2xl"],
    ["content", "max-w-7xl"],
    ["full", "max-w-none"],
  ] as const)("keeps a %s page to %s", (width, cap) => {
    const { container } = render(<Page width={width}>body</Page>);
    const page = container.firstElementChild as HTMLElement;
    expect(page.dataset.pageWidth).toBe(width);
    const classes = page.className.split(" ");
    expect(classes).toContain(cap);
    // One cap: a page is never two widths.
    expect(classes.filter((c) => c.startsWith("max-w-"))).toEqual([cap]);
  });
});

describe("ErrorState", () => {
  it("asks again on Try again, and offers it only with onRetry", () => {
    fakeHost();
    const onRetry = vi.fn();
    const { rerender } = render(
      <ErrorState message="Jellyfin did not answer" onRetry={onRetry} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();

    rerender(<ErrorState message="Jellyfin did not answer" />);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "Jellyfin did not answer",
    );
  });
});

describe("Stat", () => {
  it("is a tile with its label, its glyph and its value in the value's tone", () => {
    render(
      <Stat
        card
        icon={PlugsIcon}
        label="Unavailable"
        value={2}
        tone="warning"
        aria-label="Unavailable: 2"
      />,
    );
    const tile = screen.getByRole("group", { name: "Unavailable: 2" });
    expect(tile.textContent).toBe("Unavailable2");
    expect(screen.getByText("2").className).toContain("text-warning");
    expect(tile.querySelector("svg")!.getAttribute("class")).toContain(
      "text-warning",
    );
  });

  it("is a toggle when it filters what is below it", () => {
    const onPress = vi.fn();
    const { rerender } = render(
      <Stat card label="Devices" value={5} onPress={onPress} />,
    );
    const tile = screen.getByRole("button", { name: /Devices/ });
    expect(tile.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(tile);
    expect(onPress).toHaveBeenCalledOnce();
    rerender(<Stat card label="Devices" value={5} onPress={onPress} pressed />);
    expect(tile.getAttribute("aria-pressed")).toBe("true");
  });

  it("draws every tile alike, whatever page it is on", () => {
    const { container } = render(
      <>
        <Stat card label="CPU" value="4.8" unit="%" />
        <Stat card label="Devices" value={12} onPress={() => undefined} />
      </>,
    );
    const [plain, pressable] = [
      ...container.querySelectorAll<HTMLElement>("[data-stat]"),
    ];
    const value = (tile: HTMLElement) =>
      tile.querySelector(".tabular-nums")!.className;
    expect(value(plain!)).toBe(value(pressable!));
    expect(value(plain!)).not.toContain("font-mono");
  });
});

describe("DataHead", () => {
  const head = (props: Parameters<typeof DataHead>[0]) =>
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <DataHead {...props} />
          </TableRow>
        </TableHeader>
      </Table>,
    );

  it("heads a column in the one look of every table, in sentence case", () => {
    head({ children: "Last seen", align: "end" });
    const cell = screen.getByRole("columnheader", { name: "Last seen" });
    const classes = cell.className.split(" ");
    expect(classes).toEqual(
      expect.arrayContaining([
        "text-xs",
        "text-muted-foreground",
        "text-right",
      ]),
    );
    expect(classes).not.toContain("uppercase");
  });

  it("sorts by its column when it can, and says how it is sorted", () => {
    const onSort = vi.fn();
    head({ children: "Name", sort: "descending", onSort });
    const cell = screen.getByRole("columnheader");
    expect(cell.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(onSort).toHaveBeenCalledOnce();
  });
});

describe("Markdown", () => {
  it("heads an answer's table as every table, aligned as written", () => {
    render(
      <Markdown
        source={[
          "| Day | Rain | Max |",
          "|---|:-:|--:|",
          "| Mon | 20% | 18° |",
        ].join("\n")}
      />,
    );
    const heads = screen.getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual(["Day", "Rain", "Max"]);
    for (const head of heads)
      expect(head.className.split(" ")).toEqual(
        expect.arrayContaining(["text-xs", "text-muted-foreground"]),
      );
    expect(heads[1]!.className).toContain("text-center");
    expect(heads[2]!.className).toContain("text-right");
    expect(screen.getByRole("cell", { name: "18°" }).className).toContain(
      "text-right",
    );
  });
});
