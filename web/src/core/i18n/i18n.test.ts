import { expect, test } from "vitest";
import { CATALOGS, translator } from ".";
import { en } from "./en";

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every language has every message, with the same placeholders", () => {
  for (const [locale, catalog] of Object.entries(CATALOGS)) {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(catalog[key], `${locale}: ${key}`).toBeTruthy();
      expect(vars(catalog[key]), `${locale}: ${key}`).toEqual(vars(en[key]));
    }
  }
});

test("placeholders are filled", () => {
  expect(translator("en")("pair.error", { message: "timeout" })).toBe("Can't reach the hub: timeout");
});
