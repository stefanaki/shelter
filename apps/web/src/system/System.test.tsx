import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useConnectionForTests, useHub } from "../core/hub";
import { connection, synced, thing } from "../core/testing";
import { shownDetail, useDetail } from "../host/Detail";
import { System } from "./System";

beforeEach(() => {
  useConnectionForTests({
    call: (_target: string, op: string) =>
      Promise.resolve(
        op === "connections.plugins"
          ? [{ id: "lgtv", name: "LG webOS TV", form: {} }]
          : null,
      ),
    send: () => true,
  });
  useHub.getState().setLocale("en");
  useHub.getState().setStatus("online");
  const things = [
    thing(
      "lgtv.living",
      {},
      { name: "Living room", types: ["lgtv.tv", "media.tv"] },
    ),
    thing("jellyfin.films", {}, { name: "Films", types: ["media.library"] }),
  ];
  for (const message of synced(things, [
    connection("lgtv", { name: "Living room TV" }),
    connection("jellyfin", { name: "Jellyfin" }),
  ]))
    useHub.getState().handle(message);
  useDetail.getState().close();
});

test("the map shows the hub, the plugins, the connections and the kinds of their entities", async () => {
  render(<System />);

  for (const name of [
    "Hub",
    "Living room TV",
    "Jellyfin",
    "TVs: 1",
    "Libraries: 1",
  ])
    expect(screen.getByText(name)).toBeTruthy();
  await waitFor(() => expect(screen.getByText("LG webOS TV")).toBeTruthy());
});

test("a group opens on a click, and an entity opens its detail", () => {
  render(<System />);

  fireEvent.click(screen.getByText("TVs: 1"));
  fireEvent.click(screen.getByText("Living room"));

  expect(shownDetail(useDetail.getState())).toBe("lgtv.living");
});

test("a click on a connection shows its facts", () => {
  render(<System />);

  fireEvent.click(screen.getByText("Jellyfin"));

  const facts = screen.getByRole("region", { name: "Jellyfin" });
  expect(facts.textContent).toContain("jellyfin");
  expect(facts.textContent).toContain("Working");
});
