import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConnectionOut, PluginOut } from "@shelter/sdk/v1";
import { useHub } from "../core/hub";
import { Connections } from "./Connections";

const SPOTIFY: PluginOut = {
  id: "spotify", name: "Spotify", version: "0.1.0", oauth: true, connections: ["spotify", "spotify_work"],
  secret_fields: ["refresh_token"],
  setup: {
    type: "object", required: ["client_id"],
    properties: {
      client_id: { type: "string", description: "Your Spotify developer app's client id" },
      refresh_token: { anyOf: [{ type: "string", format: "password", writeOnly: true }, { type: "null" }] },
    },
  },
};

const conn = (id: string, extra: Partial<ConnectionOut> = {}): ConnectionOut => ({
  id, plugin: "spotify", name: "Spotify", enabled: true, editable: true, status: "running",
  health: { status: "ok", message: "" }, account: "connected", settings: { client_id: "app" }, secrets: ["refresh_token"],
  ...extra,
});

let sent: { method: string; url: string; body: unknown }[] = [];

beforeEach(() => {
  useHub.getState().setLocale("en");
  sent = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    sent.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const body =
      url === "/api/connections"
        ? method === "GET"
          ? [conn("spotify"), conn("spotify_work", { account: "disconnected" }), conn("screen", { editable: false, account: null })]
          : conn("spotify_3")
        : url === "/api/plugins"
          ? [SPOTIFY]
          : conn("spotify_work");
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
});
afterEach(() => vi.restoreAllMocks());

test("each connection shows its account and can be changed; secrets are never filled in", async () => {
  render(<Connections />);
  expect(await screen.findByText("· spotify_work")).toBeTruthy();
  expect(screen.queryByText("· screen")).toBeNull(); // built in: nothing to change here
  expect(screen.getAllByText("Connect")).toHaveLength(1); // spotify_work isn't connected yet

  fireEvent.click(screen.getAllByText("Edit")[1]!);
  const clientId = screen.getByDisplayValue("app");
  const token = screen.getByPlaceholderText("set (type to change)");
  expect((token as HTMLInputElement).value).toBe("");
  fireEvent.change(clientId, { target: { value: "other-app" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(sent.some((r) => r.method === "PATCH")).toBe(true));
  expect(sent.find((r) => r.method === "PATCH")).toEqual({
    method: "PATCH",
    url: "/api/connections/spotify_work",
    body: { settings: { client_id: "other-app" }, unset: [] },
  });
});

test("adding a connection sends the plugin, the id and its settings", async () => {
  render(<Connections />);
  fireEvent.click(await screen.findByText("Add a connection"));
  fireEvent.change(screen.getByPlaceholderText("spotify_2"), { target: { value: "spotify_3" } });
  const inputs = screen.getAllByRole("textbox");
  fireEvent.change(inputs[inputs.length - 1]!, { target: { value: "app3" } });
  fireEvent.click(screen.getByText("Add"));
  await waitFor(() => expect(sent.some((r) => r.method === "POST")).toBe(true));
  expect(sent.find((r) => r.method === "POST")!.body).toEqual({
    plugin: "spotify",
    id: "spotify_3",
    settings: { client_id: "app3" },
  });
});
