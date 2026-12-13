import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { ConstNode, FormSpec, IssueOut, JsonValue } from "../wire.gen";
import { CallFailed } from "../errors";
import { fakeHost } from "../testing";
import corpus from "./corpus.gen.json";
import {
  draw,
  fieldOf,
  input,
  list,
  map,
  menu,
  number,
  object,
  refused,
  save,
  sent,
  slot,
  spec,
  text,
  tuple,
  type,
  union,
} from "./fixtures";
import { SchemaForm } from "./index";

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

type Entry = { form: FormSpec; values: Record<string, JsonValue>[] };
const unions = corpus.cases.Unions as Entry;
const collections = corpus.cases.Collections as Entry;

const variant = (group: string, name: string) =>
  within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", {
    name,
  });
const pick = (group: string, name: string) =>
  fireEvent.click(variant(group, name));
const picked = (group: string) =>
  within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", {
    checked: true,
  }).textContent;
/** The input labelled `label` inside the field labelled `group`. */
const inside = (group: string, label: string) =>
  within(screen.getByRole("group", { name: group })).getByLabelText(
    label,
  ) as HTMLInputElement;
const typeIn = (group: string, label: string, value: string) =>
  fireEvent.change(inside(group, label), { target: { value } });
/** The Unions form's own Port, not a variant's in a union's fieldset. */
const port = () =>
  screen
    .getAllByLabelText("Port")
    .find((e) => !e.closest("fieldset")) as HTMLInputElement;
const constant = (value: string): ConstNode => ({
  kind: "const",
  value,
  label: null,
  help: null,
  nullable: false,
});
const title = () =>
  screen.queryByRole("heading", { level: 2 })?.textContent ?? null;
const issue = (
  loc: IssueOut["loc"],
  kind: string,
  ctx: IssueOut["ctx"] = {},
): IssueOut => ({ loc, type: kind, message: kind, ctx });

