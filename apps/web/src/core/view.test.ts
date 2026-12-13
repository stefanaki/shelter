import { expect, test } from "vitest";
import { text } from "@shelter/sdk";
import { translator } from "./i18n";
import { connection, thing } from "./testing";
import { homeRows, pageTitle, shownPages } from "./view";

const entities = Object.fromEntries(
  [
    "weather.home",
    "tapo.strip",
    "tapo_office.lamp",
    "k8s.cpu",
    "k8s.alerts",
    "tapo.bulb",
  ].map((id) => [id, thing(id).entity]),
);
const order = Object.keys(entities);

test("home has a row per plugin, titled by the plugin, not its first connection's name", () => {
  const rows = homeRows(order, entities, [
    connection("tapo_office", {
      name: "Upstairs",
      plugin_name: "TP-Link Tapo",
    }),
    connection("weather"),
    connection("tapo", { name: "TP-Link Tapo", plugin_name: "TP-Link Tapo" }),
    connection("k8s"),
  ]);
  expect(rows.map((r) => [r.plugin, r.name, r.entities])).toEqual([
    ["tapo", "TP-Link Tapo", ["tapo_office.lamp", "tapo.strip", "tapo.bulb"]],
    ["weather", "weather", ["weather.home"]],
    ["k8s", "k8s", ["k8s.cpu", "k8s.alerts"]],
  ]);
});

test("a connection without entities makes no row", () => {
  expect(
    homeRows(order, entities, [connection("news"), connection("weather")]).map(
      (r) => r.plugin,
    ),
  ).toEqual(["weather"]);
});

test("a page's title names its connection when another connection of its plugin shows it too", () => {
  const ui = {
    entry: "/plugins/jellyfin/ui/index.js",
    css: [],
    pages: [
      {
        id: "library",
        title: { en: "Library", el: "Βιβλιοθήκη" },
        icon: null,
        guests: true,
      },
    ],
  };
  const one = shownPages([connection("jellyfin", { ui })], "guest");
  expect(one.map((p) => pageTitle(p, "el", translator("el")))).toEqual([
    "Βιβλιοθήκη",
  ]);

  const two = shownPages(
    [
      connection("jellyfin", { name: "Living room", ui }),
      connection("jellyfin_2", { name: "Den", ui }),
    ],
    "guest",
  );
  expect(two.map((p) => pageTitle(p, "en", translator("en")))).toEqual([
    "Library: Living room",
    "Library: Den",
  ]);
});

test("a connection without a UI shows no pages", () => {
  expect(shownPages([connection("weather")], "owner")).toEqual([]);
});

test("text picks the locale, then English, then anything", () => {
  expect(text("plain", "el")).toBe("plain");
  expect(text({ en: "Memory", el: "Μνήμη" }, "el")).toBe("Μνήμη");
  expect(text({ en: "Memory" }, "el")).toBe("Memory");
  expect(text({ de: "Speicher" }, "el")).toBe("Speicher");
  expect(text(null, "en")).toBe("");
});
