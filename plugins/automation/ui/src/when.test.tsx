import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import { AUTOMATION } from "./automations";
import AutomationUi from "./index";
import type { SavedAutomation, TypeEvents } from "./types.gen";

const { view } = AutomationUi.pages[0]!;

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

// tapo.lamp's connection is stopped: it is not among the entities now.
const EVENING: SavedAutomation = {
  id: "evening",
  name: "Evening",
  enabled: true,
  triggers: [
    { kind: "sun", event: "sunset", offset: 0, days: [...WEEK] },
    { kind: "state", entity: "tapo.lamp", field: "on", was: null, to: true },
  ],
  conditions: [{ kind: "time", after: "17:00", before: null, days: [...WEEK] }],
  steps: [{ delay: 5 }],
};

const tv = entity(
  "lgtv.tv",
  ["lgtv.tv", "media.player"],
  { on: true, volume: 10 },
  { name: "TV" },
);
const forecast = entity(
  "weather.home",
  "weather.forecast",
  { rain_peak_mm: 2, daily: [{ precip_prob: 30 }, { precip_prob: 60 }] },
  { name: "Home" },
);
const button = entity("hue.hall", "hue.button", {}, { name: "Hall button" });
const evening = entity(
  "automation.evening",
  AUTOMATION,
  { triggers: 2, steps: 1, enabled: true },
  { name: "Evening" },
);

// A button's press and release, and what an interface type's entity emits.
const EVENTS: TypeEvents[] = [
  {
    type: "hue.button",
    events: [
      {
        id: "hue.pressed",
        schema: {
          type: "object",
          properties: {
            times: { type: "integer" },
            at: { type: "object", properties: { room: { type: "string" } } },
          },
        },
      },
      { id: "hue.released", schema: { type: "object", properties: {} } },
    ],
  },
  {
    type: "media.player",
    events: [
      {
        id: "media.ended",
        schema: { type: "object", properties: { item: { type: "string" } } },
      },
    ],
  },
];

function shell(path: string[], definition = EVENING) {
  const saved: [string, Record<string, unknown>, boolean][] = [];
  const host = fakeHost([tv, forecast, button, evening], {
    answer(target, op, args, confirmed) {
      if (op === "automation.save") {
        saved.push([target, args as Record<string, unknown>, confirmed]);
        return "automation.morning";
      }
      if (op === "automation.automation.definition") return definition;
      if (op === "automation.events") return EVENTS;
      return op === "automation.automation.runs" ||
        op === "automation.operations"
        ? []
        : null;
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

const saveButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
const add = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
/** Opens a Select and picks one of its options. */
async function choose(trigger: HTMLElement, option: string) {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
/** Adds a wait of the default length. */
async function addWait() {
  add("Add a wait");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "OK" }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
/** The paths the field input suggests, with what is there now. */
const suggested = () =>
  Object.fromEntries(
    screen
      .getAllByRole("option", { hidden: true })
      .flatMap((o) =>
        o.closest("datalist")
          ? [[(o as HTMLOptionElement).value, o.getAttribute("label")]]
          : [],
      ),
  );
const items = (name: string) => within(screen.getByRole("list", { name }));

test("an owner makes an automation with two triggers and a condition, switched off", async () => {
  const host = shell(["new", "automation"]);
  expect(screen.getByRole("heading", { name: "New automation" })).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Morning" },
  });

  fireEvent.change(screen.getByLabelText("Time"), {
    target: { value: "06:45" },
  });
  fireEvent.click(screen.getByLabelText("Sunday"));

  add("When something changes");
  await choose(screen.getByLabelText("Device"), "TV (lgtv.tv)");
  fireEvent.change(screen.getByLabelText("What"), { target: { value: "on" } });
  expect(suggested()).toEqual({ on: "true", volume: "10" });
  fireEvent.change(screen.getByLabelText("To (optional)"), {
    target: { value: "false" },
  });

  expect(screen.getByText("No conditions: it always runs.")).toBeTruthy();
  add("A device's state");
  expect(saveButton().disabled).toBe(true); // the condition names no device yet
  fireEvent.click(items("Only if").getByLabelText("Remove"));
  add("Day or night");
  fireEvent.click(screen.getByText("daytime"));

  await addWait();
  fireEvent.click(screen.getByLabelText("On"));

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved).toEqual([
    [
      "automation",
      {
        name: "Morning",
        triggers: [
          {
            kind: "time",
            at: "06:45",
            days: ["mon", "tue", "wed", "thu", "fri", "sat"],
          },
          {
            kind: "state",
            entity: "lgtv.tv",
            field: "on",
            was: null,
            to: false,
          },
        ],
        conditions: [{ kind: "sun", sun: "up" }],
        steps: [{ delay: 5 }],
        enabled: false,
      },
      true,
    ],
  ]);
  expect(host.route.navigate).toHaveBeenCalledWith(["automation", "morning"]);
});

test("an owner saves a trigger that rises above a number at a path into the value", async () => {
  const host = shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Wet" },
  });
  fireEvent.click(items("When").getByLabelText("Remove"));
  add("When something changes");
  await choose(screen.getByLabelText("Device"), "Home (weather.home)");
  expect(suggested()).toEqual({
    rain_peak_mm: "2",
    "daily.0.precip_prob": "30",
  }); // a list's first item
  fireEvent.change(screen.getByLabelText("What"), {
    target: { value: "daily.1.precip_prob" },
  });
  fireEvent.change(screen.getByLabelText("To (optional)"), {
    target: { value: "70" },
  });
  await choose(screen.getByLabelText("How"), "rises above");
  expect(screen.queryByLabelText("To (optional)")).toBeNull();
  fireEvent.change(screen.getByLabelText("Number"), { target: { value: "-" } });
  fireEvent.change(screen.getByLabelText("Number"), {
    target: { value: "50,5" },
  }); // a comma, as in Greek
  await addWait();

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![1]).toMatchObject({
    triggers: [
      {
        kind: "state",
        entity: "weather.home",
        field: "daily.1.precip_prob",
        above: 50.5,
      },
    ],
  });
  expect((host.saved[0]![1].triggers as object[])[0]).not.toHaveProperty("to");
});

