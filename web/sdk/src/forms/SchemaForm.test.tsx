import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { BooleanNode, FormNode, FormSpec, JsonValue, NumberNode, ObjectNode, Slot, TextNode } from "../api.gen";
import { fakeHost } from "../testing";
import corpus from "./corpus.gen.json";
import { SchemaForm, type Stored, type Values } from "./index";

const text = (extra: Partial<TextNode> = {}): TextNode => ({
  kind: "text",
  format: "plain",
  label: null,
  help: null,
  nullable: false,
  min_length: null,
  max_length: null,
  pattern: null,
  suggest: null,
  ...extra,
});
const number = (extra: Partial<NumberNode> = {}): NumberNode => ({
  kind: "number",
  integer: false,
  label: null,
  help: null,
  nullable: false,
  minimum: null,
  maximum: null,
  exclusive_minimum: null,
  exclusive_maximum: null,
  multiple_of: null,
  unit: null,
  ...extra,
});
const boolean = (extra: Partial<BooleanNode> = {}): BooleanNode => ({ kind: "boolean", label: null, help: null, nullable: false, ...extra });
const object = (fields: Slot[], extra: Partial<ObjectNode> = {}): ObjectNode => ({ kind: "object", fields, label: null, help: null, nullable: false, ...extra });
/** A slot labelled by its name; `default` is its default value, absent when required. */
const slot = (name: string, node: FormNode, extra: Partial<Omit<Slot, "default">> & { default?: JsonValue } = {}): Slot => {
  const { default: value, ...rest } = extra;
  return {
    name,
    node: { ...node, label: node.label ?? name },
    required: value === undefined,
    default: value === undefined ? null : { value },
    group: null,
    placeholder: null,
    ...rest,
  };
};
const spec = (fields: Slot[], help: string | null = null): FormSpec => ({ root: object(fields, { help }), defs: {} });

let sent: Values[] = [];
const draw = (form: FormSpec, stored?: Stored) => render(<SchemaForm form={form} stored={stored} onSubmit={(v) => void sent.push(v)} />);
const save = async () => {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent.length).toBe(before + 1));
  return sent.at(-1);
};
const refused = async (message: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  expect(sent).toEqual([]);
};
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
/** The field around a control: its label row, the control and its muted line. */
const fieldOf = (label: string) => within(input(label).closest<HTMLElement>("[data-state]")!);

beforeEach(() => {
  sent = [];
  fakeHost();
});

