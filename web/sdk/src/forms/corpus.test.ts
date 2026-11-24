import { expect, test } from "vitest";
import corpus from "./corpus.gen.json";
import unported from "./unported-plugins.json";

test("a plugin's form is in the generated corpus or in v2's unported forms, not both", () => {
  const generated = Object.keys(corpus.plugins);
  expect(Object.keys(unported.plugins).filter((id) => generated.includes(id))).toEqual([]);
});
