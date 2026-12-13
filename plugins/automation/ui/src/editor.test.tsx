import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  CallFailed,
  PageRouteContext,
  type IssueOut,
  type PageRoute,
} from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import { AUTOMATION } from "./automations";
import AutomationUi from "./index";
import type {
  FormNode,
  FormSpec,
  SavedAutomation,
  Slot,
  StepOperation,
} from "./types.gen";

const { view } = AutomationUi.pages[0]!;

const slot = (
  name: string,
  label: string,
  node: FormNode,
  defaultValue?: null,
): Slot => ({
  name,
  node: { ...node, label },
  required: defaultValue === undefined,
  default: defaultValue === undefined ? null : { value: defaultValue },
  group: null,
  placeholder: null,
});
const form = (...fields: Slot[]): FormSpec => ({
  root: { kind: "object", label: null, help: null, nullable: false, fields },
  defs: {},
});

const SET_LIGHT: StepOperation = {
  id: "tapo.light.set",
  description: "Change a light.",
  targets: ["tapo.strip", "tapo.bulb"],
  form: form(
    slot(
      "on",
      "On",
      { kind: "boolean", label: null, help: null, nullable: true },
      null,
    ),
    slot(
      "brightness",
      "Brightness",
      {
        kind: "number",
        integer: true,
        label: null,
        help: null,
        nullable: true,
        minimum: 1,
        maximum: 100,
        exclusive_minimum: null,
        exclusive_maximum: null,
        multiple_of: null,
        unit: "%",
      },
      null,
    ),
  ),
};
const TOAST: StepOperation = {
  id: "lgtv.tv.toast",
  description: "Show a message on the TV.",
  targets: [], // no TV runs yet
  form: form(
    slot("message", "Message", {
      kind: "text",
      format: "plain",
      label: null,
      help: null,
      nullable: false,
      min_length: null,
      max_length: null,
      pattern: null,
      suggest: null,
    }),
  ),
};
const choice = (values: string[]): FormNode => ({
  kind: "choice",
  label: null,
  help: null,
  nullable: false,
  options: values.map((v) => ({ value: v, label: v })),
});
// An argument that names an entity, which the hub gives as a choice.
const REMIND: StepOperation = {
  id: "notes.note.remind",
  description: "Remind about a scene.",
  targets: ["notes.diary"],
  form: form(slot("scene", "Scene", choice(["automation.movie_night"]))),
};
// One connection serves it.
const PAUSE: StepOperation = {
  id: "spotify.pause",
  description: "Pause.",
  targets: ["spotify"],
  names: { spotify: "Spotify" },
  form: form(),
};

// tapo.lamp's connection is stopped: no operation targets it. notes.ping is not offered now.
const MOVIE: SavedAutomation = {
  id: "movie_night",
  name: "Movie night",
  enabled: true,
  triggers: [],
  conditions: [],
  steps: [
    { target: "tapo.lamp", op: "tapo.light.set", args: { brightness: 10 } },
    { target: "library", op: "notes.ping", args: {} },
  ],
};

const lights = [
  entity("tapo.strip", "tapo.light", { on: true }, { name: "Strip" }),
  entity("tapo.bulb", "tapo.light", { on: false }, { name: "Bulb" }),
];
const movieNight = entity(
  "automation.movie_night",
  AUTOMATION,
  { triggers: 0, steps: 2, enabled: true },
  { name: "Movie night" },
);

function shell(
  path: string[],
  entities = lights,
  refusal: IssueOut[] = [],
  definition = MOVIE,
) {
  const saved: [string, object, boolean][] = [];
  const host = fakeHost(entities, {
    answer(target, op, args, confirmed) {
      if (op === "automation.save") {
        if (refusal.length)
          throw new CallFailed({
            code: "invalid_arguments",
            message: "step 1: refused",
            issues: refusal,
          });
        saved.push([target, args, confirmed]);
        return "automation.movie_night";
      }
      if (op === "automation.operations")
        return [SET_LIGHT, TOAST, PAUSE, REMIND];
      if (op === "automation.events") return [];
      if (op === "automation.automation.definition") return definition;
      return op === "automation.automation.runs" ? [] : null;
    },
  });
  const route: PageRoute = {
    path,
    href: (to) => `#/page/automation.automations/${to.join("/")}`,
    navigate: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  };
  render(
    <PageRouteContext.Provider value={route}>
      {view({ connection: "automation" })}
    </PageRouteContext.Provider>,
  );
  return { ...host, route, saved };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
async function choose(trigger: HTMLElement, option: string) {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
async function options(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: "Enter" });
  const names = (await screen.findAllByRole("option")).map(
    (o) => o.textContent,
  );
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  return names;
}
function pick(field: string, option: string) {
  fireEvent.click(
    within(dialog().getByRole("radiogroup", { name: field })).getByRole(
      "radio",
      { name: option },
    ),
  );
}
async function ok() {
  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

test("the page opens a new scene", () => {
  const host = shell([]);
  fireEvent.click(button("New scene"));
  expect(host.route.navigate).toHaveBeenCalledWith(["new"]);
});

test("a disabled Save says what the automation still needs", () => {
  shell(["new"]);
  const save = button("Save");
  expect(save).toHaveProperty("disabled", true);
  const why = document.getElementById(save.getAttribute("aria-describedby")!);
  expect(why?.textContent).toBe("Give it a name. Add a step.");
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Movie night" },
  });
  expect(why?.isConnected && why.textContent).toBe("Add a step.");
});

