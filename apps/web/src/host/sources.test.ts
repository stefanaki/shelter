import { expect, test, vi } from "vitest";
import { setLocalUis } from "./loader";
import { loadSourceUis } from "./sources";

vi.mock("./loader", () => ({ setLocalUis: vi.fn() }));

test("the dev server registers each plugin's UI from its sources", () => {
  loadSourceUis();

  const [local] = vi.mocked(setLocalUis).mock.calls[0]!;
  expect(Object.keys(local)).toEqual(
    expect.arrayContaining(["automation", "spotify", "tapo", "webcam"]),
  );
});
