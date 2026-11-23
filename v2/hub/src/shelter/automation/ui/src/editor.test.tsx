import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CallFailed, PageRouteContext, type IssueOut, type PageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import AutomationUi from "./index";
import type { FormNode, FormSpec, SavedAutomation, Slot, StepOperation } from "./types.gen";

const choice = (values: string[]): FormNode => ({ kind: "choice", label: null, help: null, nullable: false, options: values.map((v) => ({ value: v, label: v })) });
const slot = (name: string, label: string, node: FormNode, defaultValue?: null): Slot => ({
  name,
  node: { ...node, label },
  required: defaultValue === undefined,
  default: defaultValue === undefined ? null : { value: defaultValue },
  group: null,
  placeholder: null,
});
const form = (...fields: Slot[]): FormSpec => ({ root: { kind: "object", label: null, help: null, nullable: false, fields }, defs: {} });

const SET_LIGHT: StepOperation = {
  id: "tapo.set_light",
  description: "Change a light.",
  form: form(
    slot("entity", "Entity", choice(["tapo.strip", "tapo.bulb"])),
    slot("on", "On", { kind: "boolean", label: null, help: null, nullable: true }, null),
    slot("brightness", "Brightness", { kind: "number", integer: true, label: null, help: null, nullable: true, minimum: 1, maximum: 100, exclusive_minimum: null, exclusive_maximum: null, multiple_of: null, unit: "%" }, null),
  ),
};
const TOAST: StepOperation = {
  id: "lgtv.toast",
  description: "Show a message on the TV.",
  form: form(
    slot("entity", "Entity", choice([])), // no TV runs yet
    slot("message", "Message", { kind: "text", format: "plain", label: null, help: null, nullable: false, min_length: null, max_length: null, pattern: null, suggest: null }),
  ),
};

// One running connection: no `connection` argument in its form.
const PAUSE: StepOperation = { id: "spotify.pause", description: "Pause.", form: form() };

// tapo.lamp's connection is stopped: it is in no enum. notes.ping is not offered now.
const MOVIE: SavedAutomation = {
  id: "movie_night",
  name: "Movie night",
  enabled: true,
  triggers: [],
  conditions: [],
  steps: [
    { op: "tapo.set_light", args: { entity: "tapo.lamp", brightness: 10 } },
    { op: "notes.ping", args: { connection: "library" } },
  ],
};

const lights = [
  entity("tapo.strip", "tapo.light", { on: true }, { name: "Strip" }),
  entity("tapo.bulb", "tapo.light", { on: false }, { name: "Bulb" }),
];
const movieNight = entity("automation.movie_night", "automation", { triggers: 0, steps: 2, enabled: true }, {
  name: "Movie night",
  plugin: "automation",
});

function shell(path: string[], entities = lights, definition = MOVIE, refusal: IssueOut[] = []) {
  const saved: [Record<string, unknown>, boolean][] = [];
  const host = fakeHost(entities, {
    answer(op, args, confirmed) {
      if (op === "automation.save") {
        if (refusal.length) throw new CallFailed({ code: "invalid_arguments", message: "step 1: refused", issues: refusal });
        saved.push([args, confirmed]);
        return { saved: "automation.movie_night" };
      }
      if (op === "automation.operations") return [SET_LIGHT, TOAST, PAUSE];
      if (op === "automation.definition") return definition;
      return op === "automation.runs" ? [] : null;
    },
  });
  const route: PageRoute = { path, href: (to) => `#/page/automation.automations/${to.join("/")}`, navigate: vi.fn(), replace: vi.fn(), back: vi.fn() };
  render(
    <PageRouteContext.Provider value={route}>
      {AutomationUi.page!({ page: "automation.automations" })}
    </PageRouteContext.Provider>,
  );
  return { ...host, route, saved };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
/** Opens a Select and picks one of its options. */
async function choose(trigger: HTMLElement, option: string) {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
/** Presses one of a field's toggles. */
function pick(field: string, option: string) {
  fireEvent.click(within(dialog().getByRole("radiogroup", { name: field })).getByRole("radio", { name: option }));
}
/** The dialog's OK, which submits its form; waits for it to close. */
async function ok() {
  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

test("the page opens a new scene", () => {
  const host = shell([]);
  fireEvent.click(button("New scene"));
  expect(host.route.navigate).toHaveBeenCalledWith(["new"]);
});

test("an owner makes a scene: a name, a step from an operation's form and a wait, saved with consent", async () => {
  const host = shell(["new"]);
  expect(screen.getByRole("heading", { name: "New scene" })).toBeTruthy();
  expect(screen.getByText("No steps yet.")).toBeTruthy();
  expect(button("Save")).toHaveProperty("disabled", true);

  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "  Movie night " } });
  fireEvent.click(button("Add a step"));
  const stepDialog = screen.getByRole("dialog");
  await choose(dialog().getByLabelText("Action"), "lgtv.toast");
  await choose(dialog().getByLabelText("Action"), "tapo.set_light");
  expect(dialog().getByText("Change a light.")).toBeTruthy();
  // The dialog stays as its form is swapped, and the action keeps the focus.
  expect(screen.getByRole("dialog")).toBe(stepDialog);
  await waitFor(() => expect(document.activeElement).toBe(dialog().getByLabelText("Action")));

  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  expect(await dialog().findByText("Required")).toBeTruthy(); // the entity

  pick("Entity", "Bulb (tapo.bulb)");
  pick("On", "On");
  fireEvent.change(dialog().getByLabelText("Brightness"), { target: { value: "40" } });
  await ok();
  expect(screen.getByText("1. tapo.set_light · Bulb · on · brightness 40")).toBeTruthy();

  fireEvent.click(button("Add a wait"));
  fireEvent.change(dialog().getByLabelText("Seconds"), { target: { value: "30" } });
  await ok();
  expect(screen.getByText("2. Wait 30 s")).toBeTruthy();

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved).toEqual([
    [
      {
        name: "Movie night",
        triggers: [],
        conditions: [],
        steps: [{ op: "tapo.set_light", args: { entity: "tapo.bulb", on: true, brightness: 40 } }, { delay: 30 }],
      },
      true,
    ],
  ]);
  expect(host.notices).toEqual(["Saved."]);
  expect(host.route.navigate).toHaveBeenCalledWith(["automation", "movie_night"]);
});

