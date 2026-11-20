import { act, fireEvent, render, screen } from "@testing-library/react";
import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import AutomationUi from "./index";
import type { SavedAutomation, StepOperation } from "./types.gen";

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
};

// One running connection: no `connection` argument in its schema.
const PAUSE: StepOperation = { id: "spotify.pause", description: "Pause.", args: { type: "object", properties: {} } };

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
      {AutomationUi({ slot: "page", page: "automation.automations", surface: "mobile" })}
    </PageRouteContext.Provider>,
  );
  return { ...host, route, saved };
}

const selects = () => screen.getAllByRole("combobox");

test("the page links to a new scene", () => {
  shell([]);
  expect(screen.getByText("New scene").getAttribute("href")).toBe("#/page/automation.automations/new");
});

test("an owner makes a scene: a name, a step from an operation's form and a wait, saved with consent", async () => {
  const host = shell(["new"]);
  expect(screen.getByRole("heading", { name: "New scene" })).toBeTruthy();
  expect(screen.getByText("No steps yet.")).toBeTruthy();
  expect(screen.getByText("Save").closest("button")!.disabled).toBe(true);

  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "  Movie night " } });
  fireEvent.click(screen.getByText("Add a step"));
  expect(await screen.findByRole("option", { name: "tapo.set_light" })).toBeTruthy();
  fireEvent.change(selects()[0]!, { target: { value: "tapo.set_light" } });
  expect(screen.getByText("Change a light.")).toBeTruthy();
  expect(screen.getByRole("option", { name: "Bulb (tapo.bulb)" })).toBeTruthy();

  fireEvent.click(screen.getByText("OK"));
  expect(screen.getByText("Check: entity")).toBeTruthy(); // required

  fireEvent.change(selects()[1]!, { target: { value: "tapo.bulb" } });
  fireEvent.change(selects()[2]!, { target: { value: "true" } });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "40" } });
  fireEvent.click(screen.getByText("OK"));
  expect(screen.getByText("tapo.set_light · Bulb · on · brightness 40")).toBeTruthy();

  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "30" } });
  fireEvent.click(screen.getByText("OK"));
  expect(screen.getByText("Wait 30 s")).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByText("Save")));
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
  fireEvent.click(screen.getByText("Add a step"));
  await screen.findByRole("option", { name: "lgtv.toast" });
  fireEvent.change(selects()[0]!, { target: { value: "lgtv.toast" } });
  expect(selects()[1]!.querySelectorAll("option")).toHaveLength(1); // only "—"
  fireEvent.change(screen.getAllByRole("textbox")[1]!, { target: { value: "hi" } }); // after the name
  fireEvent.click(screen.getByText("OK"));
  expect(screen.getByText("Check: entity")).toBeTruthy();
});

test("an owner edits a scene's steps from its view; a stopped entity and a missing operation stay", async () => {
  const host = shell(["automation", "movie_night"], [...lights, movieNight]);
  expect(await screen.findByText("tapo.set_light · tapo.lamp · brightness 10")).toBeTruthy();
  expect(screen.getByDisplayValue("Movie night")).toBeTruthy();

  fireEvent.click(screen.getByText("tapo.set_light · tapo.lamp · brightness 10"));
  await screen.findByRole("option", { name: "lgtv.toast" });
  expect((selects()[1] as HTMLSelectElement).value).toBe("tapo.lamp");
  expect(screen.getByLabelText("Move up").closest("button")!.disabled).toBe(true); // one form at a time
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "20" } });
  fireEvent.click(screen.getByText("OK"));
  expect(screen.getByText("tapo.set_light · tapo.lamp · brightness 20")).toBeTruthy();

  fireEvent.click(screen.getByText("notes.ping · connection library"));
  expect((selects()[0] as HTMLSelectElement).value).toBe("notes.ping");
  fireEvent.click(screen.getByText("OK"));

  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));
  fireEvent.click(screen.getAllByLabelText("Move up")[2]!); // the wait before the ping
  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));
  fireEvent.click(screen.getAllByLabelText("Remove")[3]!);
  expect(screen.getByText("Save first, then run it.")).toBeTruthy();
  expect(screen.getByText("Run now").closest("button")!.disabled).toBe(true);

  await act(async () => fireEvent.click(screen.getByText("Save")));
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
  fireEvent.click(await screen.findByText("spotify.pause · connection work"));
  await screen.findByRole("option", { name: "spotify.pause" });
  fireEvent.click(screen.getByText("OK"));
  fireEvent.change(screen.getByDisplayValue("Movie night"), { target: { value: "Pause" } });

  await act(async () => fireEvent.click(screen.getByText("Save")));
  expect(host.saved[0]![0]).toMatchObject({ name: "Pause", steps: [{ op: "spotify.pause", args: { connection: "work" } }] });
  expect(host.saved[0]![0]).not.toHaveProperty("enabled"); // the hub keeps it, as the switch left it
});
