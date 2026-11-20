import { expect, test } from "vitest";
import { translate, wmoKey } from "./i18n";

test("unknown weather codes fall back", () => {
  expect(wmoKey(61)).toBe("wmo.61");
  expect(wmoKey(1234)).toBe("wmo.3");
  expect(translate("el")(wmoKey(0))).toBeTruthy();
});