test("an operation with no entity to target yet cannot make a step", async () => {
  shell(["new"]);
  fireEvent.click(button("Add a step"));
  await choose(dialog().getByLabelText("Action"), "lgtv.toast");
  fireEvent.change(dialog().getByLabelText(/Message/), { target: { value: "hi" } });
  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  expect(await dialog().findByText("Required")).toBeTruthy(); // the entity, with none to choose
  expect(screen.getByText("No steps yet.")).toBeTruthy();
});

test("an owner edits a scene's steps from its view; a stopped entity and a missing operation stay", async () => {
  const host = shell(["automation", "movie_night"], [...lights, movieNight]);
  expect(await screen.findByText("1. tapo.set_light · tapo.lamp · brightness 10")).toBeTruthy();
  expect(screen.getByDisplayValue("Movie night")).toBeTruthy();

  fireEvent.click(screen.getAllByLabelText("Change")[0]!);
  expect(dialog().getByLabelText("Action").textContent).toBe("tapo.set_light");
  const entity = within(dialog().getByRole("radiogroup", { name: "Entity" }));
  expect(entity.getAllByRole("radio").map((r) => r.textContent)).toEqual(["tapo.lamp", "Strip (tapo.strip)", "Bulb (tapo.bulb)"]);
  expect(entity.getByRole("radio", { name: "tapo.lamp" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.change(dialog().getByLabelText("Brightness"), { target: { value: "20" } });
  await ok();
  expect(screen.getByText("1. tapo.set_light · tapo.lamp · brightness 20")).toBeTruthy();

  fireEvent.click(screen.getAllByLabelText("Change")[1]!);
  expect(dialog().getByLabelText("Action").textContent).toBe("notes.ping");
  await ok();

  fireEvent.click(button("Add a wait"));
  await ok();
  fireEvent.click(screen.getAllByLabelText("Move up")[2]!); // the wait before the ping
  fireEvent.click(button("Add a wait"));
  await ok();
  fireEvent.click(screen.getAllByLabelText("Remove")[3]!);
  expect(screen.getByText("Save first, then run it.")).toBeTruthy();
  expect(button("Run now")).toHaveProperty("disabled", true);

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved).toEqual([
    [
      {
        name: "Movie night",
        triggers: [],
        conditions: [],
        steps: [
          { op: "tapo.set_light", args: { entity: "tapo.lamp", brightness: 20 } },
          { delay: 5 },
          { op: "notes.ping", args: { connection: "library" } },
        ],
        automation: "automation.movie_night",
      },
      true,
    ],
  ]);
  expect(screen.queryByText("Save first, then run it.")).toBeNull();
  expect(host.route.navigate).not.toHaveBeenCalled();
});

test("an argument the form lacks now stays: the connection while the other one is stopped", async () => {
  const paused: SavedAutomation = { ...MOVIE, steps: [{ op: "spotify.pause", args: { connection: "work" } }] };
  const host = shell(["automation", "movie_night"], [...lights, movieNight], paused);
  await screen.findByText("1. spotify.pause · connection work");
  fireEvent.click(screen.getByLabelText("Change"));
  expect(dialog().queryByText(/Removed on save/)).toBeNull();
  await ok();
  fireEvent.change(screen.getByDisplayValue("Movie night"), { target: { value: "Pause" } });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved[0]![0]).toMatchObject({ name: "Pause", steps: [{ op: "spotify.pause", args: { connection: "work" } }] });
  expect(host.saved[0]![0]).not.toHaveProperty("enabled"); // the hub keeps it, as the switch left it
});

test("a step's argument that automation.save refuses opens that step with the issue on its field", async () => {
  const bright = { loc: ["steps", 0, "args", "brightness"], type: "less_than_equal", message: "Input should be less than or equal to 50", ctx: { le: 50 } };
  const elsewhere = { loc: ["name"], type: "string_too_long", message: "String should have at most 60 characters", ctx: { max_length: 60 } };
  const host = shell(["automation", "movie_night"], [...lights, movieNight], MOVIE, [elsewhere, bright]);
  await screen.findByText("1. tapo.set_light · tapo.lamp · brightness 10");
  fireEvent.change(screen.getByDisplayValue("Movie night"), { target: { value: "Film" } });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.notices).toEqual(["CallFailed: step 1: refused"]);
  expect(dialog().getByLabelText("Action").textContent).toBe("tapo.set_light");
  const brightness = dialog().getByLabelText("Brightness");
  expect(dialog().getByText("At most 50")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(brightness));

  fireEvent.change(brightness, { target: { value: "40" } });
  expect(dialog().queryByText("At most 50")).toBeNull();
  await ok();
  expect(screen.getByText("1. tapo.set_light · tapo.lamp · brightness 40")).toBeTruthy();
});