test("an owner makes a scene: a name, a step on a target from an operation's form and a wait, saved with consent", async () => {
  const host = shell(["new"]);
  expect(screen.getByRole("heading", { name: "New scene" })).toBeTruthy();
  expect(screen.getByText("No steps yet.")).toBeTruthy();
  expect(button("Save")).toHaveProperty("disabled", true);

  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "  Movie night " },
  });
  fireEvent.click(button("Add a step"));
  const stepDialog = screen.getByRole("dialog");
  await choose(dialog().getByLabelText("Action"), "Show a message on the TV");
  await choose(dialog().getByLabelText("Action"), "Change a light");
  expect(dialog().getByText("Change a light.")).toBeTruthy();
  // The dialog stays as its form is swapped, and the action keeps the focus.
  expect(screen.getByRole("dialog")).toBe(stepDialog);
  await waitFor(() =>
    expect(document.activeElement).toBe(dialog().getByLabelText("Action")),
  );
  expect(await options(dialog().getByLabelText("Acts on"))).toEqual([
    "Strip",
    "Bulb",
  ]);

  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  expect(await dialog().findByText("Choose what it acts on.")).toBeTruthy();

  await choose(dialog().getByLabelText("Acts on"), "Bulb");
  expect(dialog().queryByText("Choose what it acts on.")).toBeNull();
  pick("On", "On");
  fireEvent.change(dialog().getByLabelText("Brightness"), {
    target: { value: "40" },
  });
  await ok();
  expect(
    screen.getByText("1. Change a light · Bulb · on · brightness 40"),
  ).toBeTruthy();

  fireEvent.click(button("Add a wait"));
  fireEvent.change(dialog().getByLabelText("Seconds"), {
    target: { value: "30" },
  });
  await ok();
  expect(screen.getByText("2. Wait 30 s")).toBeTruthy();

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved).toEqual([
    [
      "automation",
      {
        name: "Movie night",
        triggers: [],
        conditions: [],
        steps: [
          {
            target: "tapo.bulb",
            op: "tapo.light.set",
            args: { on: true, brightness: 40 },
          },
          { delay: 30 },
        ],
      },
      true,
    ],
  ]);
  expect(host.notices).toEqual(["Saved."]);
  expect(host.route.navigate).toHaveBeenCalledWith([
    "automation",
    "movie_night",
  ]);
});

test("an operation with nothing to act on yet cannot make a step", async () => {
  shell(["new"]);
  fireEvent.click(button("Add a step"));
  await choose(dialog().getByLabelText("Action"), "Show a message on the TV");
  fireEvent.change(dialog().getByLabelText(/Message/), {
    target: { value: "hi" },
  });
  fireEvent.click(dialog().getByRole("button", { name: "OK" }));
  expect(
    await dialog().findByText("Nothing runs that it can act on now."),
  ).toBeTruthy();
  expect(screen.getByText("No steps yet.")).toBeTruthy();
});

test("an owner edits a scene's steps from its view; a stopped target and a missing operation stay", async () => {
  const host = shell(["automation", "movie_night"], [...lights, movieNight]);
  expect(
    await screen.findByText(
      "1. Change a light · Unknown device · brightness 10",
    ),
  ).toBeTruthy();
  expect(screen.getByDisplayValue("Movie night")).toBeTruthy();

  fireEvent.click(screen.getAllByLabelText("Change")[0]!);
  expect(dialog().getByLabelText("Action").textContent).toBe("Change a light");
  expect(dialog().getByLabelText("Acts on").textContent).toBe("Unknown device");
  expect(await options(dialog().getByLabelText("Acts on"))).toEqual([
    "Unknown device",
    "Strip",
    "Bulb",
  ]);
  fireEvent.change(dialog().getByLabelText("Brightness"), {
    target: { value: "20" },
  });
  await ok();
  expect(
    screen.getByText("1. Change a light · Unknown device · brightness 20"),
  ).toBeTruthy();

  fireEvent.click(screen.getAllByLabelText("Change")[1]!);
  expect(dialog().getByLabelText("Action").textContent).toBe("Ping");
  expect(dialog().getByLabelText("Acts on").textContent).toBe("Unknown device");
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
      "automation",
      {
        name: "Movie night",
        triggers: [],
        conditions: [],
        steps: [
          {
            target: "tapo.lamp",
            op: "tapo.light.set",
            args: { brightness: 20 },
          },
          { delay: 5 },
          { target: "library", op: "notes.ping", args: {} },
        ],
        automation: "automation.movie_night",
      },
      true,
    ],
  ]);
  expect(screen.queryByText("Save first, then run it.")).toBeNull();
  expect(host.route.navigate).not.toHaveBeenCalled();
});