test("a state trigger needs a device before it saves", async () => {
  shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Watch" },
  });
  await addWait();
  expect(saveButton().disabled).toBe(false);
  add("When something changes");
  expect(saveButton().disabled).toBe(true);
  await choose(screen.getByLabelText("Device"), "TV (lgtv.tv)");
  expect(saveButton().disabled).toBe(false);
});

test("an owner edits an automation's triggers and conditions from its view", async () => {
  const host = shell(["automation", "evening"]);
  expect(
    await screen.findByText(
      "Every day at sunset or when tapo.lamp · on changes to true, only if after 17:00",
    ),
  ).toBeTruthy();
  expect(screen.getByLabelText("Device").textContent).toBe("tapo.lamp"); // stopped, kept

  fireEvent.change(screen.getByLabelText("Minutes before (−) or after (+)"), {
    target: { value: "-20" },
  });
  fireEvent.click(screen.getByText("Sunrise"));
  fireEvent.click(items("When").getAllByLabelText("Remove")[1]!);
  fireEvent.change(screen.getByLabelText("Before"), {
    target: { value: "23:00" },
  });
  add("A device's state");
  await choose(screen.getByLabelText("Device"), "TV (lgtv.tv)");
  fireEvent.change(screen.getByLabelText("What"), {
    target: { value: "volume" },
  });
  await choose(screen.getByLabelText("Compare"), "above");
  fireEvent.change(screen.getByLabelText("Value"), { target: { value: "20" } });
  expect(screen.getByText("Save first, then run it.")).toBeTruthy();

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved).toEqual([
    [
      "automation",
      {
        name: "Evening",
        triggers: [
          { kind: "sun", event: "sunrise", offset: -20, days: [...WEEK] },
        ],
        conditions: [
          { kind: "time", after: "17:00", before: "23:00", days: [...WEEK] },
          {
            kind: "state",
            entity: "lgtv.tv",
            field: "volume",
            op: "above",
            value: 20,
          },
        ],
        steps: [{ delay: 5 }],
        automation: "automation.evening",
      },
      true,
    ],
  ]);
});

test("without triggers it is a scene: its conditions go, and it saves without them", async () => {
  const host = shell(["automation", "evening"]);
  await screen.findByText(/only if after 17:00/);
  fireEvent.click(items("When").getAllByLabelText("Remove")[0]!);
  fireEvent.click(items("When").getAllByLabelText("Remove")[0]!);
  expect(
    screen.getByText("No triggers: it runs only when asked, like a scene."),
  ).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Only if" })).toBeNull();

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![1]).toMatchObject({ triggers: [], conditions: [] });
});

