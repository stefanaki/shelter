import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import AutomationUi from "./index";
import type { FormSpec, SavedAutomation, StepOperation } from "./types.gen";

// The editor reads `args` until the SDK draws forms from the spec (slice 42c).
const NO_FORM: FormSpec = { root: { kind: "object", label: null, help: null, nullable: false, fields: [] }, defs: {} };

const SET_LIGHT: StepOperation = {
  id: "tapo.set_light",
  description: "Change a light.",
  args: {
    type: "object",
    required: ["entity"],
    properties: {
      entity: { type: "string", title: "Entity", enum: ["tapo.strip", "tapo.bulb"] },
      on: { anyOf: [{ type: "boolean" }, { type: "null" }], default: null, title: "On" },
      brightness: { anyOf: [{ type: "integer" }, { type: "null" }], default: null, title: "Brightness" },
    },
  },
  form: NO_FORM,
};
const TOAST: StepOperation = {
  id: "lgtv.toast",
  description: "Show a message on the TV.",
  args: {
    type: "object",
    required: ["entity", "message"],
    properties: {
      entity: { type: "string", title: "Entity", enum: [] }, // no TV runs yet
      message: { type: "string", title: "Message" },
    },
  },
  form: NO_FORM,
};

// One running connection: no `connection` argument in its schema.
const PAUSE: StepOperation = { id: "spotify.pause", description: "Pause.", args: { type: "object", properties: {} }, form: NO_FORM };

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

function shell(path: string[], entities = lights, definition = MOVIE) {
  const saved: [Record<string, unknown>, boolean][] = [];
  const host = fakeHost(entities, {
    answer(op, args, confirmed) {
      if (op === "automation.save") {
        saved.push([args, confirmed]);
        return { saved: "automation.movie_night" };
      }
      if (op === "automation.operations") return [SET_LIGHT, TOAST, PAUSE];
      if (op === "automation.definition") return definition;
      return op === "automation.runs" ? [] : null;
    },
  });
  const route: PageRoute = { path, href: (to) => `#/page/automation.automations/${to.join("/")}`, navigate: vi.fn() };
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
  await choose(dialog().getByLabelText("Action"), "tapo.set_light");
  expect(dialog().getByText("Change a light.")).toBeTruthy();

  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  expect(await dialog().findByText("Required")).toBeTruthy(); // the entity

  await choose(dialog().getByLabelText(/Entity/), "Bulb (tapo.bulb)");
  await choose(dialog().getByLabelText(/^On/), "Yes");
  fireEvent.change(dialog().getByRole("spinbutton"), { target: { value: "40" } });
  await ok();
  expect(screen.getByText("1. tapo.set_light · Bulb · on · brightness 40")).toBeTruthy();

  fireEvent.click(button("Add a wait"));
  fireEvent.change(dialog().getByRole("spinbutton"), { target: { value: "30" } });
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
  expect(dialog().getByLabelText(/Entity/).textContent).toBe("tapo.lamp");
  fireEvent.change(dialog().getByRole("spinbutton"), { target: { value: "20" } });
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

test("an argument the schema lacks now stays: the connection while the other one is stopped", async () => {
  const paused: SavedAutomation = { ...MOVIE, steps: [{ op: "spotify.pause", args: { connection: "work" } }] };
  const host = shell(["automation", "movie_night"], [...lights, movieNight], paused);
  await screen.findByText("1. spotify.pause · connection work");
  fireEvent.click(screen.getByLabelText("Change"));
  await ok();
  fireEvent.change(screen.getByDisplayValue("Movie night"), { target: { value: "Pause" } });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved[0]![0]).toMatchObject({ name: "Pause", steps: [{ op: "spotify.pause", args: { connection: "work" } }] });
  expect(host.saved[0]![0]).not.toHaveProperty("enabled"); // the hub keeps it, as the switch left it
});
