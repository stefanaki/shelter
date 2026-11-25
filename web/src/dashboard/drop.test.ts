import { describe, expect, it } from "vitest";
import { cellAt, DROP_ID, withDrop } from "./drop";

// 12 columns of 70px with 16px gaps: a column step of 86px, a row step of 96px.
const GRID = {
  left: 100,
  top: 50,
  width: 12 * 70 + 11 * 16,
  cols: 12,
  rowHeight: 80,
  margin: 16,
};

describe("cellAt", () => {
  it("centres the card on the pointer", () => {
    // A 2×2 card is 156px wide; centred on x = 100 + 3·86 + 78 it starts in column 3.
    expect(cellAt(GRID, 100 + 3 * 86 + 78, 50 + 96 + 88, 2, 2)).toEqual({
      x: 3,
      y: 1,
    });
  });

  it("keeps the card inside the columns and below the top", () => {
    expect(cellAt(GRID, 0, 0, 4, 2)).toEqual({ x: 0, y: 0 });
    expect(cellAt(GRID, 5000, 50, 4, 2)).toEqual({ x: 8, y: 0 });
  });
});

describe("withDrop", () => {
  it("pushes the cards in the way down and keeps the rest", () => {
    const layout = [
      { i: "a", x: 0, y: 0, w: 4, h: 2 },
      { i: "b", x: 4, y: 0, w: 4, h: 2 },
    ];
    const next = withDrop(layout, 0, 0, 4, 2, 12);
    expect(next.find((l) => l.i === DROP_ID)).toMatchObject({
      x: 0,
      y: 0,
      w: 4,
      h: 2,
    });
    expect(next.find((l) => l.i === "a")).toMatchObject({ x: 0, y: 2 });
    expect(next.find((l) => l.i === "b")).toMatchObject({ x: 4, y: 0 });
  });

  it("moves the card up to the first free row", () => {
    const next = withDrop([{ i: "a", x: 0, y: 0, w: 4, h: 2 }], 6, 9, 2, 2, 12);
    expect(next.find((l) => l.i === DROP_ID)).toMatchObject({ x: 6, y: 0 });
  });

  it("does not change the layout it is given", () => {
    const layout = [{ i: "a", x: 0, y: 0, w: 4, h: 2 }];
    withDrop(layout, 0, 0, 4, 2, 12);
    expect(layout).toEqual([{ i: "a", x: 0, y: 0, w: 4, h: 2 }]);
  });
});
