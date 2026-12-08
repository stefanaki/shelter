import { describe, expect, it } from "vitest";
import cases from "../../tests/group_names.json";
import { nameProblem, namesTaken, nextGroupId, readGroupId } from "./names";
import {
  COORDINATOR_IEEE,
  DOWNSTAIRS,
  GROUPS,
  NETWORK,
} from "./groups.fixtures";

const NONE_TAKEN = new Set<string>();

describe("a device's or a group's name, checked as the hub checks it", () => {
  it.each(cases.accepted)("takes %j", (name) => {
    expect(nameProblem(name, NONE_TAKEN)).toBeNull();
  });

  it.each(cases.refused)("refuses $name for its $why", ({ name, why }) => {
    expect(nameProblem(name, NONE_TAKEN)).toBe(why);
  });

  it("refuses a name Zigbee2MQTT already finds a device or a group by", () => {
    const taken = new Set([
      "Downstairs",
      "Hall bulb",
      "0x0017880108a1b2c3",
      "1",
    ]);
    for (const name of taken) expect(nameProblem(name, taken)).toBe("taken");
    expect(nameProblem("downstairs", taken)).toBeNull();
  });
});

describe("the names taken", () => {
  it("hold the coordinator's address once the status gives it, and its name in any case", () => {
    const taken = namesTaken([], [], COORDINATOR_IEEE);
    expect(taken).toContain(COORDINATOR_IEEE);
    for (const name of ["Coordinator", "coordinator", "COORDINATOR"])
      expect(nameProblem(name, taken)).toBe("taken");
    expect(nameProblem("Coordinator 2", taken)).toBeNull();
  });

  it("are the devices' names and addresses, as their states say, and the groups' names and IDs", () => {
    const taken = namesTaken(
      GROUPS,
      NETWORK.filter((e) => e.types.includes("zigbee.device")),
      null,
    );
    expect(taken).toContain("Ceiling");
    expect(taken).toContain("0x0017880108a1b2c3");
    expect(taken).toContain(DOWNSTAIRS.name);
    expect(taken).toContain("5");
  });

  it("do not read an address from an entity id", () => {
    const named = { ...NETWORK[0]!, id: "zigbee.some-other-id" };
    expect(namesTaken([], [named], null)).toContain("0x0017880108a1b2c3");
    expect(namesTaken([], [named], null)).not.toContain("some-other-id");
  });
});

describe("a group ID as typed", () => {
  it("is none when left empty: Zigbee2MQTT gives the lowest free one", () => {
    expect(readGroupId("  ", [1])).toEqual({ ok: true, id: null });
    expect(nextGroupId([1, 2, 4])).toBe(3);
  });

  it("takes a whole number from 1 to 0xFFF7 that no group has", () => {
    expect(readGroupId("65527", [])).toEqual({ ok: true, id: 65527 });
    expect(readGroupId("0", [])).toEqual({ ok: false, problem: "range" });
    expect(readGroupId("65528", [])).toEqual({ ok: false, problem: "range" });
    expect(readGroupId("2", [2])).toEqual({ ok: false, problem: "taken" });
    expect(readGroupId("1.5", [])).toEqual({ ok: false, problem: "format" });
    expect(readGroupId("-3", [])).toEqual({ ok: false, problem: "format" });
  });
});
