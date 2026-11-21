import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import AutomationUi from "./index";
import type { SavedAutomation } from "./types.gen";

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

const tv = entity("lgtv.tv", "tv", { on: true, volume: 10 }, { name: "TV" });
const forecast = entity("weather.home", "weather", { rain_peak_mm: 2, daily: [{ precip_prob: 30 }, { precip_prob: 60 }] }, { name: "Home" });
const evening = entity("automation.evening", "automation", { triggers: 2, steps: 1, enabled: true }, {
  name: "Evening",
  plugin: "automation",
});

function shell(path: string[], definition = EVENING) {
  const saved: [Record<string, unknown>, boolean][] = [];
  const host = fakeHost([tv, forecast, evening], {
    answer(op, args, confirmed) {
      if (op === "automation.save") {
        saved.push([args, confirmed]);
        return { saved: "automation.morning" };
      }
      if (op === "automation.definition") return definition;
      return op === "automation.runs" || op === "automation.operations" ? [] : null;
    },
  });
  const route: PageRoute = { path, href: (to) => `#/page/automation.automations/${to.join("/")}`, navigate: vi.fn() };
  render(
    <PageRouteContext.Provider value={route}>
      {AutomationUi.page!({ page: "automation.automations", surface: "mobile" })}
    </PageRouteContext.Provider>,
  );
  return { ...host, route, saved };
}

const saveButton = () => screen.getByText("Save").closest("button")!;
/** The paths the field input suggests, with what is there now. */
const suggested = () =>
  Object.fromEntries(
    screen.getAllByRole("option", { hidden: true }).flatMap((o) => (o.closest("datalist") ? [[(o as HTMLOptionElement).value, o.getAttribute("label")]] : [])),
  );
const items = (name: string) => within(screen.getByRole("list", { name }));

test("an owner makes an automation with two triggers and a condition, switched off", async () => {
  const host = shell(["new", "automation"]);
  expect(screen.getByRole("heading", { name: "New automation" })).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "Morning" } });

  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "06:45" } });
  fireEvent.click(screen.getByLabelText("Sunday"));

  fireEvent.click(screen.getByText("+ When something changes"));
  fireEvent.change(screen.getByLabelText("Device"), { target: { value: "lgtv.tv" } });
  fireEvent.change(screen.getByLabelText("What"), { target: { value: "on" } });
  expect(suggested()).toEqual({ on: "true", volume: "10" });
  fireEvent.change(screen.getByLabelText("To (optional)"), { target: { value: "false" } });

  expect(screen.getByText("No conditions: it always runs.")).toBeTruthy();
  fireEvent.click(screen.getByText("+ A device's state"));
  expect(saveButton().disabled).toBe(true); // the condition names no device yet
  fireEvent.click(items("Only if").getByLabelText("Remove"));
  fireEvent.click(screen.getByText("+ Day or night"));
  fireEvent.click(screen.getByText("daytime"));

  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));
  fireEvent.click(screen.getByLabelText("On"));

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved).toEqual([
    [
      {
        name: "Morning",
        triggers: [
          { kind: "time", at: "06:45", days: ["mon", "tue", "wed", "thu", "fri", "sat"] },
          { kind: "state", entity: "lgtv.tv", field: "on", was: null, to: false },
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
  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "Wet" } });
  fireEvent.click(items("When").getByLabelText("Remove"));
  fireEvent.click(screen.getByText("+ When something changes"));
  fireEvent.change(screen.getByLabelText("Device"), { target: { value: "weather.home" } });
  expect(suggested()).toEqual({ rain_peak_mm: "2", "daily.0.precip_prob": "30" }); // a list's first item
  fireEvent.change(screen.getByLabelText("What"), { target: { value: "daily.1.precip_prob" } });
  fireEvent.change(screen.getByLabelText("To (optional)"), { target: { value: "70" } });
  fireEvent.change(screen.getByLabelText("How"), { target: { value: "above" } });
  expect(screen.queryByLabelText("To (optional)")).toBeNull();
  fireEvent.change(screen.getByLabelText("Number"), { target: { value: "-" } });
  fireEvent.change(screen.getByLabelText("Number"), { target: { value: "50" } });
  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![0]).toMatchObject({
    triggers: [{ kind: "state", entity: "weather.home", field: "daily.1.precip_prob", above: 50 }],
  });
  expect((host.saved[0]![0].triggers as object[])[0]).not.toHaveProperty("to");
});

