// @vitest-environment node
import { describe, expect, it } from "vitest";
import { render, stalePaths } from "./typegen.mjs";

const CORPUS = "web/sdk/src/forms/corpus.gen.json";
const corpus = { plugins: {}, cases: { Folder: { form: { root: { kind: "object", fields: [] }, defs: {} }, values: [{}] } } };

describe("typegen", () => {
  it("writes a .json path's value as JSON", async () => {
    expect(await render(CORPUS, corpus)).toBe(`${JSON.stringify(corpus, null, 2)}\n`);
  });

  it("passes a corpus that is up to date", async () => {
    const written = await render(CORPUS, corpus);
    expect(await stalePaths({ [CORPUS]: corpus }, () => written)).toEqual([]);
  });

  it("fails a stale corpus, or a missing one", async () => {
    const old = await render(CORPUS, { ...corpus, cases: {} });
    expect(await stalePaths({ [CORPUS]: corpus }, () => old)).toEqual([CORPUS]);
    expect(await stalePaths({ [CORPUS]: corpus }, () => null)).toEqual([CORPUS]);
  });
});
