import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { ConstNode, FormSpec, JsonValue } from "../wire.gen";
import { fakeHost } from "../testing";
import corpus from "./corpus.gen.json";
import {
  draw,
  input,
  map,
  menu,
  number,
  object,
  sent,
  shippedForms,
  slot,
  spec,
  text,
  tuple,
  union,
} from "./fixtures";
import { SchemaForm } from "./index";
import { locate } from "./issues";

// Maps, tuples and unions: what they hold so far, the locs they give and take, and the corpus
// drawn with no JSON field.

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

type Entry = { form: FormSpec; values: Record<string, JsonValue>[] };
const unions = corpus.cases.Unions as Entry;
const collections = corpus.cases.Collections as Entry;

const pick = (group: string, name: string) =>
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", {
      name,
    }),
  );
const typeIn = (group: string, label: string, value: string) =>
  fireEvent.change(
    within(screen.getByRole("group", { name: group })).getByLabelText(label),
    { target: { value } },
  );
const constant = (value: string): ConstNode => ({
  kind: "const",
  value,
  label: null,
  help: null,
  nullable: false,
});
/** Draws `form` with a suggest that records each loc and draft it is asked with. */
function asking(
  form: FormSpec,
  stored: Record<string, JsonValue>,
): unknown[][] {
  const asked: unknown[][] = [];
  render(
    <SchemaForm
      form={form}
      stored={stored}
      suggest={(path, draft) => {
        asked.push([path, draft]);
        return Promise.resolve([]);
      }}
      onSubmit={() => undefined}
    />,
  );
  return asked;
}

describe("SchemaForm compound fields so far", () => {
  it("edits as JSON the rows, items and variant fields that check out", () => {
    draw(
      spec([slot("m", map(number())), slot("pair", tuple([number(), text()]))]),
      { m: { a: 1, b: 2 }, pair: [1, "a"] },
    );
    fireEvent.change(screen.getAllByLabelText("Value")[1]!, {
      target: { value: "x" },
    });
    typeIn("pair", "Item 1", "x");
    menu("m", "Edit as JSON");
    expect(JSON.parse(input("m").value)).toEqual({ a: 1 });
    menu("pair", "Edit as JSON");
    expect(JSON.parse(input("pair").value)).toEqual([null, "a"]);
  });

  it("keeps a variant's tag in what it holds so far", () => {
    draw(unions.form, unions.values[0]);
    typeIn("Link", "Port", "");
    menu("Link", "Edit as JSON");
    expect(JSON.parse(input("Link").value)).toEqual({ kind: "cable" });
  });

  it("names a stale key inside a map's value", () => {
    draw(spec([slot("m", map(object([slot("a", text())])))]), {
      m: { k: { a: "1", z: 2 } },
    });
    expect(screen.getByRole("note").textContent).toBe("Removed on save: m.k.z");
  });
});

describe("SchemaForm compound suggestions", () => {
  const suggested = text({ suggest: "hosts" });

  it("asks with a map row's key, not its place", () => {
    const asked = asking(spec([slot("m", map(suggested))]), {
      m: { lab: "a", home: "b" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Suggestions" })[1]!);
    expect(asked[0]![0]).toEqual(["m", "home"]);
  });

  it("asks from a union drawn as one input, through its text member", () => {
    const asked = asking(
      spec([
        slot(
          "host",
          union([
            ["Text", suggested],
            ["Number", number()],
          ]),
        ),
      ]),
      { host: "lab" },
    );
    fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
    expect(asked[0]).toEqual([["host"], { host: "lab" }]);
  });

  it("asks from a tuple's item with its index", () => {
    const asked = asking(spec([slot("pair", tuple([suggested, number()]))]), {
      pair: ["a", 1],
    });
    fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
    expect(asked[0]![0]).toEqual(["pair", 0]);
  });

  it("asks from a variant without its place, with the variant's tag in the draft", () => {
    const a = object([
      slot("kind", constant("a"), { default: "a" }),
      slot("host", suggested, { default: "" }),
    ]);
    const b = object([slot("kind", constant("b")), slot("port", number())]);
    const asked = asking(
      spec([
        slot(
          "link",
          union(
            [
              ["A", a, "a"],
              ["B", b, "b"],
            ],
            { tag: "kind" },
          ),
        ),
      ]),
      { link: { kind: "b", port: 1 } },
    );
    pick("link", "A");
    fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
    expect(asked[0]).toEqual([["link", "host"], { link: { kind: "a" } }]);
  });
});

describe("locate through maps, tuples and unions", () => {
  it("skips a tagged union's tag, drops a plain member's name, and indexes a tuple", () => {
    expect(
      locate(unions.form, ["link", "radio", "ssid"]).map((p) => p.path),
    ).toEqual([
      "$link",
      "$link.draft.variants.1",
      "$link.draft.variants.1.draft.$ssid",
    ]);
    expect(locate(unions.form, ["port", "int"])).toEqual([
      { path: "$port", rest: [] },
    ]);
    expect(locate(unions.form, ["place", "Street", "city"])).toEqual([
      { path: "$place", rest: ["Street", "city"] },
    ]);
    expect(locate(collections.form, ["origin", 1]).at(-1)?.path).toBe(
      "$origin.draft.1",
    );
  });

  it("turns a map's key into its row", () => {
    const rowOf = (path: string, key: string) =>
      path === "$limits" && key === "memory" ? 1 : null;
    expect(
      locate(collections.form, ["limits", "memory"], rowOf).map((p) => p.path),
    ).toEqual(["$limits", "$limits.draft.1", "$limits.draft.1.draft.$value"]);
    expect(locate(collections.form, ["limits", "gone"], rowOf)).toEqual([
      { path: "$limits", rest: ["gone"] },
    ]);
  });
});

describe("SchemaForm corpus fields", () => {
  const entries = [
    ...Object.entries(shippedForms as Record<string, Entry>),
    ...Object.entries(corpus.cases as Record<string, Entry>),
  ].filter(([name]) => name !== "Odd");

  it.each(entries)(
    "shows %s's values on every screen with no JSON field",
    (_name, { form, values }) => {
      for (const value of values) {
        const { unmount } = draw(form, value);
        const visit = (depth: number) => {
          expect(screen.queryByRole("button", { name: "Format" })).toBeNull();
          if (!depth) return;
          const opens = () => [
            ...document.querySelectorAll<HTMLElement>(
              "form ul > li > div > button",
            ),
          ];
          for (let i = 0; i < opens().length; i++) {
            fireEvent.click(opens()[i]!);
            visit(depth - 1);
            fireEvent.click(screen.getByRole("button", { name: "Back" }));
          }
        };
        visit(3);
        unmount();
      }
    },
  );
});
