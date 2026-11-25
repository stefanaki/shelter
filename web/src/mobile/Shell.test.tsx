import { LampIcon } from "@phosphor-icons/react";
import { useOpenPage, type PluginUi } from "@shelter/sdk";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { parseRoute } from "../core/router";
import { bundle, connection, synced, thing, type Thing } from "../core/testing";
import { resetDashboard } from "../dashboard/store";
import { useDetail } from "../host/Detail";
import { setLocalUis } from "../host/loader";
import { Shell } from "./App";
import { usePalette } from "./Palette";

const DESK = thing("tapo.desk", { on: true }, { name: "Desk lamp", types: ["tapo.light"], guests: true });
const CLUSTER = connection("k8s", { ui: { ...bundle("k8s"), pages: [{ id: "cluster", title: "Cluster", icon: "hard-drives", guests: true }] } });

function hub(role: "owner" | "guest", things: Thing[] = [DESK], connections = [connection("tapo"), CLUSTER]) {
  act(() => {
    useHub.getState().handle({ type: "hello", client: { id: "c1", name: "phone", role, created_at: 0, last_seen_at: null }, version: "1", locale: "en" });
    for (const message of synced(things, connections)) useHub.getState().handle(message);
  });
}

beforeEach(() => {
  localStorage.clear();
  resetDashboard();
  setLocalUis({});
  useDetail.getState().close();
  usePalette.getState().setOpen(false);
  useHub.getState().setLocale("en");
});

afterEach(() => {
  useConnectionForTests(null);
  useAgent.setState(useAgent.getInitialState(), true);
});

describe("the command palette", () => {
  const openPalette = () => fireEvent.keyDown(window, { key: "k", metaKey: true });
  const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/Search pages/), { target: { value: text } });
  const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

  test("finds a page and an entity, whose detail it opens", () => {
    hub("owner");
    render(<Shell route={parseRoute("#/settings")} />);
    openPalette();
    search("clus");
    expect(options()).toContain("Cluster");
    search("desk");
    expect(options()).toContain("Desk lamp");
    fireEvent.click(screen.getByRole("option", { name: "Desk lamp" }));
    expect(useDetail.getState().entity).toBe("tapo.desk");
  });

  test("hides owner-only entries from a guest", () => {
    hub("guest");
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    expect(options()).toEqual(expect.arrayContaining(["Home", "Cluster", "Desk lamp"]));
    expect(options()).not.toContain("Settings");
    hub("owner");
    expect(options()).toContain("Settings");
  });

  test("asks the assistant, for an owner while an agent connection runs", () => {
    const sent: unknown[] = [];
    useConnectionForTests({ send: (message) => sent.push(message) > 0, call: () => Promise.resolve(null) });
    const connections = [connection("tapo"), CLUSTER, connection("agent")];
    hub("guest", [DESK], connections);
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    expect(options().some((o) => o?.startsWith("Ask"))).toBe(false);
    hub("owner");
    expect(options().some((o) => o?.startsWith("Ask"))).toBe(false);
    hub("owner", [DESK], connections);
    expect(options()).toEqual(expect.arrayContaining(["Settings", "Ask the assistant"]));

    search("dim the lights");
    fireEvent.click(screen.getByRole("option", { name: "Ask “dim the lights”" }));
    expect(location.hash).toBe("#/chat");
    expect(sent).toEqual([expect.objectContaining({ channel: "agent.chat", do: "ask", text: "dim the lights" })]);
    expect(useAgent.getState().turns.map((t) => t.request)).toEqual(["dim the lights"]);
  });

  test("draws an entity with the icon of its entry", async () => {
    const Tapo: PluginUi = { entities: { "tapo.light": { icon: () => LampIcon } } };
    setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
    hub("owner");
    render(<Shell route={parseRoute("#/settings")} />);
    openPalette();
    search("desk");
    const option = screen.getByRole("option", { name: "Desk lamp" });
    await waitFor(() => expect(option.querySelector("svg")?.innerHTML).toBe(lampSvg()));
  });
});

