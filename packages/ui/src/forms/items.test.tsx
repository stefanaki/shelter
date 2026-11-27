import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { FormSpec, IssueOut, JsonValue } from "../wire.gen";
import { CallFailed } from "../errors";
import { fakeHost } from "../testing";
import corpus from "./corpus.gen.json";
import {
  draw,
  fieldOf,
  input,
  list,
  menu,
  number,
  object,
  save,
  sent,
  shippedForms,
  slot,
  spec,
  text,
  type,
} from "./fixtures";
import { SchemaForm } from "./index";
import { locate } from "./issues";

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

type Entry = { form: FormSpec; values: Record<string, JsonValue>[] };
const pipewire = shippedForms.pipewire as Entry;
const news = shippedForms.news as Entry;
const spotify = shippedForms.spotify as Entry;
const folder = corpus.cases.Folder as Entry;
const collections = corpus.cases.Collections as Entry;

const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
const title = () =>
  screen.queryByRole("heading", { level: 2 })?.textContent ?? null;
/** The rows of the list labelled `label`, by their text. */
const rows = (label: string) =>
  within(screen.getByRole("list", { name: label }))
    .getAllByRole("button")
    .map((b) => b.textContent);
/** The row of the list labelled `label` whose title starts with `name`. */
const row = (label: string, name: string) =>
  within(screen.getByRole("list", { name: label })).getByRole("button", {
    name: new RegExp(`^${name}`),
  });
const position = () => screen.getByText(/: \d+ of \d+$/).textContent;
const issue = (
  loc: IssueOut["loc"],
  kind: string,
  ctx: IssueOut["ctx"] = {},
): IssueOut => ({ loc, type: kind, message: kind, ctx });

