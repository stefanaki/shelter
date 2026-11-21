import { expect, test } from "vitest";
import { daysLabel, describeAutomation, describeTrigger } from "./describe";
import type { SavedAutomation } from "./types.gen";
import type { Trigger } from "./automations";
import { translate } from "./i18n";
import { parseScalar } from "./triggers";

const en = translate("en");
const el = translate("el");
const entities = { "lgtv.tv": "TV" };

test("values typed in a field: booleans, numbers, text", () => {
  expect(parseScalar("true")).toBe(true);
  expect(parseScalar(" 40 ")).toBe(40);
  expect(parseScalar("4.5")).toBe(4.5);
  expect(parseScalar("4.")).toBe("4.");
  expect(parseScalar("HDMI_1")).toBe("HDMI_1");
  expect(parseScalar("")).toBeNull();
});

test("days read as people say them", () => {
  expect(daysLabel(undefined, en, "en")).toBe("every day");
  expect(daysLabel(["mon", "tue", "wed", "thu", "fri"], en, "en")).toBe("weekdays");
  expect(daysLabel(["sat", "sun"], el, "el")).toBe("σαββατοκύριακα");
  expect(daysLabel(["wed", "mon"], en, "en")).toBe("Mon, Wed");
});

test("triggers in a line, in both languages", () => {
  const weekdays: Trigger = { kind: "time", at: "07:30", days: ["mon", "tue", "wed", "thu", "fri"] };
  expect(describeTrigger(weekdays, en, "en", entities)).toBe("Weekdays at 07:30");
  expect(describeTrigger(weekdays, el, "el", entities)).toBe("Καθημερινές στις 07:30");
  expect(describeTrigger({ kind: "sun", event: "sunset", offset: -10 }, en, "en", entities)).toBe(
    "Every day, 10 min before sunset",
  );
  expect(describeTrigger({ kind: "sun", event: "sunrise" }, en, "en", entities)).toBe("Every day at sunrise");
  expect(describeTrigger({ kind: "state", entity: "lgtv.tv", field: "on", to: false }, en, "en", entities)).toBe(
    "When TV · on changes to false",
  );
  expect(describeTrigger({ kind: "state", entity: "k8s.alerts" }, en, "en", entities)).toBe("When k8s.alerts changes");
  const wet: Trigger = { kind: "state", entity: "weather.home", field: "daily.0.rain_mm", above: 4.5 };
  expect(describeTrigger(wet, en, "en", entities)).toBe("When weather.home · daily.0.rain_mm rises above 4.5");
  expect(describeTrigger({ ...wet, above: null, below: 2 }, el, "el", entities)).toBe(
    "Όταν πέσει weather.home · daily.0.rain_mm κάτω από 2",
  );
});

test("an automation in a line: any trigger, only if every condition; a scene has none", () => {
  const morning: Pick<SavedAutomation, "triggers" | "conditions"> = {
    triggers: [
      { kind: "time", at: "07:30" },
      { kind: "state", entity: "lgtv.tv", field: "on", was: true, to: false },
    ],
    conditions: [
      { kind: "sun", sun: "down" },
      { kind: "time", after: "22:00", before: "06:00" },
      { kind: "state", entity: "lgtv.tv", field: "volume", op: "above", value: 20 },
    ],
  };
  expect(describeAutomation(morning, en, "en", entities)).toBe(
    "Every day at 07:30 or when TV · on changes from true to false, only if night, 22:00–06:00 and TV · volume above 20",
  );
  expect(describeAutomation({ triggers: [], conditions: [] }, en, "en", entities)).toBe("");
});
