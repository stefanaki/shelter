import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConnectionAdminOut, PluginOut } from "@shelter/sdk";
import type { Connection } from "../core/connection";
import { CallFailed } from "../core/connection";
import { useConnectionForTests, useHub } from "../core/hub";
import { leave } from "../core/router";
import { Connections } from "./Connections";

vi.mock("../core/router", async (original) => ({ ...(await original<object>()), leave: vi.fn() }));

// Shaped like the hub's schema for a settings model with a `Secret[str] | None` field.
const TAPO: PluginOut = {
  id: "tapo",
  name: "Tapo",
  single: false,
  settings: {
    type: "object",
    required: ["username"],
    properties: {
      username: { type: "string", description: "Account email" },
      password: { anyOf: [{ type: "string", format: "password", writeOnly: true }, { type: "null" }], writeOnly: true, default: null },
      poll_seconds: { type: "integer", default: 15 },
    },
  },
  oauth: false,
};
const SCREEN: PluginOut = { id: "screen", name: "Screen", single: true, settings: {}, oauth: false };
const SPOTIFY: PluginOut = { id: "spotify", name: "Spotify", single: false, settings: {}, oauth: true };

const conn = (id: string, extra: Partial<ConnectionAdminOut> = {}): ConnectionAdminOut => ({
  id,
  plugin: "tapo",
  name: "Tapo",
  status: "running",
  health: { level: "ok", problem: null },
  ui: null,
  enabled: true,
  single: false,
  settings: { values: { username: "me@example.com", poll_seconds: 30 }, secrets_set: ["password"] },
  guests: {},
  ...extra,
});

let calls: { op: string; args: Record<string, unknown> }[] = [];
let listed: ConnectionAdminOut[] = [];
let failing: string | null = null;

beforeEach(() => {
  calls = [];
  failing = null;
  listed = [
    conn("tapo"),
    conn("tapo_office", { health: { level: "degraded", problem: "UI bundle: manifest.json does not parse" } }),
    conn("screen", { plugin: "screen", name: "Screen", single: true, settings: { values: {}, secrets_set: [] } }),
  ];
  useConnectionForTests({
    call: (op: string, args: Record<string, unknown>) => {
      calls.push({ op, args });
      if (op === failing) return Promise.reject(new CallFailed({ code: "invalid_settings", message: "bad host" }));
      if (op === "connections.list") return Promise.resolve(listed);
      if (op === "connections.plugins") return Promise.resolve([TAPO, SCREEN, SPOTIFY]);
      if (op === "connections.oauth_start") return Promise.resolve({ url: "https://accounts.example/authorize?state=s1" });
      if (op === "connections.remove") return Promise.resolve(null);
      return Promise.resolve(conn(String(args.id ?? "tapo_2")));
    },
  } as unknown as Connection);
  useHub.getState().setLocale("en");
  useHub.setState({ notices: [] });
});
afterEach(() => {
  useConnectionForTests(null);
  vi.restoreAllMocks();
  vi.mocked(leave).mockClear();
});

const changes = () => calls.filter((c) => c.op !== "connections.list" && c.op !== "connections.plugins");

test("lists the connections a person can change, with their health problems", async () => {
  render(<Connections />);
  expect(await screen.findByText("· tapo_office")).toBeTruthy();
  expect(screen.getByText("UI bundle: manifest.json does not parse")).toBeTruthy();
  expect(screen.queryByText("Screen")).toBeNull(); // built in: nothing to change here
  expect(screen.getAllByText("Working")).toHaveLength(1);
});

