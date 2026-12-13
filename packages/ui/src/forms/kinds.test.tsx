import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeHost } from "../testing";
import {
  choice,
  draw,
  fieldOf,
  input,
  list,
  number,
  pluginForm,
  refused,
  save,
  secret,
  sent,
  slot,
  spec,
  text,
  type,
} from "./fixtures";

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

const group = (name: string) => within(screen.getByRole("group", { name }));
const press = (
  name: string,
  around: Pick<typeof screen, "getByRole"> = screen,
) => fireEvent.click(around.getByRole("button", { name }));

describe("SchemaForm secrets", () => {
  const login = spec([
    slot("username", secret()),
    slot("password", secret({ help: "The account's password" })),
  ]);

  it("keeps a secret the hub holds: one line, Saved, and nothing sent", async () => {
    draw(login, {}, ["username", "password"]);
    const password = group("password");
    expect(password.getByText("Saved")).toBeTruthy();
    expect(screen.getByText("The account's password").id).toBe(
      screen
        .getByRole("group", { name: "password" })
        .getAttribute("aria-describedby"),
    );
    expect(screen.queryByText("Default")).toBeNull();
    expect(await save()).toEqual({});
  });

  it("replaces a held secret, and goes back to keeping it", async () => {
    draw(login, {}, ["username", "password"]);
    press("Replace", group("password"));
    expect(input("password").type).toBe("password");
    type("password", "hunter3");
    expect(await save()).toEqual({ password: "hunter3" });

    press("Keep the saved value");
    expect(group("password").getByText("Saved")).toBeTruthy();
    expect(await save()).toEqual({});
  });

  it("keeps a held secret when its Replace is left empty", async () => {
    draw(login, {}, ["username", "password"]);
    press("Replace", group("password"));
    expect(await save()).toEqual({});
  });

  it("asks for a required secret that the hub does not hold", async () => {
    draw(login, {}, ["username"]);
    expect(input("password").value).toBe("");
    await refused("Required");
    type("password", "hunter2");
    expect(await save()).toEqual({ password: "hunter2" });
  });

  it("draws a multiline secret as a textarea", () => {
    draw(
      spec([
        slot("key", secret({ multiline: true, nullable: true }), {
          default: null,
        }),
      ]),
    );
    expect(input("key").tagName).toBe("TEXTAREA");
  });

  it("disconnects LG TV's pairing key, though null is its default, and undoes it", async () => {
    draw(pluginForm("lgtv"), { host: "10.0.0.20" }, ["client_key"]);
    const key = group("Pairing");
    expect(key.getByText("Connected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
    expect(input("Developer Mode token").type).toBe("password"); // not held: typed
    press("Disconnect", key);
    expect(key.getByText("Disconnected on save")).toBeTruthy();
    expect(await save()).toEqual({ host: "10.0.0.20", client_key: null });

    press("Undo", key);
    expect(key.getByText("Connected")).toBeTruthy();
    expect(await save()).toEqual({ host: "10.0.0.20" });
  });

  it("shows a managed secret's state and disconnects it", async () => {
    const form = spec([
      slot("account", secret({ managed: true, nullable: true }), {
        default: null,
      }),
    ]);
    const { unmount } = draw(form, {}, []);
    expect(group("account").getByText("Not connected")).toBeTruthy();
    expect(group("account").queryByRole("button")).toBeNull();
    unmount();

    draw(form, {}, ["account"]);
    const account = group("account");
    expect(account.getByText("Connected")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    press("Disconnect", account);
    expect(account.getByText("Disconnected on save")).toBeTruthy();
    expect(await save()).toEqual({ account: null });
  });

  it("counts a held secret in a collapsed group only once it is replaced or cleared", () => {
    const advanced = { title: "Advanced", collapsed: true };
    draw(
      spec([
        slot("key", secret({ nullable: true }), {
          default: null,
          group: advanced,
        }),
        slot("token", secret({ nullable: true }), {
          default: null,
          group: advanced,
        }),
      ]),
      {},
      ["key", "token"],
    );
    const group = screen.getByRole("button", { name: /Advanced/ });
    expect(group.textContent).not.toContain("Changed");
    fireEvent.click(group);
    press("Clear", within(screen.getByRole("group", { name: "key" })));
    press("Replace", within(screen.getByRole("group", { name: "token" })));
    fireEvent.click(group);
    expect(group.textContent).toContain("Changed: 1"); // a Replace not yet typed keeps it
    fireEvent.click(group);
    type("token", "t0k3n");
    fireEvent.click(group);
    expect(group.textContent).toContain("Changed: 2");
  });
});

describe("SchemaForm choices", () => {
  it("draws up to 4 options as a toggle group, and keeps a number a number", async () => {
    draw(pluginForm("weather"), { latitude: 37.98, longitude: 23.73 });
    const unit = within(
      screen.getByRole("radiogroup", { name: "Temperature unit" }),
    );
    expect(
      unit.getByRole("radio", { name: "°C" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText("default °C")).toBeTruthy();
    expect(fieldOf("Name").queryByText("Default")).toBeTruthy();
    fireEvent.click(unit.getByRole("radio", { name: "°F" }));
    expect(await save()).toEqual({
      latitude: 37.98,
      longitude: 23.73,
      temperature_unit: "fahrenheit",
    });
  });

  it("sends an option's value with its type", async () => {
    draw(
      spec([
        slot("level", choice([1, 2]), { default: 1 }),
        slot("mode", choice(["1", "2"])),
        slot("lit", choice([true, "true"])),
      ]),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "level" })).getByRole(
        "radio",
        { name: "2" },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "mode" })).getByRole(
        "radio",
        { name: "1" },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "lit" })).getAllByRole(
        "radio",
        { name: "TRUE" },
      )[0]!,
    );
    expect(await save()).toEqual({ level: 2, mode: "1", lit: true });
  });

  it("asks for a required choice, and offers None for a nullable one", async () => {
    draw(
      spec([
        slot("mode", choice(["eco", "boost"])),
        slot("fan", choice(["low", "high"], { nullable: true }), {
          default: "low",
        }),
      ]),
    );
    await refused("Required");
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "mode" })).getByRole(
        "radio",
        { name: "ECO" },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "fan" })).getByRole(
        "radio",
        { name: "None" },
      ),
    );
    expect(await save()).toEqual({ mode: "eco", fan: null });
  });

  it("draws up to 15 options as chips that wrap, never a Select", async () => {
    draw(spec([slot("room", choice(["hall", "den", "lab", "bath", "loft"]))]));
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "room" })).getByRole(
        "radio",
        { name: "LAB" },
      ),
    );
    expect(await save()).toEqual({ room: "lab" });
  });

  it("draws more than 15 options as a searchable Combobox", async () => {
    const zones = Array.from({ length: 20 }, (_, i) => `zone${i}`);
    draw(spec([slot("zone", choice(zones), { default: "zone0" })]));
    expect(screen.getByRole("combobox", { name: "zone" }).textContent).toBe(
      "ZONE0",
    );
    fireEvent.click(screen.getByRole("combobox", { name: "zone" }));
    fireEvent.change(await screen.findByPlaceholderText("Search…"), {
      target: { value: "zone17" },
    });
    fireEvent.click(await screen.findByRole("option", { name: "ZONE17" }));
    expect(await save()).toEqual({ zone: "zone17" });
  });

  it("opens a stored value that is no option as JSON, and keeps it", async () => {
    draw(spec([slot("mode", choice(["eco", "boost"]))]), { mode: "turbo" });
    expect(input("mode").value).toBe('"turbo"');
    expect(await save()).toEqual({ mode: "turbo" });
  });
});