test("a step's title leaves out a media item's id and quotes a search", async () => {
  const media: SavedAutomation = {
    ...MOVIE,
    steps: [
      {
        target: "spotify.pc",
        op: "media.player.play",
        args: { item: "spotify.library:abc", resume: true },
      },
      {
        target: "jellyfin.library",
        op: "media.library.search",
        args: { query: "bbc.com" },
      },
    ],
  };
  shell(["automation", "movie_night"], [...lights, movieNight], [], media);
  await screen.findByText("1. Play · Unknown device · resume");
  expect(
    screen.getByText("2. Search · Unknown device · “bbc.com”"),
  ).toBeTruthy();
});

test("an action with one target takes it, and an edit leaves `enabled` to the hub", async () => {
  const host = shell(["automation", "movie_night"], [...lights, movieNight]);
  await screen.findByText("1. Change a light · Unknown device · brightness 10");
  fireEvent.click(button("Add a step"));
  await choose(dialog().getByLabelText("Action"), "Pause");
  expect(dialog().getByLabelText("Acts on").textContent).toBe("Spotify");
  await ok();
  expect(screen.getByText("3. Pause · Spotify")).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue("Movie night"), {
    target: { value: "Pause" },
  });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved[0]![1]).toMatchObject({
    name: "Pause",
    steps: [{}, {}, { target: "spotify", op: "spotify.pause", args: {} }],
  });
  expect(host.saved[0]![1]).not.toHaveProperty("enabled"); // the hub keeps it, as the switch left it
});

test("a step's argument that automation.save refuses opens that step with the issue on its field", async () => {
  const bright = {
    loc: ["steps", 0, "args", "brightness"],
    type: "less_than_equal",
    message: "Input should be less than or equal to 50",
    ctx: { le: 50 },
  };
  const elsewhere = {
    loc: ["name"],
    type: "string_too_long",
    message: "String should have at most 60 characters",
    ctx: { max_length: 60 },
  };
  const host = shell(
    ["automation", "movie_night"],
    [...lights, movieNight],
    [elsewhere, bright],
  );
  await screen.findByText("1. Change a light · Unknown device · brightness 10");
  fireEvent.change(screen.getByDisplayValue("Movie night"), {
    target: { value: "Film" },
  });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.notices).toEqual(["CallFailed: step 1: refused"]);
  expect(dialog().getByLabelText("Action").textContent).toBe("Change a light");
  const brightness = dialog().getByLabelText("Brightness");
  expect(dialog().getByText("At most 50")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(brightness));

  fireEvent.change(brightness, { target: { value: "40" } });
  expect(dialog().queryByText("At most 50")).toBeNull();
  await ok();
  expect(
    screen.getByText("1. Change a light · Unknown device · brightness 40"),
  ).toBeTruthy();
});

test("an entity choice names its options, and a stored one they lack stays first and checked", async () => {
  const reminder: SavedAutomation = {
    ...MOVIE,
    steps: [
      {
        target: "notes.diary",
        op: "notes.note.remind",
        args: { scene: "automation.gone" },
      },
    ],
  };
  const host = shell(
    ["automation", "movie_night"],
    [...lights, movieNight],
    [],
    reminder,
  );
  await screen.findByText(
    "1. Remind about a scene · Unknown device · Unknown device",
  );
  fireEvent.click(screen.getByLabelText("Change"));
  const scene = within(dialog().getByRole("radiogroup", { name: "Scene" }));
  expect(scene.getAllByRole("radio").map((r) => r.textContent)).toEqual([
    "Unknown device",
    "Movie night",
  ]);
  expect(
    scene
      .getByRole("radio", { name: "Unknown device" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  await ok();
  fireEvent.change(screen.getByDisplayValue("Movie night"), {
    target: { value: "Remind" },
  });

  await act(async () => fireEvent.click(button("Save")));
  expect(host.saved[0]![1]).toMatchObject({
    steps: [
      {
        target: "notes.diary",
        op: "notes.note.remind",
        args: { scene: "automation.gone" },
      },
    ],
  });
});
