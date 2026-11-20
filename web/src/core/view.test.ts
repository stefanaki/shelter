import { expect, test } from "vitest";
import type { ConnectionOut } from "@shelter/sdk";
import type { Page } from "@shelter/sdk/v1";
import { connection, thing } from "./testing";
import { homeRows, text } from "./view";

const conn = (id: string, name = id): ConnectionOut => connection(id, name);
const entities = Object.fromEntries(
  ["weather.home", "tapo.strip", "tapo_office.lamp", "k8s.cpu", "k8s.alerts", "tapo.bulb"].map((id) => [id, thing(id, {})]),
);
const order = Object.keys(entities);

test("home has a row per connection, in the hub's order, entities in theirs", () => {
  const rows = homeRows(order, entities, [conn("tapo"), conn("tapo_office"), conn("weather"), conn("k8s")], []);
  expect(rows.map((r) => [r.connection.id, r.entities])).toEqual([
    ["tapo", ["tapo.strip", "tapo.bulb"]],
    ["tapo_office", ["tapo_office.lamp"]],
    ["weather", ["weather.home"]],
    ["k8s", ["k8s.cpu", "k8s.alerts"]],
  ]);
});

test("entities shown on a page are left off home, and empty rows go", () => {
  const cluster: Page = {
    id: "k8s.cluster",
    title: "Cluster",
    icon: null,
    roles: ["owner", "guest"],
    entities: ["k8s.cpu", "k8s.alerts"],
    sources: [],
  };
  const rows = homeRows(order, entities, [conn("k8s"), conn("weather")], [cluster]);
  expect(rows.map((r) => r.connection.id)).toEqual(["weather"]);
});

test("text picks the locale, then English, then anything", () => {
  expect(text("plain", "el")).toBe("plain");
  expect(text({ en: "Memory", el: "Μνήμη" }, "el")).toBe("Μνήμη");
  expect(text({ en: "Memory" }, "el")).toBe("Memory");
  expect(text({ de: "Speicher" }, "el")).toBe("Speicher");
  expect(text(null, "en")).toBe("");
});