/** The lamp icon's drawing, apart from the box any entity without an icon gets. */
function lampSvg(): string {
  const { container } = render(<LampIcon aria-hidden />);
  const svg = container.querySelector("svg")!.innerHTML;
  container.remove();
  return svg;
}

test("a card opens its connection's page at a place in it, closing the detail it is in", async () => {
  const Tapo: PluginUi = { entities: { "tapo.light": { card: () => <OpenButton /> } } };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner");
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "open" }));
  expect(location.hash).toBe("#/page/tapo.cluster/pods");
  expect(useDetail.getState().entity).toBeNull();
});

test("the detail opens once the plugin's UI is in, at the entry's size", async () => {
  const Tapo: PluginUi = { entities: { "tapo.light": { card: () => null, detail: () => <p>full controls</p>, detailSize: "fixed" } } };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner");
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  expect(screen.queryByRole("dialog")).toBeNull(); // the UI is still loading

  const dialog = await screen.findByRole("dialog", { name: "Desk lamp" });
  expect(within(dialog).getByText("full controls")).toBeTruthy();
  expect(dialog.getAttribute("data-size")).toBe("fixed");
});

function OpenButton() {
  const open = useOpenPage();
  return <button onClick={() => open("cluster", ["pods"])}>open</button>;
}

test("a detail closes when the view under it changes (Back)", () => {
  hub("owner");
  const { rerender } = render(<Shell route={parseRoute("#/page/k8s.cluster/pod/web%201")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  rerender(<Shell route={parseRoute("#/")} />);
  expect(useDetail.getState().entity).toBeNull();
});

test("a page shows its title in the header, with its connection's when another shows it too", () => {
  hub("owner");
  const { rerender } = render(<Shell route={parseRoute("#/page/k8s.cluster")} />);
  expect(within(screen.getByRole("banner")).getByRole("heading").textContent).toBe("Cluster");
  const second = connection("k8s_lab", { name: "Lab", plugin: "k8s", ui: CLUSTER.ui });
  act(() => {
    for (const message of synced([DESK], [connection("tapo"), CLUSTER, second])) useHub.getState().handle(message);
  });
  rerender(<Shell route={parseRoute("#/page/k8s_lab.cluster")} />);
  expect(within(screen.getByRole("banner")).getByRole("heading").textContent).toBe("Cluster: Lab");
});

test("a hash no route matches shows the not-found state", () => {
  hub("owner");
  render(<Shell route={parseRoute("#/nowhere")} />);
  expect(screen.getByRole("link", { name: "Go home" })).toBeTruthy();
  expect(within(screen.getByRole("banner")).getByRole("heading").textContent).toBe("Page not found");
});

test("the chat fills the main column under its title, for a guest too", () => {
  useConnectionForTests({ send: () => true, call: () => Promise.resolve(null) });
  hub("guest", [DESK], [connection("tapo"), connection("agent")]);
  const { container } = render(<Shell route={parseRoute("#/chat")} />);
  expect(within(screen.getByRole("banner")).getByRole("heading").textContent).toBe("Assistant");
  expect(screen.queryByRole("link", { name: "Go home" })).toBeNull();
  // The chat scrolls its own parts.
  expect(container.querySelector('[data-scroll="main"]')).toBeNull();
  act(() => useAgent.getState().handle({ event: "status", available: true, reason: null, model: null, session: null, runs: [] }));
  expect(screen.getByLabelText("Ask Shelter…")).toBeTruthy();
  const banner = screen.getByRole("banner");
  expect(within(banner).queryByLabelText("New chat")).toBeNull();
  expect(within(banner).queryByLabelText("Conversations")).toBeNull();
  // An owner's phone header holds the chat's actions.
  hub("owner", [DESK], [connection("tapo"), connection("agent")]);
  expect(within(banner).getByLabelText("New chat")).toBeTruthy();
  expect(within(banner).getByLabelText("Conversations")).toBeTruthy();
});

test("settings shows its tabs under its title", () => {
  hub("owner");
  render(<Shell route={parseRoute("#/settings/pairing")} />);
  expect(within(screen.getByRole("banner")).getByRole("heading").textContent).toBe("Settings");
  expect(screen.getByRole("tab", { name: /Pairing/, selected: true })).toBeTruthy();
});
