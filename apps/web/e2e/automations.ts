// The automation plugin's fixtures (the hub's `automations` option): a scene and an automation
// with triggers, their definitions, a run, and the one action a step may use.
import type { JsonValue } from "../../../packages/ui/src/wire.gen";
import type {
  FormNode,
  Run,
  SavedAutomation,
  Slot,
  StepOperation,
} from "../src/core/automation.gen";
import { NOW } from "./admin";
import { fixture, type Fixture } from "./fixture";

const AUTOMATION = "automation.automation";

export const AUTOMATION_FIXTURES: Fixture[] = [
  fixture("automation.movie_night", "Movie night", [AUTOMATION], {
    enabled: true,
    triggers: 0,
    steps: 2,
    summary: "Dim the lights",
    running: false,
    next_run: null,
    last_run: null,
    last_outcome: null,
  }),
  fixture("automation.morning", "Morning", [AUTOMATION], {
    enabled: true,
    triggers: 2,
    steps: 2,
    summary:
      "weekdays at 07:30 or when Temperature · value falls below 4.5: fixture.light.set",
    running: false,
    next_run: NOW + 75_600,
    last_run: NOW - 3600,
    last_outcome: "ok",
  }),
];

const DEFINITIONS: Record<string, SavedAutomation> = {
  "automation.movie_night": {
    id: "movie_night",
    name: "Movie night",
    enabled: true,
    triggers: [],
    conditions: [],
    steps: [
      {
        target: "fixture.desk",
        op: "fixture.light.set",
        args: { on: true, brightness: 20 },
      },
      { delay: 30 },
    ],
  },
  "automation.morning": {
    id: "morning",
    name: "Morning",
    enabled: true,
    triggers: [
      { kind: "time", at: "07:30", days: ["mon", "tue", "wed", "thu", "fri"] },
      {
        kind: "state",
        entity: "fixture.temperature",
        field: "value",
        below: 4.5,
      },
    ],
    conditions: [{ kind: "sun", sun: "down" }],
    steps: [
      {
        target: "fixture.desk",
        op: "fixture.light.set",
        args: { on: true, brightness: 40 },
      },
      { delay: 30 },
    ],
  },
};

const RUNS: Run[] = [
  {
    id: "r1",
    automation: "automation.morning",
    name: "Morning",
    cause: "at 07:30",
    started_at: NOW - 3600,
    duration: 1,
    outcome: "partial",
    steps: [
      {
        target: "fixture.desk",
        op: "fixture.light.set",
        args: { on: true },
        ok: true,
        duration: 0.2,
      },
      {
        delay: 30,
        ok: false,
        error: "stopped: the hub restarted",
        duration: 0,
      },
    ],
  },
];

function slot(name: string, node: FormNode): Slot {
  return {
    name,
    node,
    required: false,
    default: { value: null },
    group: null,
    placeholder: null,
  };
}

/** A step's action, with its targets and the form the hub compiles from its arguments. */
const SET_LIGHT: StepOperation = {
  id: "fixture.light.set",
  description: "Change a light: on or off, and its brightness.",
  targets: ["fixture.desk"],
  form: {
    defs: {},
    root: {
      kind: "object",
      label: null,
      help: null,
      nullable: false,
      fields: [
        slot("on", {
          kind: "boolean",
          label: "On",
          help: null,
          nullable: true,
        }),
        slot("brightness", {
          kind: "number",
          label: "Brightness",
          help: null,
          nullable: true,
          integer: true,
          minimum: 1,
          maximum: 100,
          exclusive_minimum: null,
          exclusive_maximum: null,
          multiple_of: null,
          unit: "%",
        }),
      ],
    },
  },
};

/** The result of an automation operation on `target`, or undefined for one it does not answer. */
export function answerAutomation(
  target: string,
  op: string,
): JsonValue | undefined {
  switch (op) {
    case "automation.operations":
      return [SET_LIGHT];
    case "automation.events":
      return [];
    case "automation.automation.runs":
      return target === "automation.morning" ? RUNS : [];
    case "automation.automation.definition":
      return DEFINITIONS[target];
    default:
      return undefined;
  }
}
