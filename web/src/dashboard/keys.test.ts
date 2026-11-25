import { describe, expect, it } from "vitest";
import { arrangeByKey } from "./keys";

const at = (layout: ReturnType<typeof arrangeByKey>, id: string) =>
  layout?.find((l) => l.i === id);

describe("arrangeByKey", () => {
  const layout = [
    { i: "a", x: 0, y: 0, w: 2, h: 2, minW: 1, maxW: 4, minH: 1, maxH: 3 },
    { i: "b", x: 2, y: 0, w: 2, h: 2 },
  ];

  it("moves a card one cell and swaps it with the one in its way", () => {
    expect(
      at(arrangeByKey(layout, "a", "ArrowRight", false, 12), "a"),
    ).toMatchObject({ x: 1, y: 0 });
    const down = arrangeByKey(
      [
        { i: "a", x: 0, y: 0, w: 2, h: 2 },
        { i: "c", x: 0, y: 2, w: 2, h: 2 },
      ],
      "a",
      "ArrowDown",
      false,
      12,
    );
    expect(at(down, "c")).toMatchObject({ y: 0 });
    expect(at(down, "a")).toMatchObject({ y: 2 });
  });

  it("resizes within the card's bounds and the columns", () => {
    expect(
      at(arrangeByKey(layout, "a", "ArrowRight", true, 12), "a"),
    ).toMatchObject({ w: 3 });
    expect(
      at(arrangeByKey(layout, "a", "ArrowDown", true, 12), "a"),
    ).toMatchObject({ h: 3 });
    const widest = [{ ...layout[0]!, w: 4 }];
    expect(arrangeByKey(widest, "a", "ArrowRight", true, 12)).toBeNull();
    expect(arrangeByKey(layout, "a", "ArrowRight", true, 2)).toBeNull();
  });

  it("pushes the card a larger one now covers", () => {
    expect(
      at(arrangeByKey(layout, "a", "ArrowRight", true, 12), "b"),
    ).toMatchObject({ y: 2 });
  });

  it("does nothing at an edge or for other keys", () => {
    expect(arrangeByKey(layout, "a", "ArrowLeft", false, 12)).toBeNull();
    expect(arrangeByKey(layout, "a", "ArrowUp", false, 12)).toBeNull();
    expect(arrangeByKey(layout, "a", "Enter", false, 12)).toBeNull();
  });
});