describe("SchemaForm lists of models", () => {
  it("draws a larger model as a row that opens its screen, and going back keeps the draft", async () => {
    const stored = pipewire.values[1]!;
    draw(pipewire.form, stored);
    expect(rows("Outputs")).toEqual([
      "speakersSpeakers · alsa_output.pci-0000_00_1f.3",
      "headsetHeadset · AA:BB:CC:DD:EE:FF",
      "Add",
    ]);
    fireEvent.click(row("Outputs", "headset"));
    expect(title()).toBe("headset");
    expect(position()).toBe("Outputs: 2 of 2");
    expect(screen.getByText(/^A speaker, a headset or a TV/)).toBeTruthy();
    type("Name", "Earphones");
    back();
    expect(row("Outputs", "headset")).toBe(document.activeElement);
    expect(row("Outputs", "headset").textContent).toContain("Earphones");
    const outputs = stored.outputs as Record<string, JsonValue>[];
    expect(await save()).toEqual({
      ...stored,
      outputs: [outputs[0], { ...outputs[1], name: "Earphones" }],
    });
  });

  it("adds an item on its own screen", async () => {
    draw(pipewire.form, pipewire.values[0]);
    fireEvent.click(
      within(screen.getByRole("list", { name: "Outputs" })).getByRole(
        "button",
        { name: "Add" },
      ),
    );
    expect(title()).toBe("Item 2");
    expect(position()).toBe("Outputs: 2 of 2");
    type("ID", "desk");
    type("Name", "Desk");
    type("Wired sink", "alsa_output.desk");
    back();
    expect(rows("Outputs")[1]).toBe("deskDesk · alsa_output.desk");
    expect(await save()).toEqual({
      outputs: [
        ...(pipewire.values[0]!.outputs as JsonValue[]),
        { id: "desk", name: "Desk", sink: "alsa_output.desk" },
      ],
    });
  });

  it("moves, duplicates and removes an item from its screen's menu", async () => {
    const stored = spotify.values[1]!;
    const [pc, den] = stored.players as Record<string, JsonValue>[];
    draw(spotify.form, stored);
    fireEvent.click(row("Players", "den"));
    menu("den", "Move up");
    expect(title()).toBe("den");
    expect(position()).toBe("Players: 1 of 2");
    expect(await save()).toMatchObject({ players: [den, pc] });

    menu("den", "Duplicate");
    expect(position()).toBe("Players: 2 of 3");
    type("ID", "attic");
    menu("attic", "Move down");
    expect(position()).toBe("Players: 3 of 3");
    expect(await save()).toMatchObject({
      players: [den, pc, { ...den, id: "attic" }],
    });

    menu("attic", "Remove");
    expect(title()).toBeNull();
    expect(rows("Players")).toEqual([
      "denDen · /home/me/.local/share/soloist-den",
      "pcPC",
      "Add",
    ]);
    expect(await save()).toMatchObject({ players: [den, pc] });
  });

  it("disables moving past either end", () => {
    draw(spotify.form, spotify.values[1]);
    fireEvent.click(row("Players", "pc"));
    fireEvent.keyDown(screen.getByRole("button", { name: "More for pc" }), {
      key: "Enter",
    });
    expect(
      screen
        .getByRole("menuitem", { name: "Move up" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    expect(
      screen
        .getByRole("menuitem", { name: "Move down" })
        .getAttribute("aria-disabled"),
    ).toBeNull();
  });

  it("adds and removes a small model's rows of inputs", async () => {
    const stored = news.values[1]!;
    draw(news.form, stored);
    fireEvent.click(row("Groups", "World"));
    const feeds = within(screen.getByRole("group", { name: "Feeds" }));
    expect(
      feeds.getAllByLabelText("URL").map((e) => (e as HTMLInputElement).value),
    ).toEqual(["https://example.org/world.rss", "https://example.net/feed"]);
    fireEvent.click(feeds.getByRole("button", { name: "Add" }));
    const added = within(screen.getByRole("group", { name: "Item 3" }));
    expect(added.getByLabelText("URL")).toBe(document.activeElement);
    fireEvent.change(added.getByLabelText("URL"), {
      target: { value: "https://example.com/world" },
    });
    fireEvent.click(feeds.getByRole("button", { name: "Remove item 1" }));
    const groups = stored.groups as Record<string, JsonValue>[];
    expect(await save()).toEqual({
      ...stored,
      groups: [
        {
          name: "World",
          feeds: [
            { url: "https://example.net/feed" },
            { url: "https://example.com/world" },
          ],
        },
        groups[1],
      ],
    });
  });

  it("gives the focus to the row before, or to Add, when the last row goes", () => {
    draw(news.form, news.values[1]);
    fireEvent.click(row("Groups", "World"));
    const feeds = within(screen.getByRole("group", { name: "Feeds" }));
    fireEvent.click(feeds.getByRole("button", { name: "Remove item 2" }));
    expect(document.activeElement).toBe(
      feeds.getByRole("button", { name: "Remove item 1" }),
    );
    fireEvent.click(feeds.getByRole("button", { name: "Remove item 1" }));
    expect(document.activeElement).toBe(
      feeds.getByRole("button", { name: "Add" }),
    );
  });

  it("moves the focus within the list's own rows, not those of a list inside an item", () => {
    draw(spec([slot("sets", list(list(object([slot("a", text())]))))]), {
      sets: [[{ a: "x" }], [{ a: "y" }]],
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove item 2" }));
    // The inner list's button comes first; the outer row's own last.
    expect(document.activeElement).toBe(
      screen.getAllByRole("button", { name: "Remove item 1" }).at(-1),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Add" }).at(-1)!);
    expect(document.activeElement).toBe(
      within(screen.getByRole("group", { name: "Item 2" })).getByRole(
        "button",
        { name: "Add" },
      ),
    );
  });

  it("disables Add and Duplicate at the most items", () => {
    const three = object([
      slot("a", text()),
      slot("b", text()),
      slot("c", text()),
    ]);
    draw(spec([slot("rules", list(three, { max_items: 2 }))]), {
      rules: [
        { a: "x", b: "1", c: "1" },
        { a: "y", b: "2", c: "2" },
      ],
    });
    expect(
      within(screen.getByRole("list", { name: "rules" }))
        .getByRole("button", { name: "Add" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(row("rules", "x"));
    fireEvent.keyDown(screen.getByRole("button", { name: "More for x" }), {
      key: "Enter",
    });
    expect(
      screen
        .getByRole("menuitem", { name: "Duplicate" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("sets a nullable item to None and back from its screen's menu", async () => {
    const three = object(
      [slot("a", text()), slot("b", text()), slot("c", text())],
      { nullable: true },
    );
    const value = { a: "x", b: "1", c: "1" };
    draw(spec([slot("rules", list(three))]), { rules: [value] });
    fireEvent.click(row("rules", "x"));
    menu("x", "Set to None");
    expect(await save()).toEqual({ rules: [null] });
    menu("x", "Fill in");
    expect(await save()).toEqual({ rules: [value] });
    back();
    expect(row("rules", "x").textContent).not.toContain("None");
  });

  it("shows a nullable item's null and a list's lists as JSON when the list does not check out", () => {
    draw(
      spec([
        slot("ports", list(number({ nullable: true }), { min_items: 3 })),
        slot("sets", list(list(text()), { min_items: 3 })),
      ]),
      {
        ports: [null, 1],
        sets: [["a"], ["b"]],
      },
    );
    menu("ports", "Edit as JSON");
    expect(JSON.parse(input("ports").value)).toEqual([null, 1]);
    menu("sets", "Edit as JSON");
    expect(JSON.parse(input("sets").value)).toEqual([["a"], ["b"]]);
  });

  it("opens a recursive model level by level", async () => {
    const stored = folder.values[1]!;
    draw(folder.form, stored);
    expect(rows("Folders")).toEqual(["a", "c", "Add"]);
    fireEvent.click(row("Folders", "a"));
    expect(input("Name").value).toBe("a");
    fireEvent.click(row("Folders", "b"));
    expect(title()).toBe("b");
    expect(position()).toBe("Folders: 1 of 1");
    fireEvent.click(
      within(screen.getByRole("list", { name: "Folders" })).getByRole(
        "button",
        { name: "Add" },
      ),
    );
    type("Name", "d");
    back();
    back();
    back();
    expect(await save()).toEqual({
      name: "root",
      folders: [
        { name: "a", folders: [{ name: "b", folders: [{ name: "d" }] }] },
        { name: "c" },
      ],
    });
  });

  it("edits a list as JSON and back", async () => {
    draw(spotify.form, spotify.values[1]);
    menu("Players", "Edit as JSON");
    const json = JSON.parse(input("Players").value) as JsonValue;
    expect(json).toEqual(spotify.values[1]!.players);
    type("Players", '[{"id": "pc", "name": "PC"}]');
    menu("Players", "Edit the fields");
    expect(rows("Players")).toEqual(["pcPC", "Add"]);
    expect(await save()).toMatchObject({ players: [{ id: "pc", name: "PC" }] });

    menu("Players", "Edit as JSON");
    type("Players", '[{"id": "pc", "name": "PC", "extra": 1}]');
    expect(
      fieldOf("Players").getByText(
        "This JSON does not fit the fields, so it stays JSON.",
      ),
    ).toBeTruthy();
  });

  it("sets a nullable list to None and back", async () => {
    draw(collections.form, {});
    expect(
      within(
        screen
          .getByText("Rules", { selector: "label" })
          .closest<HTMLElement>("[data-state]")!,
      ).getByText("None"),
    ).toBeTruthy();
    menu("Rules", "Fill in");
    fireEvent.click(
      within(screen.getByRole("list", { name: "Rules" })).getByRole("button", {
        name: "Add",
      }),
    );
    type("Resource", "cpu");
    type("Limit", "2");
    back();
    expect(await save()).toEqual({ rules: [{ resource: "cpu", limit: 2 }] });
    menu("Rules", "Set to None");
    expect(await save()).toEqual({ rules: null });
  });

  it("keeps an item stored in a shape its model cannot hold, without a screen", async () => {
    const stored = {
      outputs: [
        "speakers",
        { id: "desk", name: "Desk", sink: "alsa_output.desk" },
      ],
    };
    draw(pipewire.form, stored);
    const items = within(
      screen.getByRole("list", { name: "Outputs" }),
    ).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Item 1Stored in a shape this item no longer has. Edit the list as JSON.",
      "deskDesk · alsa_output.desk",
      "Add",
    ]);
    expect(await save()).toEqual(stored);
    fireEvent.click(screen.getByRole("button", { name: "Remove item 1" }));
    expect(await save()).toEqual({ outputs: [stored.outputs[1]] });
  });

  it("says which keys of a list's items it drops, and drops them", async () => {
    draw(pipewire.form, {
      outputs: [
        { id: "desk", name: "Desk", sink: "alsa_output.desk", volume: 3 },
      ],
    });
    expect(screen.getByRole("note").textContent).toBe(
      "Removed on save: outputs.0.volume",
    );
    expect(await save()).toEqual({
      outputs: [{ id: "desk", name: "Desk", sink: "alsa_output.desk" }],
    });
  });

  it("checks the number of items", async () => {
    draw(
      spec([
        slot(
          "rules",
          list(
            object([slot("a", text()), slot("b", text()), slot("c", text())]),
            { min_items: 1 },
          ),
        ),
      ]),
      { rules: [{ a: "x", b: "y", c: "z" }] },
    );
    fireEvent.click(row("rules", "x"));
    menu("x", "Remove");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await fieldOf("rules").findByText("Items: at least 1")).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it("draws an item that is a plain value or a list as a row with a remove button", async () => {
    draw(
      spec([
        slot("ports", list(number({ nullable: true }))),
        slot("sets", list(list(text()))),
      ]),
      { ports: [80, null], sets: [["a"], []] },
    );
    const ports = within(screen.getByRole("group", { name: "ports" }));
    expect((ports.getByLabelText("Item 1") as HTMLInputElement).value).toBe(
      "80",
    );
    fireEvent.change(ports.getByLabelText("Item 1"), { target: { value: "" } });
    fireEvent.click(
      within(screen.getByRole("group", { name: "sets" })).getByRole("button", {
        name: "Remove item 1",
      }),
    );
    expect(await save()).toEqual({ ports: [null, null], sets: [[]] });
  });

  it("shows PipeWire's, News', Spotify's and Folder's values on every screen with no JSON field", () => {
    for (const { form, values } of [pipewire, news, spotify, folder]) {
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
            back();
          }
        };
        visit(3);
        unmount();
      }
    }
  });
});

describe("SchemaForm list errors", () => {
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

  it("locates a field inside a list's item, and stops at a list of plain values", () => {
    expect(
      locate(pipewire.form, ["outputs", 1, "bluetooth"]).map((p) => p.path),
    ).toEqual([
      "$outputs",
      "$outputs.draft.1",
      "$outputs.draft.1.draft.$bluetooth",
    ]);
    expect(locate(pipewire.form, ["players", 0])).toEqual([
      { path: "$players", rest: [0] },
    ]);
    expect(
      locate(folder.form, ["folders", 0, "folders", 1, "name"]).at(-1)?.path,
    ).toBe("$folders.draft.0.draft.$folders.draft.1.draft.$name");
  });

  it("opens the screen of an issue inside a list item, focuses its field, and counts it on the row", async () => {
    refusing(pipewire.form, pipewire.values[1]!, [
      issue(["outputs", 1, "bluetooth"], "string_pattern_mismatch"),
    ]);
    await waitFor(() => expect(title()).toBe("headset"));
    expect(document.activeElement).toBe(input("Bluetooth address"));
    expect(
      fieldOf("Bluetooth address").getByText("Not in the expected form"),
    ).toBeTruthy();
    back();
    expect(row("Outputs", "headset").textContent).toContain("Errors: 1");
  });

  it("opens the screen of an item's field that the browser finds wrong", async () => {
    draw(news.form, news.values[1]);
    fireEvent.click(row("Groups", "Tech"));
    const name = () => screen.getAllByLabelText("Name")[0]!;
    fireEvent.change(name(), { target: { value: "" } });
    back();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(title()).toBe("Item 2"));
    expect(document.activeElement).toBe(name());
    expect(sent).toEqual([]);
  });

  it("counts an error inside an item of a nested list on the outer row", async () => {
    refusing(news.form, news.values[1]!, [
      issue(["groups", 0, "feeds", 1, "url"], "url_parsing"),
    ]);
    await waitFor(() => expect(title()).toBe("World"));
    back();
    expect(row("Groups", "World").textContent).toContain("Errors: 1");
  });

  it("shows a hub error on an item it keeps as it was stored", async () => {
    const stored = {
      outputs: [
        "speakers",
        { id: "desk", name: "Desk", sink: "alsa_output.desk" },
      ],
    };
    refusing(pipewire.form, stored, [issue(["outputs", 0], "model_type")]);
    const first = within(
      screen.getByRole("list", { name: "Outputs" }),
    ).getAllByRole("listitem")[0]!;
    await waitFor(() => expect(first.textContent).toContain("model_type"));
  });

  it("shows an item's own error on its row and on its screen, and focuses its row", async () => {
    refusing(pipewire.form, pipewire.values[1]!, [
      issue(["outputs", 0], "value_error", {
        error: "a sink or a Bluetooth address",
      }),
    ]);
    await waitFor(() =>
      expect(row("Outputs", "speakers")).toBe(document.activeElement),
    );
    expect(row("Outputs", "speakers").textContent).toContain(
      "a sink or a Bluetooth address",
    );
    fireEvent.click(row("Outputs", "speakers"));
    expect(screen.getByText("a sink or a Bluetooth address")).toBeTruthy();
  });

  it("puts an issue at an item past the list's end on the list", async () => {
    refusing(pipewire.form, pipewire.values[0]!, [
      issue(["outputs", 4, "id"], "missing"),
    ]);
    expect(await screen.findByText("4.id: Required")).toBeTruthy();
  });
});

describe("SchemaForm list suggestions", () => {
  it("asks for an item's suggestions with its loc", async () => {
    const asked: unknown[] = [];
    render(
      <SchemaForm
        form={pipewire.form}
        stored={pipewire.values[1]}
        suggest={(path) => {
          asked.push(path);
          return Promise.resolve([
            { value: "alsa_output.hdmi", label: "HDMI", detail: null },
          ]);
        }}
        onSubmit={(v) => void sent.push(v)}
      />,
    );
    fireEvent.click(row("Outputs", "headset"));
    const [sink, bluetooth] = screen.getAllByRole("button", {
      name: "Suggestions",
    });
    fireEvent.click(sink!);
    fireEvent.click(await screen.findByRole("option", { name: "HDMI" }));
    fireEvent.click(bluetooth!);
    expect(asked).toEqual([
      ["outputs", 1, "sink"],
      ["outputs", 1, "bluetooth"],
    ]);
    expect(input("Wired sink").value).toBe("alsa_output.hdmi");
  });
});