describe("SchemaForm lists", () => {
  it("adds and removes plain values as chips", async () => {
    draw(pluginForm("tapo"), {
      username: "me@example.org",
      password: "hunter2",
    });
    type("Addresses", "10.0.0.31");
    fireEvent.keyDown(input("Addresses"), { key: "Enter" });
    type("Addresses", "10.0.0.32");
    fireEvent.blur(input("Addresses"));
    type("Addresses", "10.0.0.33");
    fireEvent.keyDown(input("Addresses"), { key: "," });
    press("Remove 10.0.0.32");
    expect(await save()).toEqual({
      username: "me@example.org",
      password: "hunter2",
      hosts: ["10.0.0.31", "10.0.0.33"],
    });
  });

  it("empties Kubernetes' ignore_alerts: an empty list is a value", async () => {
    draw(pluginForm("k8s"), { server: "https://10.42.0.232:6443" }, ["token"]);
    expect(fieldOf("Ignored alerts").getByText("Default")).toBeTruthy();
    press("Remove Watchdog");
    press("Remove InfoInhibitor");
    expect(await save()).toEqual({
      server: "https://10.42.0.232:6443",
      ignore_alerts: [],
    });
  });

  it("checks each item, the number of items and that they differ", async () => {
    draw(
      spec([
        slot(
          "ports",
          list(number({ integer: true }), {
            min_items: 1,
            max_items: 2,
            unique: true,
          }),
        ),
      ]),
      { ports: [80] },
    );
    expect(fieldOf("ports").getByText("Items: 1–2")).toBeTruthy();
    type("ports", "x");
    fireEvent.keyDown(input("ports"), { key: "Enter" });
    await refused("Item 2: Not a number");
    press("Remove x");
    type("ports", "80");
    fireEvent.keyDown(input("ports"), { key: "Enter" });
    expect(await screen.findByText("Each item only once")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove 80" })[0]!);
    press("Remove 80");
    expect(await screen.findByText("Items: at least 1")).toBeTruthy();
    type("ports", "8080");
    fireEvent.keyDown(input("ports"), { key: "Enter" });
    expect(await save()).toEqual({ ports: [8080] });
  });

  it("draws a list of choices as a checkbox group", async () => {
    const days = list(
      choice(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    );
    draw(
      spec([
        slot("days", days, { default: ["sat", "sun"] }),
        slot("tags", list(text()), { default: [] }),
      ]),
    );
    const boxes = within(screen.getByRole("group", { name: "days" }));
    expect(
      boxes
        .getAllByRole("checkbox")
        .filter((b) => b.getAttribute("aria-checked") === "true"),
    ).toHaveLength(2);
    fireEvent.click(boxes.getByRole("checkbox", { name: "SUN" }));
    fireEvent.click(boxes.getByRole("checkbox", { name: "MON" }));
    expect(await save()).toEqual({ days: ["mon", "sat"] });
  });

  it("draws a long list of choices as a multi-select Combobox", async () => {
    const zones = Array.from({ length: 20 }, (_, i) => `zone${i}`);
    draw(spec([slot("zones", list(choice(zones)), { default: [] })]), {
      zones: ["zone3"],
    });
    fireEvent.click(screen.getByRole("combobox", { name: "zones" }));
    fireEvent.click(await screen.findByRole("option", { name: "ZONE1" }));
    fireEvent.click(screen.getByRole("option", { name: "ZONE3" }));
    fireEvent.click(screen.getByRole("option", { name: "ZONE5" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "zones" }).textContent).toBe(
        "ZONE1, ZONE5",
      ),
    );
    expect(await save()).toEqual({ zones: ["zone1", "zone5"] });
  });
});
