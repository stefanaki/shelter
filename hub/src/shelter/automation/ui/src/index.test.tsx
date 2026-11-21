import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { Card, entity, fakeHost, type FakeHostOptions } from "@shelter/sdk/testing";
import { expect, test, vi } from "vitest";
import AutomationUi from "./index";
import type { Run, SavedAutomation } from "./types.gen";

const scene = (value: Record<string, unknown> = {}) =>
  entity("automation.movie_night", "automation", { triggers: 0, steps: 3, enabled: true, ...value }, {
    name: "Movie night",
    plugin: "automation",
    guests: true,
  });
const morning = (value: Record<string, unknown> = {}) =>
  entity(
    "automation.morning",
    "automation",
    { triggers: 1, steps: 2, enabled: true, summary: "weekdays at 07:30: tapo.set_light", ...value },
    { name: "Morning", plugin: "automation" },
  );

const MOVIE: SavedAutomation = {
  id: "movie_night",
  name: "Movie night",
  enabled: true,
  triggers: [],
  conditions: [],
  steps: [{ op: "tapo.set_light", args: { entity: "tapo.strip", brightness: 10 } }],
};

const RUN: Run = {
  id: "r1",
  automation: "automation.morning",
  name: "Morning",
  cause: "by hand",
  started_at: Date.now() / 1000 - 60,
  duration: 1,
  outcome: "partial",
  steps: [
    { op: "tapo.set_light", args: { entity: "tapo.lamp", on: true }, ok: true, duration: 0.1 },
    { op: "lgtv.toast", args: { entity: "lgtv.tv", message: "hi" }, ok: false, error: "lgtv.tv is not running", duration: 0 },
  ],
};

function page(path: string[], hostOpts: FakeHostOptions = {}, entities = [scene(), morning()]) {
  const host = fakeHost(entities, hostOpts);
  const route: PageRoute = { path, href: (to) => `#/page/automation.automations/${to.join("/")}`, navigate: vi.fn() };
  render(
    <PageRouteContext.Provider value={route}>
      {AutomationUi.page!({ page: "automation.automations", surface: "mobile" })}
    </PageRouteContext.Provider>,
  );
  return { ...host, route };
}

test("a guest runs a scene from its card on home, which says it runs until it is done", async () => {
  const host = fakeHost([scene()], { role: "guest" });
  render(<Card ui={AutomationUi} id="automation.movie_night" />);
  expect(screen.getByText("3 steps")).toBeTruthy();
  fireEvent.click(screen.getByText("Run"));
  expect(host.calls[0]).toMatchObject({
    action: "automation.run",
    args: { automation: "automation.movie_night" },
    confirmed: false,
  });
  expect(screen.getByText("Running…")).toBeTruthy();
  await act(async () => host.calls[0]!.resolve());
  expect(screen.queryByText("Running…")).toBeNull();
});

test("a scene's card says how its last run went", () => {
  fakeHost([scene({ last_run: Date.now() / 1000 - 120, last_outcome: "partial", last_error: "lgtv.tv is not running" })]);
  render(<Card ui={AutomationUi} id="automation.movie_night" />);
  expect(screen.getByText("Some steps failed: lgtv.tv is not running")).toBeTruthy();
});

test("an automation's card says whether it is on and when it runs, and switches it", async () => {
  const host = fakeHost([morning()], { answer: () => new Promise(() => undefined) }); // the definition never comes
  render(<Card ui={AutomationUi} id="automation.morning" />);
  expect(screen.getByText("On")).toBeTruthy();
  expect(screen.getByText("weekdays at 07:30: tapo.set_light")).toBeTruthy();
  expect(screen.getByText("never ran")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("switch", { name: "On" })));
  expect(screen.getByText("Off")).toBeTruthy(); // shown at once
  expect(host.entity("automation.morning").state?.value?.enabled).toBe(false);
  expect(AutomationUi.page!({ page: "automation.other", surface: "mobile" })).toBeNull();
});

test("a guest shown an automation sees whether it is on, not its switch", () => {
  const host = fakeHost([morning()], { role: "guest" });
  render(<Card ui={AutomationUi} id="automation.morning" />);
  expect(screen.getByText("On")).toBeTruthy();
  expect(screen.getByText("weekdays at 07:30: tapo.set_light")).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(host.calls).toEqual([]); // no definition asked for
});

