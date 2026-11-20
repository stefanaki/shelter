import { expect, test } from "vitest";
import { keyBytes } from "./push";

test("the hub's base64url key becomes the 65 bytes of a P-256 point", () => {
  // RFC 8291's example application server key.
  const key = keyBytes("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  expect(key.length).toBe(65);
  expect(key[0]).toBe(4);
  expect(Array.from(key.slice(1, 4))).toEqual([0xfe, 0x33, 0xf4]);
});