test("a cleared value cannot be saved, and removing a condition leaves the next one's value shown", async () => {
  shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Loud" },
  });
  await addWait();
  for (const value of ["10", "30"]) {
    add("A device's state");
    const last = <T,>(all: T[]) => all[all.length - 1]!;
    await choose(last(screen.getAllByLabelText("Device")), "TV (lgtv.tv)");
    fireEvent.change(last(screen.getAllByLabelText("What")), {
      target: { value: "volume" },
    });
    fireEvent.change(last(screen.getAllByLabelText("Value")), {
      target: { value },
    });
  }
  expect(saveButton().disabled).toBe(false);

  fireEvent.change(screen.getAllByLabelText("Value")[1]!, {
    target: { value: "" },
  });
  expect(saveButton().disabled).toBe(true);
  fireEvent.change(screen.getAllByLabelText("Value")[1]!, {
    target: { value: "30" },
  });

  fireEvent.click(items("Only if").getAllByLabelText("Remove")[0]!);
  expect((screen.getByLabelText("Value") as HTMLInputElement).value).toBe("30");
});

test("a new scene has no triggers to set", () => {
  shell(["new"]);
  expect(screen.getByRole("heading", { name: "New scene" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "When" })).toBeNull();
});

test("a stored value that reads differently as typed (007) shows as stored", async () => {
  const odd: SavedAutomation = {
    ...EVENING,
    conditions: [
      {
        kind: "state",
        entity: "lgtv.tv",
        field: "volume",
        op: "is",
        value: "007",
      },
    ],
  };
  shell(["automation", "evening"], odd);
  expect(await screen.findByDisplayValue("007")).toBeTruthy();
});

test("an owner saves an event trigger: an entity that emits events, one of its events and the fields it must have", async () => {
  const host = shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), {
    target: { value: "Hall" },
  });
  fireEvent.click(items("When").getByLabelText("Remove"));
  await addWait();
  add("When something happens");
  expect(saveButton().disabled).toBe(true); // no entity yet

  fireEvent.keyDown(screen.getByLabelText("Device"), { key: "Enter" });
  expect(
    (await screen.findAllByRole("option")).map((o) => o.textContent),
  ).toEqual(["Hall button (hue.hall)", "TV (lgtv.tv)"]);
  fireEvent.click(
    screen.getByRole("option", { name: "Hall button (hue.hall)" }),
  );
  await choose(screen.getByLabelText("Event"), "hue.pressed");
  expect(saveButton().disabled).toBe(false);
  expect(screen.getByText("Any of these events.")).toBeTruthy();

  add("Add a field");
  expect(screen.getByLabelText("What").textContent).toBe("times");
  expect(saveButton().disabled).toBe(true); // the value is empty
  fireEvent.change(screen.getByLabelText("Value"), { target: { value: "2" } });
  add("Add a field");
  expect(screen.queryByRole("button", { name: "Add a field" })).toBeNull(); // no field is left
  await choose(screen.getAllByLabelText("What")[1]!, "at.room");
  expect(screen.getAllByLabelText("What")[1]!.textContent).toBe("at.room");
  fireEvent.change(screen.getAllByLabelText("Value")[1]!, {
    target: { value: "hall" },
  });

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![1]).toMatchObject({
    triggers: [
      {
        kind: "event",
        entity: "hue.hall",
        event: "hue.pressed",
        match: { times: 2, "at.room": "hall" },
      },
    ],
  });
});

test("an event trigger's stored entity and event stay while its connection is stopped", async () => {
  const pressed: SavedAutomation = {
    ...EVENING,
    triggers: [
      {
        kind: "event",
        entity: "hue.gone",
        event: "hue.pressed",
        match: { times: 2 },
      },
    ],
    conditions: [],
  };
  const host = shell(["automation", "evening"], pressed);
  expect(
    await screen.findByText("When hue.gone sends hue.pressed with times 2"),
  ).toBeTruthy();
  expect(screen.getByLabelText("Device").textContent).toBe("hue.gone");
  expect(screen.getByLabelText("Event").textContent).toBe("hue.pressed");
  expect(screen.getByDisplayValue("2")).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue("Evening"), {
    target: { value: "Pressed" },
  });

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![1]).toMatchObject({
    triggers: [
      {
        kind: "event",
        entity: "hue.gone",
        event: "hue.pressed",
        match: { times: 2 },
      },
    ],
  });
});
