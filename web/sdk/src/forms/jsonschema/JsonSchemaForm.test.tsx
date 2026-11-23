import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeHost } from "../../testing";
import { inputText, parseText, JsonSchemaForm, schemaFields, type JsonSchema, type Values } from "./index";

// Shaped like pydantic's schemas for the Tapo, PipeWire and Spotify settings.
const TAPO: JsonSchema = {
  additionalProperties: false,
  properties: {
    username: { description: "Tapo account email", title: "Username", type: "string", writeOnly: true },
    password: { description: "Tapo account password", title: "Password", type: "string", writeOnly: true },
    mac: { pattern: "^[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}$", title: "Mac", type: "string" },
    host: { anyOf: [{ format: "ipv4", type: "string" }, { type: "null" }], default: null, title: "Host" },
    poll_seconds: { default: 15, maximum: 300, minimum: 5, title: "Poll Seconds", type: "integer" },
  },
  required: ["username", "password", "mac"],
  title: "TapoSettings",
  type: "object",
};

const OUTPUTS: JsonSchema = {
  $defs: {
    Output: {
      properties: {
        id: { pattern: "^[a-z][a-z0-9_]*$", title: "Id", type: "string" },
        name: { minLength: 1, title: "Name", type: "string" },
        sink: { anyOf: [{ type: "string" }, { type: "null" }], default: null, title: "Sink" },
      },
      required: ["id", "name"],
      title: "Output",
      type: "object",
    },
    Retry: {
      properties: { tries: { default: 3, title: "Tries", type: "integer" } },
      title: "Retry",
      type: "object",
    },
  },
  properties: {
    outputs: { items: { $ref: "#/$defs/Output" }, minItems: 1, title: "Outputs", type: "array" },
    players: { items: { type: "string" }, title: "Players", type: "array" },
    retry: { $ref: "#/$defs/Retry" },
    mode: { enum: ["fast", "quiet"], title: "Mode", type: "string" },
    other_devices: { default: true, title: "Other Devices", type: "boolean" },
    labels: { additionalProperties: { type: "string" }, title: "Labels", type: "object" },
    device: { title: "Device", type: "string", default: "/dev/video0", suggestions: [{ value: "usb-1", label: "Logitech C920" }] },
  },
  required: ["outputs"],
  type: "object",
};

let sent: Values[] = [];
const submit = (v: Values) => void sent.push(v);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const field = (name: RegExp | string) => screen.getByLabelText(name);
const type = (name: RegExp | string, value: string) => fireEvent.change(field(name), { target: { value } });

beforeEach(() => {
  sent = [];
  fakeHost();
});

describe("schemaFields", () => {
  it("reads each field kind, nullable fields, rules and $ref'd models", () => {
    const tapo = schemaFields(TAPO);
    expect(tapo.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["username", "secret", true],
      ["password", "secret", true],
      ["mac", "text", true],
      ["host", "text", false],
      ["poll_seconds", "integer", false],
    ]);
    expect(tapo[3]!.nullable).toBe(true);
    expect(tapo[4]!.rules).toEqual({ minimum: 5, maximum: 300 });

    const [outputs, players, retry, mode, other, labels, device] = schemaFields(OUTPUTS);
    expect(outputs!.kind).toBe("objects");
    expect(outputs!.fields.map((f) => f.name)).toEqual(["id", "name", "sink"]);
    expect(players!.kind).toBe("list");
    expect(retry!.kind).toBe("object");
    expect(retry!.fields[0]!.default).toBe(3);
    expect(mode!.options).toEqual(["fast", "quiet"]);
    expect(other!.kind).toBe("boolean");
    expect(labels!.kind).toBe("json");
    expect(device!.suggestions).toEqual([{ value: "usb-1", label: "Logitech C920" }]);
  });
});

describe("parseText", () => {
  const [, , mac, host, poll] = schemaFields(TAPO);
  it("reads typed text by kind and refuses what does not fit", () => {
    expect(parseText(poll!, " 30 ")).toEqual({ ok: true, value: 30 });
    expect(parseText(poll!, "3.5")).toEqual({ ok: false, error: { key: "form.integer" } });
    expect(parseText(poll!, "2")).toEqual({ ok: false, error: { key: "form.min", vars: { min: 5 } } });
    expect(parseText(mac!, "nope")).toEqual({ ok: false, error: { key: "form.pattern" } });
    expect(parseText(mac!, "")).toEqual({ ok: false, error: { key: "form.required" } });
    expect(parseText(host!, "")).toEqual({ ok: true, value: undefined });
  });
  it("an emptied list is sent as empty only when its default has items", () => {
    const list = { ...schemaFields(OUTPUTS)[1]!, default: ["spotify.pc"] };
    expect(parseText(list, "")).toEqual({ ok: true, value: [] });
    expect(parseText({ ...list, default: [] }, "")).toEqual({ ok: true, value: undefined });
  });
  it("shows nested values as JSON and never a secret", () => {
    const [username] = schemaFields(TAPO);
    const [outputs] = schemaFields(OUTPUTS);
    expect(inputText(username!, "me@example.com")).toBe("");
    expect(inputText(outputs!, [{ id: "a" }])).toBe('[\n  {\n    "id": "a"\n  }\n]');
    expect(parseText(outputs!, '[{"id": "a"}]')).toEqual({ ok: true, value: [{ id: "a" }] });
  });
});

