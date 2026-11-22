import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConnectionAdminOut, EntityOut, FormSpec, PluginOut } from "@shelter/sdk";
import type { Connection } from "../../core/connection";
import { CallFailed } from "../../core/connection";
import { useConnectionForTests, useHub } from "../../core/hub";
import { leave } from "../../core/router";
import { Connections } from "./Connections";

vi.mock("../../core/router", async (original) => ({ ...(await original<object>()), leave: vi.fn() }));

// The UI reads `settings` until the SDK draws forms from the spec (slice 42c).
const NO_FORM: FormSpec = { root: { kind: "object", label: null, help: null, nullable: false, fields: [] }, defs: {} };

// Shaped like the hub's schema for a settings model with `Secret[str]` fields.
const TAPO: PluginOut = {
  id: "tapo",
  name: "TP-Link Tapo",
  single: false,
  settings: {
    type: "object",
    required: ["username", "password", "mac"],
    properties: {
      username: { type: "string", title: "Username", writeOnly: true },
      password: { type: "string", title: "Password", writeOnly: true },
      mac: { type: "string", title: "Mac" },
      poll_seconds: { type: "integer", title: "Poll Seconds", default: 15, minimum: 5 },
    },
  },
  form: NO_FORM,
  oauth: false,
};
const SCREEN: PluginOut = { id: "screen", name: "Screen", single: true, settings: {}, form: NO_FORM, oauth: false };
const SPOTIFY: PluginOut = { id: "spotify", name: "Spotify", single: false, settings: { type: "object", properties: {} }, form: NO_FORM, oauth: true };

const conn = (id: string, extra: Partial<ConnectionAdminOut> = {}): ConnectionAdminOut => ({
  id,
  plugin: "tapo",
  name: "TP-Link Tapo",
  status: "running",
  health: { level: "ok", problem: null },
  ui: null,
  enabled: true,
  single: false,
  settings: { values: { mac: "AA:BB:CC:DD:EE:FF", poll_seconds: 30 }, secrets_set: ["username", "password"] },
  guests: {},
  ...extra,
});

const light = (id: string, name: string, guests: boolean): EntityOut => ({
  id,
  connection: id.split(".")[0]!,
  plugin: "tapo",
  type: "tapo.light",
  name,
  capabilities: [],
  options: {},
  ranges: {},
  guests,
  state: null,
});

let calls: { op: string; args: Record<string, unknown>; confirmed?: boolean }[] = [];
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
    call: (op: string, args: Record<string, unknown>, confirmed?: boolean) => {
      calls.push({ op, args, confirmed });
      if (op === failing) return Promise.reject(new CallFailed({ code: "invalid_settings", message: "bad host" }));
      if (op === "connections.list") return Promise.resolve(listed);
      if (op === "connections.plugins") return Promise.resolve([TAPO, SCREEN, SPOTIFY]);
      if (op === "connections.oauth_start") return Promise.resolve({ url: "https://accounts.example/authorize?state=s1" });
      if (op === "connections.remove" || op === "connections.set_guests") return Promise.resolve(null);
      return Promise.resolve(conn(String(args.id ?? "tapo_2")));
    },
  } as unknown as Connection);
  useHub.getState().setLocale("en");
  useHub.setState({ notices: [], entities: {}, order: [] });
});
afterEach(() => {
  useConnectionForTests(null);
  vi.restoreAllMocks();
  vi.mocked(leave).mockClear();
});

const changes = () => calls.filter((c) => c.op !== "connections.list" && c.op !== "connections.plugins");
const row = (title: string) => screen.getByText(title).closest("li")!;
const press = (name: string, within_: HTMLElement = document.body) => fireEvent.click(within(within_).getByRole("button", { name }));

test("lists the connections a person can change, with their health problems", async () => {
  render(<Connections />);
  expect(await screen.findByText("TP-Link Tapo · tapo_office")).toBeTruthy();
  expect(screen.getByText("UI bundle: manifest.json does not parse")).toBeTruthy();
  expect(screen.queryByText(/Screen/)).toBeNull(); // built in: nothing to change here
  expect(screen.getAllByText("Working")).toHaveLength(1);
});

test("changing sends the stored settings with the changed field; a stored secret left empty is kept", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  press("Change settings", row("TP-Link Tapo · tapo_office"));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("tapo_office settings")).toBeTruthy();
  expect((within(dialog).getByLabelText("Password") as HTMLInputElement).placeholder).toBe("Set (type to change)");
  fireEvent.change(within(dialog).getByLabelText(/Poll Seconds/), { target: { value: "60" } });
  press("Save", dialog);
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]).toMatchObject({
    op: "connections.change",
    args: { id: "tapo_office", settings: { mac: "AA:BB:CC:DD:EE:FF", poll_seconds: 60 } },
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a refused change keeps the form open and tells the person why", async () => {
  failing = "connections.change";
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  press("Change settings", row("TP-Link Tapo"));
  press("Save", await screen.findByRole("dialog"));
  await waitFor(() => expect(useHub.getState().notices[0]?.text).toContain("bad host"));
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("the switch turns a connection off", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  fireEvent.click(within(row("TP-Link Tapo · tapo_office")).getByRole("switch", { name: "On" }));
  await waitFor(() => expect(changes()).toMatchObject([{ op: "connections.set_enabled", args: { id: "tapo_office", enabled: false } }]));
});

test("a connection that is off says so", async () => {
  listed = [conn("tapo", { enabled: false, status: "stopped", health: { level: "error", problem: "stopped" } })];
  render(<Connections />);
  expect(await screen.findByText("Off")).toBeTruthy();
});

test("removing a connection asks first", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  press("Remove", row("TP-Link Tapo · tapo_office"));
  const ask = await screen.findByRole("alertdialog");
  expect(within(ask).getByText("Remove tapo_office?")).toBeTruthy();
  expect(changes()).toEqual([]);
  press("Remove", ask);
  await waitFor(() => expect(changes()).toEqual([{ op: "connections.remove", args: { id: "tapo_office" }, confirmed: true }]));
});

