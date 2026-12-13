import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { FormSpec, JsonValue } from "../wire.gen";
import { fakeHost } from "../testing";
import corpus from "./corpus.gen.json";
import {
  draw,
  fieldOf,
  input,
  menu,
  number,
  object,
  ref,
  save,
  sent,
  shippedForms,
  slot,
  spec,
  text,
  type,
} from "./fixtures";
import { FormDialog } from "./FormDialog";
import { SchemaForm } from "./index";

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
const title = () =>
  screen.queryByRole("heading", { level: 2 })?.textContent ?? null;
/** The row of a model that opens its screen. */
const row = (label: string) =>
  within(screen.getByRole("list", { name: label })).getAllByRole("button")[0]!;

const camera = object(
  [
    slot("label", text()),
    slot("stream", object([slot("url", text({ format: "url" }))])),
  ],
  { help: "The camera at the door." },
);
const form = spec([slot("name", text()), slot("camera", camera)]);
const stored = {
  name: "Porch",
  camera: { label: "Door", stream: { url: "rtsp://10.0.0.9/live" } },
};
const node = object([
  slot("name", text()),
  slot("child", ref("Node", { nullable: true }), { default: null }),
]);
const tree: FormSpec = {
  root: object([slot("tree", ref("Node"))]),
  defs: { Node: node },
};

