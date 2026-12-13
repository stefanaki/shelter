import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  CallFailed,
  type ConnectionAdminOut,
  type Entity,
  type FormSpec,
  type PluginOut,
} from "@shelter/sdk";
import { useConnectionForTests, useHub } from "../../core/hub";
import { leave } from "../../core/router";
import { pluginForm } from "@shelter/sdk/forms/fixtures";
import { Connections } from "./Connections";

vi.mock("../../core/router", async (original) => ({
  ...(await original<object>()),
  leave: vi.fn(),
}));

const NO_FORM: FormSpec = {
  root: {
    kind: "object",
    label: null,
    help: null,
    nullable: false,
    fields: [],
  },
  defs: {},
};

const TAPO: PluginOut = {
  id: "tapo",
  name: "TP-Link Tapo",
  form: pluginForm("tapo"),
};
const SPOTIFY: PluginOut = { id: "spotify", name: "Spotify", form: NO_FORM };
const WEBCAM: PluginOut = {
  id: "webcam",
  name: "Webcam",
  form: pluginForm("webcam"),
};
const CONNECT = {
  op: "spotify.connect",
  description: "Connect your Spotify account",
};
const FORGET = {
  op: "spotify.forget",
  description: "Forget the saved devices",
};
const LOGIN = { url: "https://accounts.example/authorize?state=s1" };
const SCRIPT = { op: "spotify.script", description: "Run a script" };
const CAMERA = {
  value: "/dev/v4l/by-path/usb-0:5.2",
  label: "C270 HD WEBCAM",
  detail: "USB 5.2",
};

const conn = (
  id: string,
  extra: Partial<ConnectionAdminOut> = {},
): ConnectionAdminOut => ({
  id,
  plugin: "tapo",
  plugin_name: "TP-Link Tapo",
  name: "TP-Link Tapo",
  own_name: null,
  default_name: "TP-Link Tapo",
  status: "running",
  health: { level: "ok", problem: null },
  ui: null,
  enabled: true,
  settings: {
    values: { hosts: ["10.0.0.31"], poll_seconds: 30 },
    secrets_set: ["username", "password"],
  },
  guests: {},
  setup: [],
  ...extra,
});

const light = (id: string, name: string, guests: boolean): Entity => ({
  id,
  connection: id.split(".")[0]!,
  name,
  types: ["tapo.light"],
  guests,
  state: null,
});

const REFUSAL = [
  {
    loc: ["hosts"],
    type: "too_short",
    message: "List should have at least 1 item after validation, not 0",
    ctx: { field_type: "List", min_length: 1, actual_length: 0 },
  },
  {
    loc: [],
    type: "value_error",
    message: "Value error, hosts and a cloud account",
    ctx: { error: "hosts and a cloud account" },
  },
];

let calls: {
  target: string;
  op: string;
  args: Record<string, unknown>;
  confirmed: boolean;
}[] = [];
let listed: ConnectionAdminOut[] = [];
let failing: string | null = null;
let offline = false;

beforeEach(() => {
  calls = [];
  failing = null;
  offline = false;
  listed = [
    conn("tapo"),
    conn("tapo_office", {
      name: "TP-Link Tapo · Office",
      default_name: "TP-Link Tapo · Office",
      health: {
        level: "degraded",
        problem: "UI bundle: manifest.json does not parse",
      },
    }),
  ];
  useConnectionForTests({
    send: () => true,
    call: (target: string, op: string, args: object, confirmed = false) => {
      calls.push({
        target,
        op,
        args: args as Record<string, unknown>,
        confirmed,
      });
      if (op === failing && offline)
        return Promise.reject(
          new CallFailed({ code: "offline", message: "not connected" }),
        );
      if (op === failing && op === "connections.change")
        return Promise.reject(
          new CallFailed({
            code: "invalid_arguments",
            message: "tapo: invalid settings",
            issues: REFUSAL,
          }),
        );
      if (op === failing)
        return Promise.reject(
          new CallFailed({ code: "invalid_settings", message: "bad host" }),
        );
      if (op === "connections.list") return Promise.resolve(listed);
      if (op === "connections.plugins")
        return Promise.resolve([TAPO, SPOTIFY, WEBCAM]);
      if (op === "connections.suggest") return Promise.resolve([CAMERA]);
      if (op === CONNECT.op) return Promise.resolve(LOGIN);
      if (op === SCRIPT.op)
        return Promise.resolve({ url: "javascript:alert(1)" });
      if (
        op === FORGET.op ||
        op === "connections.remove" ||
        op === "connections.set_guests"
      )
        return Promise.resolve(null);
      return Promise.resolve(
        conn(String((args as { id?: string }).id ?? "tapo_2")),
      );
    },
  });
  useHub.getState().setLocale("en");
  useHub.setState({ notices: [], entities: {}, order: [] });
});
afterEach(() => {
  useConnectionForTests(null);
  vi.restoreAllMocks();
  vi.mocked(leave).mockClear();
});