test("the page lists scenes and automations; an owner runs one and switches another", async () => {
  const host = page([]);
  const sent = (action: string) => host.calls.filter((c) => c.action === action);
  expect(screen.getByText("Movie night")).toBeTruthy();
  expect(screen.getByText("weekdays at 07:30: tapo.set_light")).toBeTruthy(); // the hub's, until the definition comes
  expect(screen.getByRole("link", { name: /^Morning/ }).getAttribute("href")).toBe("#/page/automation.automations/automation/morning");
  expect(sent("automation.definition").map((c) => c.args)).toEqual([{ automation: "automation.morning" }]);

  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  expect(sent("automation.run")[0]).toMatchObject({ args: { automation: "automation.movie_night" } });

  fireEvent.click(screen.getByLabelText("On"));
  expect(sent("automation.enable")[0]).toMatchObject({
    args: { automation: "automation.morning", enabled: false },
  });
  expect(host.entity("automation.morning").state?.value?.enabled).toBe(false); // shown at once
});

test("the page describes each automation in the UI language from its definition", async () => {
  const MORNING: SavedAutomation = {
    id: "morning",
    name: "Morning",
    triggers: [
      { kind: "time", at: "07:30", days: ["mon", "tue", "wed", "thu", "fri"] },
      { kind: "sun", event: "sunrise", offset: -15, days: ["sat", "sun"] },
    ],
    conditions: [{ kind: "sun", sun: "down" }],
    steps: [{ op: "tapo.set_light", args: { entity: "tapo.strip", on: true } }],
  };
  const host = page([], { locale: "el", answer: (op) => (op === "automation.definition" ? MORNING : null) });
  expect(
    await screen.findByText("Καθημερινές στις 07:30 ή σαββατοκύριακα, 15 λεπτά πριν την ανατολή, μόνο αν νύχτα"),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Νέος αυτοματισμός" }));
  expect(host.route.navigate).toHaveBeenCalledWith(["new", "automation"]);
});

test("an empty page says what scenes and automations are", () => {
  page([], {}, []);
  expect(screen.getByText(/No scenes yet/)).toBeTruthy();
  expect(screen.getByText(/No automations yet/)).toBeTruthy();
});

test("an automation's view shows its runs with the steps that failed, and loads them again after a run", async () => {
  const asked: Record<string, unknown>[] = [];
  const ran: Record<string, unknown>[] = [];
  const host = page(["automation", "morning"], {
    answer(op, args) {
      if (op === "automation.run") ran.push(args);
      if (op === "automation.runs") asked.push(args);
      return op === "automation.runs" ? [RUN] : op === "automation.definition" ? MOVIE : null;
    },
  });
  expect(screen.getByRole("heading", { name: "Morning" })).toBeTruthy();
  expect(await screen.findByText(/Some steps failed/)).toBeTruthy();
  expect(screen.getByText("by hand")).toBeTruthy();
  expect(screen.getByText("lgtv.toast · lgtv.tv · message hi: lgtv.tv is not running")).toBeTruthy();
  expect(asked).toEqual([{ automation: "automation.morning", limit: 10 }]);

  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  expect(ran).toEqual([{ automation: "automation.morning" }]);
  await act(async () => host.setValue("automation.morning", { ...host.entity("automation.morning").state!.value, last_run: 5 }));
  expect(asked).toHaveLength(2);
});

test("a scene that never ran says so", async () => {
  page(["automation", "movie_night"], { answer: (op) => (op === "automation.definition" ? MOVIE : []) });
  expect(await screen.findByText("It hasn't run yet.")).toBeTruthy();
  expect(screen.queryByLabelText("On")).toBeNull(); // a scene has no triggers to switch
});

test.each([
  ["morning", "Morning"],
  ["movie_night", "Movie night"],
])("deleting %s asks the person first, then calls with their consent and goes back", async (local, name) => {
  const deleted: [Record<string, unknown>, boolean][] = [];
  const host = page(["automation", local], {
    answer(op, args, confirmed) {
      if (op === "automation.delete") deleted.push([args, confirmed]);
      return op === "automation.definition" ? MOVIE : op === "automation.runs" ? [] : null;
    },
  });

  const ask = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    return within(await screen.findByRole("alertdialog", { name: `Delete ${name}?` }));
  };
  fireEvent.click((await ask()).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(deleted).toEqual([]);

  const confirm = (await ask()).getByRole("button", { name: "Delete" });
  await act(async () => fireEvent.click(confirm));
  expect(deleted).toEqual([[{ automation: `automation.${local}` }, true]]);
  expect(host.route.navigate).toHaveBeenCalledWith([]);
});

test("a deleted automation's view says it is gone", () => {
  page(["automation", "gone"]);
  expect(screen.getByText("Not found. It may have been deleted.")).toBeTruthy();
});
