import { expect, test } from "vitest";
import { fieldText, parseField, setupChange, setupFields } from "./setupForm";

// Shaped like pydantic's schema for a Tapo-like setup.
const SCHEMA = {
  type: "object",
  required: ["username"],
  properties: {
    username: { type: "string", format: "password", writeOnly: true, description: "Account email" },
    token: { anyOf: [{ type: "string", format: "password", writeOnly: true }, { type: "null" }], default: null },
    hosts: { type: "array", items: { type: "string", format: "ipv4" }, default: [] },
    poll_seconds: { type: "integer", default: 15 },
    unit: { enum: ["celsius", "fahrenheit"], type: "string", default: "celsius" },
    name: { anyOf: [{ type: "string" }, { type: "null" }], default: null },
    loud: { type: "boolean", default: false },
  },
};

test("fields come from the schema, with secrets and nullables recognised", () => {
  const fields = setupFields(SCHEMA, ["username", "token"]);
  const kinds = Object.fromEntries(fields.map((f) => [f.name, f.kind]));
  expect(kinds).toEqual({
    username: "secret",
    token: "secret",
    hosts: "json",
    poll_seconds: "integer",
    unit: "select",
    name: "text",
    loud: "boolean",
  });
  const name = fields.find((f) => f.name === "name")!;
  expect(name.nullable).toBe(true);
  expect(fields.find((f) => f.name === "username")!.required).toBe(true);
  expect(fields.find((f) => f.name === "unit")!.options).toEqual(["celsius", "fahrenheit"]);
});

test("secrets never show; JSON fields show as JSON", () => {
  const [username, , hosts] = setupFields(SCHEMA, ["username", "token"]);
  expect(fieldText(username!, "me@example.com")).toBe("");
  expect(fieldText(hosts!, ["10.0.0.5"])).toBe('[\n  "10.0.0.5"\n]');
});

test("typed values parse, or name the field that doesn't", () => {
  const fields = setupFields(SCHEMA, ["username"]);
  const poll = fields.find((f) => f.name === "poll_seconds")!;
  expect(parseField(poll, "30")).toEqual({ ok: true, value: 30 });
  expect(parseField(poll, "3.5")).toEqual({ ok: false, error: "poll_seconds" });
  expect(parseField(poll, " ")).toEqual({ ok: true, empty: true });
});

test("a change has only what was touched and differs; cleared fields are unset", () => {
  const fields = setupFields(SCHEMA, ["username", "token"]);
  const stored = { hosts: ["10.0.0.5"], poll_seconds: 15, name: "Home" };
  const change = setupChange(
    fields,
    { username: "", token: "new", hosts: '["10.0.0.5"]', poll_seconds: "20", name: "", unit: "x" },
    stored,
  );
  expect(change).toEqual({
    settings: { token: "new", poll_seconds: 20, unit: "x" },
    unset: ["name"], // an empty secret keeps its value; an empty plain field goes back to default
    invalid: [],
  });
  expect(setupChange(fields, { hosts: "[oops" }, stored).invalid).toEqual(["hosts"]);
});

test("text fields carry the plugin's suggestions, and stay free text", () => {
  const schema = {
    properties: {
      device: {
        type: "string",
        default: "/dev/video0",
        suggestions: [{ value: "/dev/v4l/by-path/usb-1", label: "C270 HD WEBCAM (USB 1)" }, { bad: 1 }],
      },
    },
  };
  const [f] = setupFields(schema, []);
  expect(f!.kind).toBe("text");
  expect(f!.suggestions).toEqual([{ value: "/dev/v4l/by-path/usb-1", label: "C270 HD WEBCAM (USB 1)" }]);
});