const changes = () =>
  calls.filter(
    (c) => c.op !== "connections.list" && c.op !== "connections.plugins",
  );
const row = (title: string) => screen.getByText(title).closest("li")!;
const press = (name: string, within_: HTMLElement = document.body) =>
  fireEvent.click(within(within_).getByRole("button", { name }));

test("lists the connections with their health problems, each call to the connections namespace", async () => {
  render(<Connections />);
  expect(await screen.findByText("TP-Link Tapo · Office")).toBeTruthy();
  expect(
    screen.getByText("UI bundle: manifest.json does not parse"),
  ).toBeTruthy();
  expect(screen.getAllByText("Working")).toHaveLength(1);
  expect(calls.map((c) => [c.target, c.op])).toEqual([
    ["connections", "connections.list"],
    ["connections", "connections.plugins"],
  ]);
});

test("changing sends the stored settings with the changed field; a stored secret is kept", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Change settings", row("TP-Link Tapo · Office"));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText("TP-Link Tapo · Office settings"),
  ).toBeTruthy();
  expect(
    within(within(dialog).getByRole("group", { name: "Password" })).getByText(
      "Saved",
    ),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: /Advanced/ }));
  fireEvent.change(within(dialog).getByLabelText("Poll interval"), {
    target: { value: "60" },
  });
  press("Save", dialog);
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]).toMatchObject({
    target: "connections",
    op: "connections.change",
    args: {
      id: "tapo_office",
      settings: { hosts: ["10.0.0.31"], poll_seconds: 60 },
    },
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a refused change keeps the form open and shows why on its fields, not in a toast", async () => {
  failing = "connections.change";
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Change settings", row("TP-Link Tapo"));
  const dialog = await screen.findByRole("dialog");
  press("Save", dialog);
  expect(await within(dialog).findByText("Items: at least 1")).toBeTruthy();
  expect(
    within(dialog).getByText("Not saved").closest("[data-slot=alert]")!
      .textContent,
  ).toContain("hosts and a cloud account");
  expect(useHub.getState().notices).toEqual([]);
});

test("a change while offline says so in the form, not in a toast", async () => {
  failing = "connections.change";
  offline = true;
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Change settings", row("TP-Link Tapo"));
  const dialog = await screen.findByRole("dialog");
  press("Save", dialog);
  expect(
    await within(dialog).findByText("Not connected to the hub"),
  ).toBeTruthy();
  expect(useHub.getState().notices).toEqual([]);
});

test("a refused add shows the hub's message in the form", async () => {
  failing = "connections.add";
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Email"), {
    target: { value: "new@example.com" },
  });
  fireEvent.change(within(dialog).getByLabelText("Password"), {
    target: { value: "hunter2" },
  });
  press("Add", dialog);
  expect(await within(dialog).findByText("bad host")).toBeTruthy();
  expect(useHub.getState().notices).toEqual([]);
});

test("opening another connection's settings draws its own form", async () => {
  listed = [
    conn("tapo"),
    conn("webcam", {
      plugin: "webcam",
      name: "Webcam",
      settings: { values: {}, secrets_set: [] },
    }),
  ];
  render(<Connections />);
  await screen.findByText("Webcam");
  fireEvent.click(
    within(row("TP-Link Tapo")).getByRole("button", {
      name: "Change settings",
    }),
  );
  expect(
    await within(await screen.findByRole("dialog")).findByLabelText("Email"),
  ).toBeTruthy();
  // Its button sits behind the open dialog; a list that reloads can swap the target the same way.
  fireEvent.click(
    within(row("Webcam")).getByRole("button", {
      name: "Change settings",
      hidden: true,
    }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("Webcam settings")).toBeTruthy();
  expect(within(dialog).getByLabelText("Camera")).toBeTruthy();
});

test("the switch turns a connection off", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  fireEvent.click(
    within(row("TP-Link Tapo · Office")).getByRole("switch", {
      name: "On",
    }),
  );
  await waitFor(() =>
    expect(changes()).toMatchObject([
      {
        op: "connections.set_enabled",
        args: { id: "tapo_office", enabled: false },
      },
    ]),
  );
});

test("a connection that is off says so", async () => {
  listed = [
    conn("tapo", {
      enabled: false,
      status: "stopped",
      health: { level: "error", problem: "stopped" },
    }),
  ];
  render(<Connections />);
  expect(await screen.findByText("Off")).toBeTruthy();
});

