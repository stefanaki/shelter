import { expect, test } from "vitest";
import type { ConnectionOut, PageOut } from "@shelter/sdk";
import { connection, thing } from "./testing";
import { homeRows, text } from "./view";

const conn = (id: string, name = id): ConnectionOut => connection(id, name);
const entities = Object.fromEntries(
  ["weather.home", "tapo.strip", "tapo_office.lamp", "k8s.cpu", "k8s.alerts", "tapo.bulb"].map((id) => [id, thing(id, {})]),
);
const order = Object.keys(entities);

test("home has a row per plugin, in the hub's connection order, entities in theirs", () => {
  const rows = homeRows(
    order,
    entities,
    [conn("tapo_office", "TP-Link Tapo"), conn("weather"), conn("tapo", "TP-Link Tapo"), conn("k8s")],
    [],
  );
  expect(rows.map((r) => [r.plugin, r.name, r.entities])).toEqual([
    ["tapo", "TP-Link Tapo", ["tapo_office.lamp", "tapo.strip", "tapo.bulb"]],
    ["weather", "weather", ["weather.home"]],
    ["k8s", "k8s", ["k8s.cpu", "k8s.alerts"]],
  ]);
});

test("entities shown on a page are left off home, and empty rows go", () => {
  const cluster: PageOut = {
    id: "k8s.cluster",
    title: "Cluster",
    icon: null,
    connection: "k8s",
    entities: ["k8s.cpu", "k8s.alerts"],
    queries: [],
  };
  const rows = homeRows(order, entities, [conn("k8s"), conn("weather")], [cluster]);
  expect(rows.map((r) => r.plugin)).toEqual(["weather"]);
});

test("text picks the locale, then English, then anything", () => {
  expect(text("plain", "el")).toBe("plain");
  expect(text({ en: "Memory", el: "Μνήμη" }, "el")).toBe("Μνήμη");
  expect(text({ en: "Memory" }, "el")).toBe("Memory");
  expect(text({ de: "Speicher" }, "el")).toBe("Speicher");
  expect(text(null, "en")).toBe("");
});