test("editing sends the whole settings; a secret left empty is left out and keeps its value", async () => {
  render(<Connections />);
  await screen.findByText("· tapo_office");
  fireEvent.click(screen.getAllByText("Edit")[1]!);
  expect((screen.getByPlaceholderText("set (type to change)") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByDisplayValue("me@example.com"), { target: { value: "you@example.com" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]).toEqual({
    op: "connections.change",
    args: { id: "tapo_office", settings: { username: "you@example.com", poll_seconds: 30 } },
  });
  await waitFor(() => expect(screen.queryByText("Save")).toBeNull());
});

test("a cleared field goes back to its default; a typed secret is sent", async () => {
  render(<Connections />);
  await screen.findByText("· tapo_office");
  fireEvent.click(screen.getAllByText("Edit")[0]!);
  fireEvent.change(screen.getByDisplayValue("30"), { target: { value: "" } });
  fireEvent.change(screen.getByPlaceholderText("set (type to change)"), { target: { value: "hunter2" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({ id: "tapo", settings: { username: "me@example.com", password: "hunter2" } });
});

test("a refused change keeps the form open and tells the person why", async () => {
  failing = "connections.change";
  render(<Connections />);
  await screen.findByText("· tapo_office");
  fireEvent.click(screen.getAllByText("Edit")[0]!);
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(useHub.getState().notices[0]?.text).toContain("bad host"));
  expect(screen.getByText("Save")).toBeTruthy();
});

test("the switch turns a connection off", async () => {
  render(<Connections />);
  await screen.findByText("· tapo_office");
  fireEvent.click(screen.getAllByLabelText("On")[1]!);
  await waitFor(() => expect(changes()).toEqual([{ op: "connections.set_enabled", args: { id: "tapo_office", enabled: false } }]));
});

test("a connection that is off says so", async () => {
  listed = [conn("tapo", { enabled: false, status: "stopped", health: { level: "error", problem: "stopped" } })];
  render(<Connections />);
  expect(await screen.findByText("Off")).toBeTruthy();
});

test("removing a connection asks first", async () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Connections />);
  await screen.findByText("· tapo_office");
  fireEvent.click(screen.getAllByText("Edit")[1]!);
  fireEvent.click(screen.getByText("Remove"));
  await waitFor(() => expect(changes()).toEqual([{ op: "connections.remove", args: { id: "tapo_office" } }]));
  expect(ask).toHaveBeenCalledOnce();
});

test("adding a connection sends the plugin, the id and its settings; built-in plugins are not offered", async () => {
  render(<Connections />);
  fireEvent.click(await screen.findByText("Add a connection"));
  expect(screen.queryByRole("option", { name: "Screen" })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText("tapo_2"), { target: { value: "tapo_3" } });
  fireEvent.change(screen.getByRole("textbox", { name: /username/ }), { target: { value: "new@example.com" } });
  fireEvent.click(screen.getByText("Add"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]).toEqual({
    op: "connections.add",
    args: { plugin: "tapo", id: "tapo_3", settings: { username: "new@example.com" } },
  });
});

test("an id left empty lets the hub choose one", async () => {
  render(<Connections />);
  fireEvent.click(await screen.findByText("Add a connection"));
  fireEvent.change(screen.getByRole("textbox", { name: /username/ }), { target: { value: "new@example.com" } });
  fireEvent.click(screen.getByText("Add"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({ plugin: "tapo", settings: { username: "new@example.com" } });
});

test("a stored key the plugin no longer takes is dropped on save", async () => {
  listed = [conn("tapo", { settings: { values: { username: "me@example.com", host: "10.0.0.5" }, secrets_set: [] } })];
  render(<Connections />);
  fireEvent.click(await screen.findByText("Edit"));
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({ id: "tapo", settings: { username: "me@example.com" } });
});

test("a connection whose plugin is gone can still be removed", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  listed = [conn("hue", { plugin: "hue", name: "Hue" })];
  render(<Connections />);
  fireEvent.click(await screen.findByText("Edit"));
  fireEvent.click(screen.getByText("Remove"));
  await waitFor(() => expect(changes()).toEqual([{ op: "connections.remove", args: { id: "hue" } }]));
});

const spotify = (extra: Partial<ConnectionAdminOut> = {}) =>
  conn("spotify", { plugin: "spotify", name: "Spotify", settings: { values: {}, secrets_set: [] }, ...extra });

test("connect starts the login and sends the browser to the provider", async () => {
  listed = [spotify({ health: { level: "degraded", problem: "no account connected" } })];
  render(<Connections />);
  fireEvent.click(await screen.findByText("Connect"));
  await waitFor(() => expect(leave).toHaveBeenCalledWith("https://accounts.example/authorize?state=s1"));
  expect(changes()).toEqual([{ op: "connections.oauth_start", args: { id: "spotify" } }]);
});

test("a healthy account offers to reconnect; other plugins and stopped connections offer nothing", async () => {
  listed = [spotify(), conn("tapo"), spotify({ id: "spotify_2", status: "error", health: { level: "error", problem: "down" } })];
  render(<Connections />);
  expect(await screen.findByText("Reconnect")).toBeTruthy();
  expect(screen.queryByText("Connect")).toBeNull();
  expect(screen.getAllByText("Reconnect")).toHaveLength(1);
});

test("a refused login stays on the screen and tells the person why", async () => {
  failing = "connections.oauth_start";
  listed = [spotify()];
  render(<Connections />);
  fireEvent.click(await screen.findByText("Reconnect"));
  await waitFor(() => expect(useHub.getState().notices[0]?.text).toContain("bad host"));
  expect(leave).not.toHaveBeenCalled();
});