test("removing a connection asks first", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Remove", row("TP-Link Tapo · Office"));
  const ask = await screen.findByRole("alertdialog");
  expect(within(ask).getByText("Remove TP-Link Tapo · Office?")).toBeTruthy();
  expect(changes()).toEqual([]);
  press("Remove", ask);
  await waitFor(() =>
    expect(changes()).toEqual([
      {
        target: "connections",
        op: "connections.remove",
        args: { id: "tapo_office" },
        confirmed: true,
      },
    ]),
  );
});

test("adding a connection sends the plugin, the id and its settings, and no untouched default", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByPlaceholderText("tapo_2"), {
    target: { value: "tapo_3" },
  });
  fireEvent.change(within(dialog).getByLabelText("Email"), {
    target: { value: "new@example.com" },
  });
  fireEvent.change(within(dialog).getByLabelText("Password"), {
    target: { value: "hunter2" },
  });
  press("Add", dialog);
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({
    plugin: "tapo",
    id: "tapo_3",
    settings: { username: "new@example.com", password: "hunter2" },
  });
});

test("a connection is named as it is added, its default as the placeholder", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  const name = within(dialog).getByLabelText("Connection name");
  expect(name.getAttribute("placeholder")).toBe("TP-Link Tapo · 2");
  fireEvent.change(within(dialog).getByPlaceholderText("tapo_2"), {
    target: { value: "tapo_hall" },
  });
  expect(name.getAttribute("placeholder")).toBe("TP-Link Tapo · Hall");
  fireEvent.change(name, { target: { value: "  Hall lights " } });
  fireEvent.change(within(dialog).getByLabelText("Email"), {
    target: { value: "new@example.com" },
  });
  fireEvent.change(within(dialog).getByLabelText("Password"), {
    target: { value: "hunter2" },
  });
  press("Add", dialog);
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toMatchObject({
    id: "tapo_hall",
    name: "Hall lights",
  });
});

test("a changed name is sent before the settings; emptied, the plugin names it again", async () => {
  listed = [
    conn("tapo_office", {
      name: "Office lamps",
      own_name: "Office lamps",
      default_name: "TP-Link Tapo · Office",
    }),
  ];
  render(<Connections />);
  await screen.findByText("Office lamps");
  press("Change settings", row("Office lamps"));
  const dialog = await screen.findByRole("dialog");
  const name = within(dialog).getByLabelText("Connection name");
  expect((name as HTMLInputElement).value).toBe("Office lamps");
  expect(name.getAttribute("placeholder")).toBe("TP-Link Tapo · Office");
  fireEvent.change(name, { target: { value: "" } });
  press("Save", dialog);
  await waitFor(() => expect(changes()).toHaveLength(2));
  expect(changes().map((c) => [c.op, c.args])).toEqual([
    ["connections.rename", { id: "tapo_office", name: null }],
    [
      "connections.change",
      {
        id: "tapo_office",
        settings: { hosts: ["10.0.0.31"], poll_seconds: 30 },
      },
    ],
  ]);
});

test("adding swaps the form for the chosen plugin, and an empty id lets the hub choose", async () => {
  render(<Connections />);
  await screen.findByText("TP-Link Tapo · Office");
  press("Add a connection");
  const dialog = await screen.findByRole("dialog");
  fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Plugin" }), {
    key: "Enter",
  });
  expect(await screen.findByRole("option", { name: "Webcam" })).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: "Spotify" }));
  // The dialog stays as its form is swapped, and the plugin's choice keeps the focus.
  expect(screen.getByRole("dialog")).toBe(dialog);
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(dialog).getByRole("combobox", { name: "Plugin" }),
    ),
  );
  press("Add", screen.getByRole("dialog"));
  await waitFor(() => expect(changes()).toHaveLength(1));
  expect(changes()[0]!.args).toEqual({ plugin: "spotify", settings: {} });
});

test("a field's suggestions come from its plugin, with the connection whose secrets fill in", async () => {
  listed = [
    conn("webcam", {
      plugin: "webcam",
      name: "Webcam",
      settings: { values: { name: "Desk" }, secrets_set: [] },
    }),
  ];
  render(<Connections />);
  await screen.findByText("Webcam");
  press("Change settings", row("Webcam"));
  const dialog = await screen.findByRole("dialog");
  press("Suggestions", dialog);
  fireEvent.click(
    await screen.findByRole("option", { name: /C270 HD WEBCAM/ }),
  );

  expect(calls.find((c) => c.op === "connections.suggest")?.args).toEqual({
    plugin: "webcam",
    path: ["device"],
    settings: { name: "Desk" },
    id: "webcam",
  });
  await waitFor(() =>
    expect(
      (within(dialog).getByLabelText("Camera") as HTMLInputElement).value,
    ).toBe(CAMERA.value),
  );
});