describe("SchemaForm screens", () => {
  it("opens a model with a model in it on its screen, and going back keeps the draft", async () => {
    draw(form, stored);
    expect(row("camera").textContent).toContain("Door");
    expect(screen.queryByLabelText("label")).toBeNull();

    fireEvent.click(row("camera"));
    expect(title()).toBe("camera");
    expect(screen.getByRole("button", { name: "Back" })).toBe(
      document.activeElement,
    );
    expect(screen.getByText("The camera at the door.")).toBeTruthy();
    expect(screen.queryByLabelText("name")).toBeNull();
    expect(screen.getByRole("group", { name: "stream" })).toBeTruthy();
    type("label", "Gate");

    back();
    expect(title()).toBeNull();
    expect(row("camera")).toBe(document.activeElement);
    expect(row("camera").textContent).toContain("Gate");
    fireEvent.click(row("camera"));
    expect(input("label").value).toBe("Gate");
  });

  it("saves the whole form from a nested screen", async () => {
    draw(form, stored);
    fireEvent.click(row("camera"));
    type("url", "rtsp://10.0.0.9/low");
    expect(await save()).toEqual({
      name: "Porch",
      camera: { label: "Door", stream: { url: "rtsp://10.0.0.9/low" } },
    });
  });

  it("opens a recursive model level by level", async () => {
    const value = { tree: { name: "a", child: { name: "b" } } };
    draw(tree, value);
    fireEvent.click(row("tree"));
    expect(input("name").value).toBe("a");
    fireEvent.click(row("child"));
    expect(input("name").value).toBe("b");
    expect(row("child").textContent).toContain("None");
    fireEvent.click(row("child"));
    expect(input("name").value).toBe("");
    expect(await save()).toEqual(value);

    type("name", "c");
    back();
    back();
    expect(row("child").textContent).toContain("b");
    expect(await save()).toEqual({
      tree: { name: "a", child: { name: "b", child: { name: "c" } } },
    });
  });

  it("edits a model as JSON and back, and keeps JSON that does not fit as JSON", async () => {
    const limit = object([
      slot("resource", text()),
      slot("limit", number({ integer: true }), { default: 1 }),
    ]);
    draw(spec([slot("first", limit)]), { first: { resource: "cpu" } });
    menu("first", "Edit as JSON");
    expect(input("first").value).toBe('{\n  "resource": "cpu"\n}');
    type("first", '{"resource": "gpu", "limit": 2}');
    menu("first", "Edit the fields");
    expect(input("resource").value).toBe("gpu");
    expect(input("limit").value).toBe("2");
    expect(await save()).toEqual({ first: { resource: "gpu", limit: 2 } });

    menu("first", "Edit as JSON");
    type("first", '{"resource": "gpu", "extra": 1}');
    expect(
      fieldOf("first").getByText(
        "This JSON does not fit the fields, so it stays JSON.",
      ),
    ).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "More for first" }), {
      key: "Enter",
    });
    expect(
      screen
        .getByRole("menuitem", { name: "Edit the fields" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(await save()).toEqual({ first: { resource: "gpu", extra: 1 } });
  });

  it("sets a nullable model to None and back, keeping its draft", async () => {
    const limit = object([slot("resource", text())], { nullable: true });
    draw(spec([slot("first", limit)]), { first: { resource: "cpu" } });
    menu("first", "Set to None");
    expect(screen.queryByLabelText("resource")).toBeNull();
    expect(
      within(screen.getByRole("group", { name: "first" })).getByText("None"),
    ).toBeTruthy();
    expect(await save()).toEqual({ first: null });

    menu("first", "Fill in");
    expect(input("resource").value).toBe("cpu");
    expect(await save()).toEqual({ first: { resource: "cpu" } });
  });

  it("shows an unset model's default as JSON, and sends nothing until it is edited", async () => {
    const limit = object([slot("resource", text())]);
    draw(spec([slot("first", limit, { default: { resource: "cpu" } })]));
    menu("first", "Edit as JSON");
    expect(input("first").value).toBe('{\n  "resource": "cpu"\n}');
    expect(fieldOf("first").getByText("Default")).toBeTruthy();
    expect(await save()).toEqual({});
    type("first", '{"resource": "gpu"}');
    expect(await save()).toEqual({ first: { resource: "gpu" } });
  });

  it("sets a model drawn as a row to None and back", async () => {
    const nullable = { ...camera, nullable: true };
    draw(spec([slot("camera", nullable, { default: null })]), {
      camera: stored.camera,
    });
    expect(row("camera").getAttribute("aria-describedby")).toBe(
      screen.getByText("The camera at the door.").id,
    );
    menu("camera", "Set to None");
    expect(row("camera").textContent).toContain("None");
    expect(await save()).toEqual({ camera: null });
    menu("camera", "Fill in");
    expect(row("camera").textContent).toContain("Door");
    expect(await save()).toEqual({ camera: stored.camera });
  });

  it("shows an unset model whose default is null as None, as its default, until it is filled in", async () => {
    draw(
      spec([slot("camera", { ...camera, nullable: true }, { default: null })]),
    );
    expect(row("camera").textContent).toContain("None");
    expect(
      within(screen.getByRole("list", { name: "camera" })).getByText("Default"),
    ).toBeTruthy();
    expect(await save()).toEqual({});
    menu("camera", "Fill in");
    expect(row("camera").textContent).not.toContain("None");
  });

  it("opens the screen of a field that a failed save finds wrong, and focuses it", async () => {
    draw(form, {
      name: "Porch",
      camera: { label: "Door", stream: { url: "" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(title()).toBe("camera"));
    expect(document.activeElement).toBe(input("url"));
    expect(fieldOf("url").getByText("Required")).toBeTruthy();
    back();
    expect(row("camera").textContent).toContain("Errors: 1");
  });

  it("asks for a nested screen's suggestions with the field's loc", async () => {
    const asked: unknown[][] = [];
    const sinks = object([
      slot("label", text()),
      slot("stream", object([slot("url", text({ suggest: "streams" }))])),
    ]);
    render(
      <SchemaForm
        form={spec([slot("name", text()), slot("camera", sinks)])}
        stored={stored}
        suggest={(path, draft) => {
          asked.push([path, draft]);
          return Promise.resolve([]);
        }}
        onSubmit={() => undefined}
      />,
    );
    fireEvent.click(row("camera"));
    fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
    expect(asked).toEqual([[["camera", "stream", "url"], stored]]);
  });

  it("opens the screen of a hub issue inside a nested model as the form opens", async () => {
    const issues = [
      {
        loc: ["camera", "label"],
        type: "string_too_short",
        message: "too short",
        ctx: { min_length: 3 },
      },
    ];
    render(
      <SchemaForm
        form={form}
        stored={stored}
        issues={issues}
        onSubmit={() => undefined}
      />,
    );
    await waitFor(() => expect(title()).toBe("camera"));
    expect(document.activeElement).toBe(input("label"));
    expect(fieldOf("label").getByText("Characters: at least 3")).toBeTruthy();
  });
});

describe("FormDialog", () => {
  it("shows the screen's title and back button, and Save in its footer", async () => {
    const values: unknown[] = [];
    render(
      <FormDialog open onOpenChange={() => undefined} title="Change porch">
        <SchemaForm
          form={form}
          stored={stored}
          onCancel={() => undefined}
          onSubmit={(v) => void values.push(v)}
        />
      </FormDialog>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Change porch" });
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save.closest("form")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();

    fireEvent.click(row("camera"));
    expect(screen.getByRole("dialog", { name: "camera" })).toBe(dialog);
    type("label", "Gate");
    fireEvent.click(save);
    await waitFor(() =>
      expect(values).toEqual([
        { ...stored, camera: { ...stored.camera, label: "Gate" } },
      ]),
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Change porch" })).toBe(dialog);
  });

  it("goes back one screen on Escape, also while the Back tooltip shows, and closes on the first", async () => {
    const closed: boolean[] = [];
    render(
      <FormDialog
        open
        onOpenChange={(open) => void closed.push(open)}
        title="Change porch"
      >
        <SchemaForm form={form} stored={stored} onSubmit={() => undefined} />
      </FormDialog>,
    );
    await screen.findByRole("dialog", { name: "Change porch" });
    const escape = () =>
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    fireEvent.click(row("camera"));
    type("label", "Gate");
    escape();
    expect(screen.getByRole("dialog", { name: "Change porch" })).toBeTruthy();
    expect(row("camera").textContent).toContain("Gate");

    fireEvent.click(row("camera"));
    const back = screen.getByRole("button", { name: "Back" });
    back.focus();
    fireEvent.pointerMove(back, { pointerType: "mouse" });
    await screen.findByRole("tooltip");
    escape();
    expect(screen.getByRole("dialog", { name: "Change porch" })).toBeTruthy();
    expect(closed).toEqual([]);

    escape();
    expect(closed).toEqual([false]);
  });
});

describe("SchemaForm look", () => {
  type Entry = { form: FormSpec; values: Record<string, JsonValue>[] };
  const entries: [string, Entry][] = [
    ...Object.entries(shippedForms as Record<string, Entry>),
    ...Object.entries(corpus.cases as Record<string, Entry>),
    ["a camera", { form, values: [stored] }],
    [
      "a tree",
      { form: tree, values: [{ tree: { name: "a", child: { name: "b" } } }] },
    ],
  ];
  // A box is a visible border on all four sides; a badge's or a switch's is transparent.
  const BOX = '[class~="border"]:not([class~="border-transparent"])';

  /** Checks this screen, then the screen of each row on it, `depth` levels down. */
  function noBoxInBox(where: string, depth: number) {
    for (const group of document.querySelectorAll<HTMLElement>(
      'form [data-slot="collapsible-trigger"][aria-expanded="false"]',
    ))
      fireEvent.click(group);
    expect(
      [...document.querySelectorAll(`${BOX} ${BOX}`)].map(
        (e) => `${where}: ${e.outerHTML.slice(0, 80)}`,
      ),
    ).toEqual([]);
    if (!depth) return;
    const rows = () => [
      ...document.querySelectorAll<HTMLElement>("form ul > li > div > button"),
    ];
    for (let i = 0; i < rows().length; i++) {
      const open = rows()[i]!;
      const name = open.textContent ?? "";
      fireEvent.click(open);
      noBoxInBox(`${where} > ${name}`, depth - 1);
      back();
    }
  }

  it.each(entries)(
    "draws %s with no bordered box inside another, on any screen",
    (name, { form, values }) => {
      for (const value of values) {
        const { unmount } = draw(form, value);
        noBoxInBox(name, 2);
        unmount();
      }
    },
  );
});