describe("SchemaForm kinds", () => {
  it("draws text by its format and checks it", async () => {
    draw(
      spec([
        slot("url", text({ format: "url", min_length: 1 }), { placeholder: "http://10.0.0.5:8096" }),
        slot("note", text({ format: "multiline" }), { default: "" }),
        slot("script", text({ format: "code" }), { default: "" }),
        slot("since", text({ format: "date", nullable: true }), { default: null }),
        slot("id", text({ pattern: "^[a-z]+$", max_length: 8 })),
      ]),
    );
    expect(input("url").type).toBe("url");
    expect(input("url").placeholder).toBe("http://10.0.0.5:8096");
    expect(input("note").tagName).toBe("TEXTAREA");
    expect(input("script").className).toContain("font-mono");
    expect(input("since").type).toBe("date");
    expect(fieldOf("id").getByText("Characters: at most 8")).toBeTruthy();

    await refused("Required");
    expect(screen.getAllByText("Required")).toHaveLength(2);
    type("url", "not a url");
    type("id", "Nope");
    expect(await screen.findAllByText("Not in the expected form")).toHaveLength(2);

    type("url", "https://media.home/");
    type("id", "media");
    type("note", "line one\nline two");
    type("since", "2026-01-31");
    expect(await save()).toEqual({ url: "https://media.home/", id: "media", note: "line one\nline two", since: "2026-01-31" });
  });

  it("draws a number with its unit inside and its range under it", async () => {
    draw(spec([slot("poll_seconds", number({ integer: true, minimum: 10, maximum: 600, unit: "s" }), { default: 10 }), slot("share", number({ exclusive_minimum: 0, multiple_of: 0.25 }))]));
    const poll = fieldOf("poll_seconds");
    expect(poll.getByText("s")).toBeTruthy();
    expect(poll.getByText("10–600 s · default 10")).toBeTruthy();
    expect(input("poll_seconds").value).toBe("10");

    type("poll_seconds", "3.5");
    type("share", "0x10");
    await refused("Must be a whole number");
    expect(screen.getByText("Not a number")).toBeTruthy();
    type("poll_seconds", "700");
    type("share", "0.3");
    expect(await screen.findByText("At most 600")).toBeTruthy();
    expect(screen.getByText("Must be a multiple of 0.25")).toBeTruthy();
    type("share", "0");
    expect(await screen.findByText("More than 0")).toBeTruthy();

    type("poll_seconds", " 30 ");
    type("share", "0.75");
    expect(await save()).toEqual({ poll_seconds: 30, share: 0.75 });
  });

  it("draws a boolean as a switch, and `bool | None` as Default, On or Off", async () => {
    draw(spec([slot("audio", boolean(), { default: false }), slot("dark", boolean({ nullable: true, help: "Follow the room" }), { default: null })]));
    fireEvent.click(screen.getByRole("switch", { name: "audio" }));
    const group = screen.getByRole("radiogroup", { name: "dark" });
    expect(screen.getByText("Follow the room").id).toBe(group.getAttribute("aria-describedby"));
    const dark = within(group);
    expect(dark.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Default", "On", "Off"]);
    expect(dark.getByRole("radio", { name: "Default" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(dark.getByRole("radio", { name: "Off" }));
    expect(await save()).toEqual({ audio: true, dark: false });

    fireEvent.click(dark.getByRole("radio", { name: "Default" }));
    expect(await save()).toEqual({ audio: true });
  });

  it("offers None for `bool | None` without a default, or with a default that is not null", async () => {
    draw(spec([slot("lit", boolean({ nullable: true })), slot("dim", boolean({ nullable: true }), { default: true })]));
    const lit = within(screen.getByRole("radiogroup", { name: "lit" }));
    expect(lit.getAllByRole("radio").map((r) => r.textContent)).toEqual(["None", "On", "Off"]);
    expect(lit.getByRole("radio", { name: "None" }).getAttribute("aria-checked")).toBe("true");
    const dim = within(screen.getByRole("radiogroup", { name: "dim" }));
    expect(dim.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Default", "None", "On", "Off"]);
    fireEvent.click(dim.getByRole("radio", { name: "None" }));
    expect(await save()).toEqual({ lit: null, dim: null });
  });

  it("selects Default for a stored null when null is the default", async () => {
    draw(spec([slot("dark", boolean({ nullable: true }), { default: null })]), { dark: null });
    const dark = within(screen.getByRole("radiogroup", { name: "dark" }));
    expect(dark.getByRole("radio", { name: "Default" }).getAttribute("aria-checked")).toBe("true");
    expect(await save()).toEqual({ dark: null });
  });

  it("sends a const without showing it, when its slot has a value", async () => {
    const version = { kind: "const", label: "Version", help: null, nullable: false, value: "v1" } as const;
    const form = spec([slot("kind", { ...version, value: "rtsp" }), slot("version", version, { default: "v1" }), slot("name", text(), { default: "" })]);
    draw(form);
    expect(screen.queryByText("Version")).toBeNull();
    expect(await save()).toEqual({ kind: "rtsp" });
  });

  it("draws an object in place and gives it a value when one of its fields is edited", async () => {
    const limit = object([slot("resource", text()), slot("limit", number({ integer: true }), { default: 1 })], { nullable: true, help: "A limit on one resource." });
    draw(spec([slot("first", limit, { default: null })]));
    const region = screen.getByRole("group", { name: "first" });
    const first = within(region);
    expect(first.getByText("A limit on one resource.")).toBeTruthy();
    expect(region.dataset.state).toBe("unset");
    expect(await save()).toEqual({});

    type("resource", "cpu");
    expect(region.dataset.state).toBe("value");
    expect(await save()).toEqual({ first: { resource: "cpu" } });
    fireEvent.click(first.getByRole("button", { name: "Reset to default" }));
    expect(await save()).toEqual({});
  });

  it("edits JSON with Format, a parse error by line and column, and a skeleton placeholder", async () => {
    const schema = { type: "object", properties: { home: { type: "integer" } }, required: ["home"] };
    draw(spec([slot("tally", { kind: "json", label: null, help: null, nullable: true, reason: "unknown", schema }, { default: null })]));
    expect(input("tally").placeholder).toBe('{\n  "home": 0\n}');
    type("tally", '{"home": 3,\n  "lab": }');
    await refused("Not valid JSON: line 2, column 10");
    type("tally", '{"home":3}');
    fireEvent.click(screen.getByRole("button", { name: "Format" }));
    expect(input("tally").value).toBe('{\n  "home": 3\n}');
    expect(await save()).toEqual({ tally: { home: 3 } });
  });

  it("edits the whole form as JSON when the hub could not compile it", async () => {
    const form: FormSpec = { root: { kind: "json", label: null, help: null, nullable: false, reason: "failed", schema: {} }, defs: {} };
    draw({ ...form, root: { ...form.root, help: "The model could not be read." } }, { a: 1 });
    expect(screen.getAllByText("The model could not be read.")).toHaveLength(1);
    type("JSON", "[1]");
    await refused("Must be a JSON object");
    type("JSON", '{"a": 2}');
    expect(await save()).toEqual({ a: 2 });
  });
});

describe("SchemaForm field states", () => {
  const form = spec([
    slot("poll_seconds", number({ integer: true }), { default: 15 }),
    slot("host", text({ nullable: true }), { default: null }),
    slot("name", text({ nullable: true }), { default: "Kitchen" }),
  ]);

  it("shows an unset field's default, faded and badged, and does not send it", async () => {
    draw(form);
    const poll = fieldOf("poll_seconds");
    expect(input("poll_seconds").value).toBe("15");
    expect(poll.getByText("Default")).toBeTruthy();
    expect(poll.queryByRole("button", { name: "Reset to default" })).toBeNull();
    expect(input("poll_seconds").closest(".opacity-60")).not.toBeNull();
    expect(await save()).toEqual({});
  });

  it("makes an edited field a value, and reset makes it unset again", async () => {
    draw(form, { poll_seconds: 30 });
    const poll = fieldOf("poll_seconds");
    expect(poll.queryByText("Default")).toBeNull();
    expect(input("poll_seconds").closest(".opacity-60")).toBeNull();
    expect(await save()).toEqual({ poll_seconds: 30 });

    fireEvent.click(poll.getByRole("button", { name: "Reset to default" }));
    expect(input("poll_seconds").value).toBe("15");
    expect(poll.getByText("Default")).toBeTruthy();
    expect(await save()).toEqual({});
  });

  it("gives a nullable field null when emptied, or unset when null is its default", async () => {
    draw(form, { host: "10.0.0.5" });
    type("host", "");
    type("name", "");
    expect(fieldOf("host").getByText("Default")).toBeTruthy();
    expect(await save()).toEqual({ name: null });
  });

  it("starts a required nullable field with no stored value as null", async () => {
    draw(spec([slot("host", text({ nullable: true })), slot("port", number({ nullable: true }))]));
    expect(input("host").value).toBe("");
    expect(await save()).toEqual({ host: null, port: null });
  });

  it("keeps a stored null", async () => {
    draw(form, { name: null });
    expect(input("name").value).toBe("");
    expect(await save()).toEqual({ name: null });
  });

  it("opens a stored value that its kind cannot hold as JSON, and keeps it", async () => {
    draw(form, { poll_seconds: "fast", host: "10.0.0.5" });
    expect(input("poll_seconds").value).toBe('"fast"');
    expect(fieldOf("poll_seconds").getByText("The stored value no longer fits this field. Edit it as JSON.")).toBeTruthy();
    expect(await save()).toEqual({ poll_seconds: "fast", host: "10.0.0.5" });
  });

  it("opens a date or time that its input cannot show as JSON", async () => {
    draw(spec([slot("at", text({ format: "time", nullable: true }), { default: null }), slot("on", text({ format: "date" }), { default: "2026-01-01" })]), {
      at: "07:30:00+02:00",
      on: "2026-01-31",
    });
    expect(input("at").value).toBe('"07:30:00+02:00"');
    expect(input("on").type).toBe("date");
    expect(await save()).toEqual({ at: "07:30:00+02:00", on: "2026-01-31" });
  });

  it("keeps a wire key with dots, brackets and quotes whole", async () => {
    draw(spec([slot("a.b[0]", text()), slot("0", number(), { default: 1 }), slot(`it's "x"`, text())]), { "a.b[0]": "x", "0": 2, [`it's "x"`]: "q" });
    type("a.b[0]", "y");
    type(`it's "x"`, "r");
    expect(await save()).toEqual({ "a.b[0]": "y", "0": 2, [`it's "x"`]: "r" });
  });

  it("says which stored keys it drops, and drops them", async () => {
    const nested = spec([slot("first", object([slot("resource", text())]), { default: null }), ...form.root.kind === "object" ? form.root.fields : []]);
    draw(nested, { first: { resource: "cpu", extra: 1 }, gone: true, poll_seconds: 20 });
    expect(screen.getByRole("note").textContent).toBe("Removed on save: first.extra, gone");
    expect(await save()).toEqual({ first: { resource: "cpu" }, poll_seconds: 20 });
  });
});

describe("SchemaForm groups", () => {
  const advanced = { title: "Advanced", collapsed: true };
  const form = spec(
    [
      slot("every", text({ format: "duration" }), { default: "PT5M", group: advanced }),
      slot("script", text({ format: "code" }), { default: "", group: { title: "Script", collapsed: false } }),
      slot("poll_seconds", number(), { default: 10, group: advanced }),
      slot("url", text({ format: "url" })),
    ],
    "Every marker.",
  );

  it("puts loose fields first, then open groups, then collapsed ones", () => {
    draw(form);
    expect(screen.getByText("Every marker.")).toBeTruthy();
    const order = [...document.querySelectorAll("label, h3, button[aria-expanded]")].map((e) => e.textContent);
    expect(order).toEqual(["url", "Script", "script", "Advanced"]);
  });

  it("opens a collapsed group in place and counts its changed fields while closed", async () => {
    draw(form, { url: "https://media.home/", poll_seconds: 30 });
    const advanced = screen.getByRole("button", { name: /Advanced/ });
    expect(advanced.textContent).toContain("Changed: 1");
    expect(screen.queryByLabelText("poll_seconds")).toBeNull();
    fireEvent.click(advanced);
    expect(input("poll_seconds").value).toBe("30");
    expect(advanced.textContent).not.toContain("Changed");
    type("every", "PT1H");
    fireEvent.click(advanced);
    expect(advanced.textContent).toContain("Changed: 2");
    expect(await save()).toEqual({ url: "https://media.home/", poll_seconds: 30, every: "PT1H" });
  });
});

describe("SchemaForm corpus", () => {
  type Entry = { form: FormSpec; values: Record<string, JsonValue>[] };
  const entries: [string, Entry][] = [
    ...Object.entries(corpus.plugins as Record<string, Entry>),
    ...Object.entries(corpus.cases as Record<string, Entry>),
  ];

  it.each(entries)("brings %s's values back unchanged through draft and save", async (_name, { form, values }) => {
    for (const value of values) {
      const { unmount } = draw(form, value);
      expect(await save()).toEqual(value);
      unmount();
    }
  });
});