test("a connection whose plugin is gone can still be removed", async () => {
  listed = [conn("hue", { plugin: "hue", name: "Hue" })];
  render(<Connections />);
  expect(await screen.findByText("Its plugin is not installed.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change settings" })).toBeNull();
  press("Remove", row("Hue"));
  press("Remove", await screen.findByRole("alertdialog"));
  await waitFor(() =>
    expect(changes()).toMatchObject([
      { op: "connections.remove", args: { id: "hue" } },
    ]),
  );
});

test("an entity is shown to guests, hidden, or left to the plugin", async () => {
  listed = [conn("tapo", { guests: { strip: false } })];
  useHub.setState({
    entities: {
      "tapo.light": light("tapo.light", "Desk lamp", true),
      "tapo.strip": light("tapo.strip", "Strip", false),
    },
    order: ["tapo.light", "tapo.strip"],
  });
  render(<Connections />);
  await screen.findByText("TP-Link Tapo");
  press("What guests see", row("TP-Link Tapo"));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByRole("combobox", { name: "Guests and Strip" })
      .textContent,
  ).toBe("Hidden");
  expect(
    within(dialog).getByRole("combobox", { name: "Guests and Desk lamp" })
      .textContent,
  ).toBe("Plugin's choice");

  fireEvent.keyDown(
    within(dialog).getByRole("combobox", { name: "Guests and Desk lamp" }),
    { key: "Enter" },
  );
  fireEvent.click(await screen.findByRole("option", { name: "Hidden" }));
  await waitFor(() =>
    expect(changes()).toMatchObject([
      {
        op: "connections.set_guests",
        args: { entity: "tapo.light", guests: false },
      },
    ]),
  );

  fireEvent.keyDown(
    screen.getByRole("combobox", { name: "Guests and Strip" }),
    { key: "Enter" },
  );
  fireEvent.click(
    await screen.findByRole("option", { name: "Plugin's choice" }),
  );
  await waitFor(() => expect(changes()).toHaveLength(2));
  expect(changes()[1]!.args).toEqual({ entity: "tapo.strip", guests: null });
  await waitFor(() =>
    expect(
      screen.getByRole("combobox", { name: "Guests and Strip" }).textContent,
    ).toBe("Plugin's choice"),
  );
});

const spotify = (extra: Partial<ConnectionAdminOut> = {}) =>
  conn("spotify", {
    plugin: "spotify",
    name: "Spotify",
    settings: { values: {}, secrets_set: [] },
    setup: [CONNECT, FORGET],
    ...extra,
  });

test("a setup action is a button named by its description; an OpenUrl result opens in the browser", async () => {
  listed = [
    spotify({ health: { level: "degraded", problem: "no account connected" } }),
  ];
  render(<Connections />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Connect your Spotify account" }),
  );
  await waitFor(() => expect(leave).toHaveBeenCalledWith(LOGIN.url));
  expect(changes()).toEqual([
    { target: "spotify", op: "spotify.connect", args: {}, confirmed: false },
  ]);
});

test("a setup action that returns nothing says it is done", async () => {
  listed = [spotify()];
  render(<Connections />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Forget the saved devices" }),
  );
  await waitFor(() =>
    expect(useHub.getState().notices[0]?.text).toBe(
      "Done: Forget the saved devices",
    ),
  );
  expect(leave).not.toHaveBeenCalled();
});

test("a URL that is not a web page does not open", async () => {
  listed = [spotify({ setup: [SCRIPT] })];
  render(<Connections />);
  fireEvent.click(await screen.findByRole("button", { name: "Run a script" }));
  await waitFor(() =>
    expect(useHub.getState().notices[0]?.text).toBe(
      "Run a script: the plugin gave an address that is not a web page.",
    ),
  );
  expect(leave).not.toHaveBeenCalled();
});

test("a connection that does not run offers no setup action", async () => {
  listed = [
    spotify({ status: "error", health: { level: "error", problem: "down" } }),
    spotify({ id: "spotify_2", enabled: false, status: "stopped" }),
    conn("tapo"),
  ];
  render(<Connections />);
  await screen.findByText("TP-Link Tapo");
  expect(
    screen.queryByRole("button", { name: "Connect your Spotify account" }),
  ).toBeNull();
});

test("a refused setup action stays on the screen and tells the person why", async () => {
  failing = CONNECT.op;
  listed = [spotify()];
  render(<Connections />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Connect your Spotify account" }),
  );
  await waitFor(() =>
    expect(useHub.getState().notices[0]?.text).toContain("bad host"),
  );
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
  await waitFor(() =>
    expect(changes()).toMatchObject([
      {
        op: "connections.set_guests",
        args: { entity: "tapo.old_bulb", guests: null },
      },
    ]),
  );
  await waitFor(() =>
    expect(within(dialog).queryByText("No longer there")).toBeNull(),
  );
});