/** Draws `form`; each save is refused with `issues`. */
function refusing(
  form: FormSpec,
  stored: Record<string, JsonValue>,
  issues: IssueOut[],
) {
  render(
    <SchemaForm
      form={form}
      stored={stored}
      onSubmit={() =>
        Promise.reject(
          new CallFailed({
            code: "invalid_arguments",
            message: "refused",
            issues,
          }),
        )
      }
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

describe("SchemaForm unions", () => {
  it("picks a tagged variant above its fields, and each variant keeps its draft", async () => {
    draw(unions.form, unions.values[0]);
    expect(picked("Link")).toBe("Cable");
    expect(screen.getByText("A wired link.")).toBeTruthy();
    typeIn("Link", "Port", "3");
    pick("Link", "Wireless");
    expect(
      within(screen.getByRole("group", { name: "Link" })).queryByLabelText(
        "Port",
      ),
    ).toBeNull();
    type("Ssid", "home");
    pick("Link", "Cable");
    expect(inside("Link", "Port").value).toBe("3");
    expect(await save()).toMatchObject({ link: { kind: "cable", port: 3 } });
    pick("Link", "Wireless");
    expect(input("Ssid").value).toBe("home");
    expect(await save()).toMatchObject({
      link: { kind: "radio", ssid: "home" },
    });
  });

  it("sends a variant's tag, though its tag has a default", async () => {
    draw(unions.form, unions.values[1]);
    pick("Link", "Cable");
    typeIn("Link", "Port", "4");
    expect(await save()).toMatchObject({ link: { kind: "cable", port: 4 } });
  });

  it("picks the variant whose keys a stored value has, without a tag", async () => {
    draw(unions.form, unions.values[1]);
    expect(picked("Place")).toBe("Point");
    expect(input("Latitude").value).toBe("37.98");
    pick("Place", "Street");
    type("Street", "Odos 2");
    type("City", "Patra");
    expect(await save()).toMatchObject({
      place: { street: "Odos 2", city: "Patra" },
    });
  });

  it("tries a plain value against each member in declared order", async () => {
    draw(unions.form, unions.values[1]);
    expect(port().value).toBe("http");
    fireEvent.change(port(), { target: { value: "8080" } });
    expect(await save()).toMatchObject({ port: 8080 });
    fireEvent.change(port(), { target: { value: "8080a" } });
    expect(await save()).toMatchObject({ port: "8080a" });
  });

  it("says why a plain value fits no member, and opens one that comes back changed as JSON", async () => {
    const level = union([
      ["Number", number({ integer: true })],
      [
        "Auto",
        {
          kind: "const",
          value: "auto",
          label: null,
          help: null,
          nullable: false,
        },
      ],
    ]);
    draw(
      spec([
        slot("level", level),
        slot(
          "name",
          union([
            ["Number", number()],
            ["Text", text()],
          ]),
        ),
      ]),
      { level: "auto", name: "80" },
    );
    expect(input("level").value).toBe("auto");
    expect(
      fieldOf("name").getByText(
        "This JSON does not fit the fields, so it stays JSON.",
      ),
    ).toBeTruthy();
    type("level", "high");
    await refused("Not a number");
  });

  it("draws any number of variants as chips, never a Select", () => {
    const five = union(
      ["a", "b", "c", "d", "e"].map(
        (name): [string, ReturnType<typeof object>] => [
          name.toUpperCase(),
          object([slot(name, text())]),
        ],
      ),
    );
    draw(spec([slot("pick", five)]), { pick: { c: "x" } });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(picked("pick")).toBe("C");
    expect(input("c").value).toBe("x");
  });

  it("sets a nullable union to None and fills it in", async () => {
    draw(unions.form, unions.values[1]);
    expect(picked("Backup")).toBe("Cable");
    menu("Backup", "Set to None");
    expect(screen.queryByRole("radiogroup", { name: "Backup" })).toBeNull();
    expect(await save()).toMatchObject({ backup: null });
    menu("Backup", "Fill in");
    expect(await save()).toMatchObject({ backup: { kind: "cable", port: 1 } });
  });

  it("edits a union as JSON and back", async () => {
    draw(unions.form, unions.values[0]);
    menu("Link", "Edit as JSON");
    expect(JSON.parse(input("Link").value)).toEqual({ kind: "cable", port: 2 });
    type("Link", '{"kind": "radio", "ssid": "lab"}');
    menu("Link", "Edit the fields");
    expect(picked("Link")).toBe("Wireless");
    expect(input("Ssid").value).toBe("lab");
    expect(await save()).toMatchObject({
      link: { kind: "radio", ssid: "lab" },
    });
  });

  it("names a stale key inside a variant", () => {
    draw(unions.form, {
      ...unions.values[0],
      link: { kind: "cable", port: 2, speed: 1 },
    });
    expect(screen.getByRole("note").textContent).toBe(
      "Removed on save: link.speed",
    );
  });

  it("puts an issue inside a variant on its field, past the tag", async () => {
    refusing(unions.form, unions.values[0]!, [
      issue(["link", "cable", "port"], "less_than_equal", { le: 8 }),
    ]);
    await waitFor(() =>
      expect(document.activeElement).toBe(inside("Link", "Port")),
    );
    expect(
      within(screen.getByRole("group", { name: "Link" })).getByText(
        "At most 8",
      ),
    ).toBeTruthy();
  });

  it("opens the variant of an issue that the hub found in another one", async () => {
    render(
      <SchemaForm
        form={unions.form}
        stored={unions.values[0]}
        issues={[issue(["link", "radio", "ssid"], "missing")]}
        onSubmit={() => undefined}
      />,
    );
    await waitFor(() => expect(picked("Link")).toBe("Wireless"));
    expect(document.activeElement).toBe(input("Ssid"));
    expect(fieldOf("Ssid").getByText("Required")).toBeTruthy();
  });

  it("opens the screen of a list item whose variant the browser finds wrong", async () => {
    const item = object([
      slot("name", text()),
      slot(
        "link",
        union([
          ["A", object([slot("a", text())])],
          ["B", object([slot("b", text())])],
        ]),
      ),
      slot("note", text(), { default: "" }),
    ]);
    draw(spec([slot("items", list(item))]), {
      items: [{ name: "one", link: { b: "x" } }],
    });
    fireEvent.click(
      within(screen.getByRole("list", { name: "items" })).getByRole("button", {
        name: /^one/,
      }),
    );
    type("b", "");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(title()).toBe("one"));
    expect(document.activeElement).toBe(input("b"));
  });
});

describe("SchemaForm unions by their keys", () => {
  it("opens an object that no model fits as JSON, and keeps it", async () => {
    const stored = { ...unions.values[0], place: { street: "x", zip: "1" } };
    draw(unions.form, stored);
    expect(screen.queryByRole("radiogroup", { name: "Place" })).toBeNull();
    expect(
      fieldOf("Place").getByText(
        "This JSON does not fit the fields, so it stays JSON.",
      ),
    ).toBeTruthy();
    expect(await save()).toEqual(stored);
  });

  it("rules out a model whose const differs, and takes the first declared on a tie", async () => {
    const a = object([slot("kind", constant("a")), slot("x", text())]);
    const b = object([slot("kind", constant("b")), slot("x", text())]);
    const form = spec([
      slot(
        "ab",
        union([
          ["A", a],
          ["B", b],
        ]),
      ),
      slot(
        "xy",
        union([
          ["X", object([slot("v", text())])],
          ["Y", object([slot("v", text())])],
        ]),
      ),
    ]);
    const stored = { ab: { kind: "b", x: "1" }, xy: { v: "2" } };
    draw(form, stored);
    expect(picked("ab")).toBe("B");
    expect(picked("xy")).toBe("X");
    expect(await save()).toEqual(stored);
  });

  it("draws a model with a union that is not one input on a screen of its own", () => {
    const flag = union([
      [
        "Boolean",
        { kind: "boolean", label: null, help: null, nullable: false },
      ],
      ["Number", number()],
    ]);
    draw(spec([slot("opts", object([slot("flag", flag)]))]), {
      opts: { flag: 1 },
    });
    expect(screen.getByRole("list", { name: "opts" })).toBeTruthy();
  });
});

describe("SchemaForm maps", () => {
  const keys = () =>
    screen.getAllByLabelText("Key").map((e) => (e as HTMLInputElement).value);

  it("draws a map as key and value rows, adds and removes them", async () => {
    draw(collections.form, collections.values[1]);
    const limits = within(screen.getByRole("group", { name: "Limits" }));
    expect(keys()).toEqual(["cpu", "memory"]);
    expect(
      limits
        .getAllByLabelText("Value")
        .map((e) => (e as HTMLInputElement).value),
    ).toEqual(["2", "512"]);
    fireEvent.click(limits.getByRole("button", { name: "Add" }));
    const added = within(screen.getByRole("group", { name: "Item 3" }));
    expect(added.getByLabelText("Key")).toBe(document.activeElement);
    fireEvent.change(added.getByLabelText("Key"), {
      target: { value: "disk" },
    });
    fireEvent.change(added.getByLabelText("Value"), {
      target: { value: "10" },
    });
    fireEvent.click(limits.getByRole("button", { name: "Remove item 1" }));
    expect(await save()).toMatchObject({ limits: { memory: 512, disk: 10 } });
  });

  it("keeps an empty key", async () => {
    draw(spec([slot("m", map(number()))]), { m: { "": 1, b: 2 } });
    expect(await save()).toEqual({ m: { "": 1, b: 2 } });
  });

  it("refuses a key given twice", async () => {
    draw(collections.form, collections.values[1]);
    fireEvent.change(screen.getAllByLabelText("Key")[1]!, {
      target: { value: "cpu" },
    });
    await refused("Each key only once");
  });

  it("opens a row's screen for a larger value, titled by its key", async () => {
    const rule = object([
      slot("limit", number()),
      slot("share", number()),
      slot("note", text()),
    ]);
    draw(spec([slot("rules", map(rule))]), {
      rules: { cpu: { limit: 2, share: 0.5, note: "x" } },
    });
    fireEvent.click(
      within(screen.getByRole("list", { name: "rules" })).getByRole("button", {
        name: /^cpu/,
      }),
    );
    expect(title()).toBe("cpu");
    type("limit", "3");
    expect(await save()).toEqual({
      rules: { cpu: { limit: 3, share: 0.5, note: "x" } },
    });
  });

  it("edits a map as JSON and back", async () => {
    draw(collections.form, collections.values[1]);
    menu("Limits", "Edit as JSON");
    expect(JSON.parse(input("Limits").value)).toEqual({ cpu: 2, memory: 512 });
    type("Limits", '{"gpu": 1}');
    menu("Limits", "Edit the fields");
    expect(keys()).toEqual(["gpu"]);
    expect(await save()).toMatchObject({ limits: { gpu: 1 } });
  });

  it("puts an issue at a key's value on its row, and one at the key on the key", async () => {
    refusing(collections.form, collections.values[1]!, [
      issue(["limits", "memory"], "less_than_equal", { le: 100 }),
      issue(["limits", "cpu", "[key]"], "string_too_long", { max_length: 2 }),
    ]);
    const memory = within(screen.getByRole("group", { name: "Item 2" }));
    expect(await memory.findByText("At most 100")).toBeTruthy();
    expect(
      within(screen.getByRole("group", { name: "Item 1" })).getByText(
        "Characters: at most 2",
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(screen.getByRole("group", { name: "Item 1" })).getByLabelText(
          "Key",
        ),
      ),
    );
  });

  it("puts an issue at a key it has no row for on the map", async () => {
    refusing(collections.form, collections.values[1]!, [
      issue(["limits", "gone"], "int_parsing"),
    ]);
    expect(
      await fieldOf("Limits").findByText("gone: Must be a whole number"),
    ).toBeTruthy();
  });
});

describe("SchemaForm tuples", () => {
  it("opens the screen of a tuple's item that the browser finds wrong", async () => {
    const tagged = object([
      slot("name", text()),
      slot(
        "tags",
        list(object([slot("a", text()), slot("b", text()), slot("c", text())])),
      ),
    ]);
    draw(spec([slot("pair", tuple([tagged, number()]))]), {
      pair: [{ name: "", tags: [] }, 1],
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(title()).toBe("Item 1"));
    await waitFor(() => expect(document.activeElement).toBe(input("name")));
    expect(sent).toEqual([]);
  });

  it("draws a tuple's inputs in one row", async () => {
    draw(collections.form, collections.values[1]);
    const origin = within(screen.getByRole("group", { name: "Origin" }));
    expect((origin.getByLabelText("Item 1") as HTMLInputElement).value).toBe(
      "37.98",
    );
    fireEvent.change(origin.getByLabelText("Item 2"), {
      target: { value: "24" },
    });
    expect(await save()).toMatchObject({ origin: [37.98, 24] });
  });

  it("shows an unset tuple's default and sends nothing until it is edited", async () => {
    draw(collections.form, {});
    expect(fieldOf("Origin").getByText("Default")).toBeTruthy();
    expect(await save()).toEqual({});
  });

  it("edits a tuple as JSON and back, and keeps JSON of another length as JSON", async () => {
    draw(spec([slot("pair", tuple([number(), text()]))]), { pair: [1, "a"] });
    menu("pair", "Edit as JSON");
    type("pair", '[2, "b"]');
    menu("pair", "Edit the fields");
    expect(input("Item 2").value).toBe("b");
    expect(await save()).toEqual({ pair: [2, "b"] });
    menu("pair", "Edit as JSON");
    type("pair", "[2]");
    expect(
      fieldOf("pair").getByText(
        "This JSON does not fit the fields, so it stays JSON.",
      ),
    ).toBeTruthy();
  });

  it("puts an issue at a tuple's item on its input", async () => {
    refusing(collections.form, collections.values[1]!, [
      issue(["origin", 1], "float_parsing"),
    ]);
    expect(
      await within(screen.getByRole("group", { name: "Origin" })).findByText(
        "Not a number",
      ),
    ).toBeTruthy();
  });
});