test("a state trigger needs a device before it saves", () => {
  shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "Watch" } });
  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));
  expect(saveButton().disabled).toBe(false);
  fireEvent.click(screen.getByText("+ When something changes"));
  expect(saveButton().disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Device"), { target: { value: "lgtv.tv" } });
  expect(saveButton().disabled).toBe(false);
});

test("an owner edits an automation's triggers and conditions from its view", async () => {
  const host = shell(["automation", "evening"]);
  expect(await screen.findByText("Every day at sunset or when tapo.lamp · on changes to true, only if after 17:00")).toBeTruthy();
  expect((screen.getByLabelText("Device") as HTMLSelectElement).value).toBe("tapo.lamp"); // stopped, kept

  fireEvent.change(screen.getByLabelText("Minutes before (−) or after (+)"), { target: { value: "-20" } });
  fireEvent.click(screen.getByText("Sunrise"));
  fireEvent.click(items("When").getAllByLabelText("Remove")[1]!);
  fireEvent.change(screen.getByLabelText("Before"), { target: { value: "23:00" } });
  fireEvent.click(screen.getByText("+ A device's state"));
  fireEvent.change(screen.getByLabelText("Device"), { target: { value: "lgtv.tv" } });
  fireEvent.change(screen.getByLabelText("What"), { target: { value: "volume" } });
  fireEvent.change(screen.getByLabelText("Compare"), { target: { value: "above" } });
  fireEvent.change(screen.getByLabelText("Value"), { target: { value: "20" } });
  expect(screen.getByText("Save first, then run it.")).toBeTruthy();

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved).toEqual([
    [
      {
        name: "Evening",
        triggers: [{ kind: "sun", event: "sunrise", offset: -20, days: [...WEEK] }],
        conditions: [
          { kind: "time", after: "17:00", before: "23:00", days: [...WEEK] },
          { kind: "state", entity: "lgtv.tv", field: "volume", op: "above", value: 20 },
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
  expect(screen.getByText("No triggers: it runs only when asked, like a scene.")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Only if" })).toBeNull();

  await act(async () => fireEvent.click(saveButton()));
  expect(host.saved[0]![0]).toMatchObject({ triggers: [], conditions: [] });
});

test("a cleared value cannot be saved, and removing a condition leaves the next one's value shown", () => {
  shell(["new", "automation"]);
  fireEvent.change(screen.getByPlaceholderText("Movie night"), { target: { value: "Loud" } });
  fireEvent.click(screen.getByText("Add a wait"));
  fireEvent.click(screen.getByText("OK"));
  for (const value of ["10", "30"]) {
    fireEvent.click(screen.getByText("+ A device's state"));
    const last = <T,>(all: T[]) => all[all.length - 1]!;
    fireEvent.change(last(screen.getAllByLabelText("Device")), { target: { value: "lgtv.tv" } });
    fireEvent.change(last(screen.getAllByLabelText("What")), { target: { value: "volume" } });
    fireEvent.change(last(screen.getAllByLabelText("Value")), { target: { value } });
  }
  expect(saveButton().disabled).toBe(false);

  fireEvent.change(screen.getAllByLabelText("Value")[1]!, { target: { value: "" } });
  expect(saveButton().disabled).toBe(true);
  fireEvent.change(screen.getAllByLabelText("Value")[1]!, { target: { value: "30" } });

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
    conditions: [{ kind: "state", entity: "lgtv.tv", field: "volume", op: "is", value: "007" }],
  };
  shell(["automation", "evening"], odd);
  expect(await screen.findByDisplayValue("007")).toBeTruthy();
});