test("adding a connection sends the plugin, the id and its settings, and no untouched default", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByPlaceholderText("tapo_2"), { target: { value: "tapo_3" } });
  fireEvent.change(within(dialog).getByLabelText(/Username/), { target: { value: "new@example.com" } });
  fireEvent.change(within(dialog).getByLabelText(/Password/), { target: { value: "hunter2" } });
  fireEvent.change(within(dialog).getByLabelText(/Mac/), { target: { value: "11:22:33:44:55:66" } });
  press("Add", dialog);
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]).toMatchObject({
    op: "connections.add",
    args: { plugin: "tapo", id: "tapo_3", settings: { username: "new@example.com", password: "hunter2", mac: "11:22:33:44:55:66" } },
  });
});

test("adding offers only plugins that take connections, and an empty id lets the hub choose", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · tapo_office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Plugin" }), { key: "Enter" });
  expect(await screen.findByRole("option", { name: "Spotify" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Screen" })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: "Spotify" }));
  press("Add", screen.getByRole("dialog"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({ plugin: "spotify", settings: {} });
});

test("a connection whose plugin is gone can still be removed", async () => {
  listed = [conn("hue", { plugin: "hue", name: "Hue" })];
  render(<Connections />);
  expect(await screen.findByText("Its plugin is not installed.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change settings" })).toBeNull();
  press("Remove", row("Hue"));
  press("Remove", await screen.findByRole("alertdialog"));
  await waitFor(() => expect(changes()).toMatchObject([{ op: "connections.remove", args: { id: "hue" } }]));
});

test("an entity is shown to guests, hidden, or left to the plugin", async () => {
  listed = [conn("tapo", { guests: { strip: false } })];
  useHub.setState({
    entities: { "tapo.light": light("tapo.light", "Desk lamp", true), "tapo.strip": light("tapo.strip", "Strip", false) },
    order: ["tapo.light", "tapo.strip"],
  });
  render(<Connections />);
  await screen.findByText("TP-Link Tapo");
  press("What guests see", row("TP-Link Tapo"));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("combobox", { name: "Guests and Strip" }).textContent).toBe("Hidden");
  expect(within(dialog).getByRole("combobox", { name: "Guests and Desk lamp" }).textContent).toBe("Plugin's choice");

  fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Guests and Desk lamp" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Hidden" }));
  await waitFor(() => expect(changes()).toMatchObject([{ op: "connections.set_guests", args: { entity: "tapo.light", guests: false } }]));

  fireEvent.keyDown(screen.getByRole("combobox", { name: "Guests and Strip" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Plugin's choice" }));
  await waitFor(() => expect(changes()).toHaveLength(2));
  expect(changes()[1]!.args).toEqual({ entity: "tapo.strip", guests: null });
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Guests and Strip" }).textContent).toBe("Plugin's choice"));
});

const spotify = (extra: Partial<ConnectionAdminOut> = {}) =>
  conn("spotify", { plugin: "spotify", name: "Spotify", settings: { values: {}, secrets_set: [] }, ...extra });

test("connect starts the login and sends the browser to the provider", async () => {
  listed = [spotify({ health: { level: "degraded", problem: "no account connected" } })];
  render(<Connections />);
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith("https://accounts.example/authorize?state=s1"));
  expect(changes()).toMatchObject([{ op: "connections.oauth_start", args: { id: "spotify" } }]);
});

test("a healthy account offers to reconnect; other plugins and stopped connections offer nothing", async () => {
  listed = [spotify(), conn("tapo"), spotify({ id: "spotify_2", status: "error", health: { level: "error", problem: "down" } })];
  render(<Connections />);
  expect(await screen.findByRole("button", { name: "Reconnect" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Reconnect" })).toHaveLength(1);
});

test("a refused login stays on the screen and tells the person why", async () => {
  failing = "connections.oauth_start";
  listed = [spotify()];
  render(<Connections />);
  fireEvent.click(await screen.findByRole("button", { name: "Reconnect" }));
  await waitFor(() => expect(useHub.getState().notices[0]?.text).toContain("bad host"));
  expect(leave).not.toHaveBeenCalled();
});

test("an override of an entity the connection no longer has can be cleared", async () => {
  listed = [conn("tapo", { guests: { old_bulb: true } })];
  render(<Connections />);
  await screen.findByText("TP-Link Tapo");
  press("What guests see", row("TP-Link Tapo"));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("No longer there")).toBeTruthy();
  press("Forget the override of tapo.old_bulb", dialog);
  await waitFor(() => expect(changes()).toMatchObject([{ op: "connections.set_guests", args: { entity: "tapo.old_bulb", guests: null } }]));
  await waitFor(() => expect(within(dialog).queryByText("No longer there")).toBeNull());
});