describe("JsonSchemaForm", () => {
  it("refuses bad input and says why", async () => {
    render(<JsonSchemaForm schema={TAPO} onSubmit={submit} />);
    type(/Mac/, "not a mac");
    type(/Poll Seconds/, "3");
    save();
    expect(await screen.findByText("Not in the expected form")).toBeTruthy();
    expect(screen.getByText("At least 5")).toBeTruthy();
    expect(screen.getAllByText("Required")).toHaveLength(2); // both secrets: none stored
    expect(sent).toEqual([]);
  });

  it("adds: sends what was typed, and no default the person left alone", async () => {
    render(<JsonSchemaForm schema={TAPO} onSubmit={submit} />);
    expect((field(/Poll Seconds/) as HTMLInputElement).value).toBe("15");
    type(/Username/, "me@example.com");
    type(/Password/, "hunter2");
    type(/Mac/, "AA:BB:CC:DD:EE:FF");
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ username: "me@example.com", password: "hunter2", mac: "AA:BB:CC:DD:EE:FF" });
  });

  it("changes: keeps a stored secret left empty, sends the stored values and only the changed fields", async () => {
    const stored = { mac: "AA:BB:CC:DD:EE:FF", poll_seconds: 30, gone: "dropped: the plugin no longer takes it" };
    render(<JsonSchemaForm schema={TAPO} stored={stored} secretsSet={["username", "password"]} onSubmit={submit} />);
    expect((field(/Password/) as HTMLInputElement).placeholder).toBe("Set (type to change)");
    type(/Poll Seconds/, "60");
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ mac: "AA:BB:CC:DD:EE:FF", poll_seconds: 60 });
  });

  it("a cleared field goes back to its default; a typed secret is sent", async () => {
    const stored = { mac: "AA:BB:CC:DD:EE:FF", poll_seconds: 30 };
    render(<JsonSchemaForm schema={TAPO} stored={stored} secretsSet={["username", "password"]} onSubmit={submit} />);
    type(/Poll Seconds/, "");
    type(/Password/, "new secret");
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ mac: "AA:BB:CC:DD:EE:FF", password: "new secret" });
  });

  it("edits nested models, lists, choices, switches and suggestions", async () => {
    render(<JsonSchemaForm schema={OUTPUTS} stored={{ players: ["spotify.pc"] }} onSubmit={submit} />);
    save();
    expect(await screen.findByText("Items: at least 1")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0]!);
    const item = within(screen.getByRole("group", { name: "Outputs 1" }));
    fireEvent.change(item.getByLabelText(/Id/), { target: { value: "headset" } });
    fireEvent.change(item.getByLabelText(/Name/), { target: { value: "Headset" } });
    fireEvent.change(item.getByLabelText(/Sink/), { target: { value: "alsa_output.usb" } });

    type(/Players/, "spotify.pc\n\nscreen.tv ");
    type(/Tries/, "5");
    fireEvent.click(screen.getByRole("switch", { name: "Other Devices" }));

    fireEvent.keyDown(screen.getByRole("combobox", { name: /Mode/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "quiet" }));

    fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
    fireEvent.click(await screen.findByRole("option", { name: /Logitech C920/ }));
    expect((field(/^Device/) as HTMLInputElement).value).toBe("usb-1");

    type(/Labels/, '{"a": "b"}');
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      outputs: [{ id: "headset", name: "Headset", sink: "alsa_output.usb" }],
      players: ["spotify.pc", "screen.tv"],
      retry: { tries: 5 },
      mode: "quiet",
      other_devices: false,
      labels: { a: "b" },
      device: "usb-1",
    });
  });

  it("names choices by their suggestions, and gives `bool | None` three states", async () => {
    const schema: JsonSchema = {
      type: "object",
      properties: {
        light: { type: "string", title: "Light", enum: ["tapo.strip", "tapo.bulb"], suggestions: [{ value: "tapo.bulb", label: "Bulb" }] },
        on: { anyOf: [{ type: "boolean" }, { type: "null" }], default: null, title: "On" },
        dim: { anyOf: [{ type: "boolean" }, { type: "null" }], default: null, title: "Dim" },
        fade: { anyOf: [{ type: "boolean" }, { type: "null" }], default: true, title: "Fade" },
      },
    };
    const pick = async (name: RegExp, option: string) => {
      fireEvent.keyDown(screen.getByRole("combobox", { name }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("option", { name: option }));
    };
    render(<JsonSchemaForm schema={schema} stored={{ dim: true }} onSubmit={submit} />);
    expect(screen.getByRole("combobox", { name: /Dim/ }).textContent).toBe("Yes");
    await pick(/Light/, "Bulb");
    await pick(/^On/, "No");
    await pick(/Dim/, "—");
    fireEvent.keyDown(screen.getByRole("combobox", { name: /Fade/ }), { key: "Enter" });
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Yes", "No"]); // empty is its default
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ light: "tapo.bulb", on: false });
  });

  it("refuses a bad item inside a list, and removes an item", async () => {
    render(<JsonSchemaForm schema={OUTPUTS} stored={{ outputs: [{ id: "Bad Id", name: "A" }, { id: "b", name: "B" }] }} onSubmit={submit} />);
    save();
    expect(await screen.findByText("Not in the expected form")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Outputs 1" })).getByRole("button", { name: "Remove" }));
    save();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ outputs: [{ id: "b", name: "B" }] });
  });

  it("stays as it is while a save runs and after it fails", async () => {
    let fail: (err: Error) => void = () => undefined;
    const onSubmit = vi.fn(() => new Promise((_, reject) => (fail = reject)));
    render(<JsonSchemaForm schema={TAPO} stored={{ mac: "AA:BB:CC:DD:EE:FF" }} secretsSet={["username", "password"]} onSubmit={onSubmit} />);
    save();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true));
    await act(async () => fail(new Error("refused")));
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", false);
    expect((field(/Mac/) as HTMLInputElement).value).toBe("AA:BB:CC:DD:EE:FF");
  });
});
