import { useOpenPage, type PageOut, type PluginUi } from "@shelter/sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useHub } from "../core/hub";
import { parseRoute } from "../core/router";
import { connection, thing } from "../core/testing";
import { resetDashboard } from "../dashboard/store";
import { useDetail } from "../host/Detail";
import { setLocalUis } from "../host/loader";
import { Shell } from "./App";
import { usePalette } from "./Palette";

const CLUSTER: PageOut = { id: "k8s.cluster", title: "Cluster", icon: "chart-line", connection: "k8s", entities: [], queries: [] };

const player = (id: string, name: string, title: string | null) =>
  thing(id, title ? { state: "playing", position: 5, duration: 100, item: { id: `${id}:1`, source: "x", kind: "track", title } } : { state: "off" }, {
    type: "media_player",
    name,
  });

function hub(role: "owner" | "guest", entities = [thing("tapo.desk", { on: true }, { name: "Desk lamp" })]) {
  act(() => {
    useHub.getState().handle({ type: "hello", client: { id: "c1", name: "phone", role, created_at: 0, last_seen_at: null }, version: "1", locale: "en" });
    useHub.getState().handle({
      type: "sync",
      entities: [
        ...entities,
        thing("automation.movie", { triggers: 0, steps: 2 }, { type: "automation", name: "Movie night" }),
      ],
      connections: [connection("tapo"), connection("spotify"), connection("automation"), connection("k8s")],
      pages: [CLUSTER],
    });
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

describe("the mini-player", () => {
  test("shows the one playing player in a dock that opens its detail on the phone", () => {
    hub("owner", [player("spotify.pc", "Desk speakers", "So What"), player("spotify.tv", "TV", null)]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    const mini = container.querySelector("[data-mini-player]")!;
    expect(mini.textContent).toContain("So What");
    expect(within(mini as HTMLElement).queryByRole("button", { name: "Switch player" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Now playing: So What" }));
    expect(useDetail.getState().entity).toBe("spotify.pc");
  });

  test("offers a switcher when two play", () => {
    hub("owner", [player("spotify.pc", "Desk speakers", "So What"), player("screen.tv", "TV", "The 400 Blows")]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelector("[data-mini-player]")?.getAttribute("data-mini-player")).toBe("spotify.pc");
    expect(screen.getByRole("button", { name: "Switch player" })).toBeTruthy();
  });

  test("names a camera a screen shows live", () => {
    const camera = thing("screen.tv", { state: "playing", video: "webcam.desk", title: "Desk" }, { type: "media_player", name: "TV" });
    hub("owner", [camera]);
    render(<Shell route={parseRoute("#/settings")} />);
    expect(screen.getByRole("button", { name: "Now playing: Desk" })).toBeTruthy();
  });

  test("is hidden in the chat, and when nothing plays", () => {
    hub("owner", [player("spotify.pc", "Desk speakers", "So What")]);
    const { container, rerender } = render(<Shell route={parseRoute("#/chat")} />);
    expect(container.querySelector("[data-mini-player]")).toBeNull();
    hub("owner", [player("spotify.pc", "Desk speakers", null)]);
    rerender(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelector("[data-mini-player]")).toBeNull();
  });
});

describe("the mini-player from md", () => {
  beforeEach(() => {
    const wide = window.matchMedia("(min-width: 768px)");
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ ...wide, media: query, matches: query === "(min-width: 768px)" }));
  });
  afterEach(() => vi.restoreAllMocks());

  test("sits in the header and opens Now Playing in a popover", () => {
    hub("owner", [player("spotify.pc", "Desk speakers", "So What")]);
    render(<Shell route={parseRoute("#/settings")} />);
    const mini = screen.getByRole("banner").querySelector("[data-mini-player]")!;
    expect(mini.textContent).toContain("So What");
    fireEvent.click(within(mini as HTMLElement).getByRole("button", { name: "Now playing: So What" }));
    expect(screen.getByRole("dialog", { name: "Desk speakers" }).querySelector("[data-now-playing='spotify.pc']")).toBeTruthy();
    expect(useDetail.getState().entity).toBeNull();
  });

  test("leaves the bottom of the frame empty", () => {
    hub("owner", [player("spotify.pc", "Desk speakers", "So What")]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelectorAll("[data-mini-player]")).toHaveLength(1);
    expect(container.querySelector("header [data-mini-player]")).toBeTruthy();
  });
});

describe("the command palette", () => {
  const openPalette = () => fireEvent.keyDown(window, { key: "k", metaKey: true });
  const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/Search pages/), { target: { value: text } });
  const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

  test("finds a page, an entity and a scene", () => {
    hub("owner");
    render(<Shell route={parseRoute("#/settings")} />);
    openPalette();
    search("clus");
    expect(options()).toContain("Cluster");
    search("desk");
    expect(options()).toContain("Desk lamp");
    fireEvent.click(screen.getByRole("option", { name: "Desk lamp" }));
    expect(useDetail.getState().entity).toBe("tapo.desk");
    openPalette();
    search("movie");
    expect(options()).toContain("Movie night");
  });

  test("hides owner-only entries from a guest", () => {
    hub("guest");
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    expect(options()).toEqual(expect.arrayContaining(["Home", "Cluster", "Desk lamp", "Movie night"]));
    expect(options()).not.toContain("Settings");
    expect(options().some((o) => o?.startsWith("Ask"))).toBe(false);
    hub("owner");
    expect(options()).toEqual(expect.arrayContaining(["Settings", "Ask the assistant"]));
  });
});

test("a card opens its plugin's page at a place in it, closing the detail it is in", async () => {
  const Tapo: PluginUi = { card: () => <OpenButton /> };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner");
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "open" }));
  expect(location.hash).toBe("#/page/k8s.cluster/pods");
  expect(useDetail.getState().entity).toBeNull();
});

test("the detail opens once the plugin's UI is in, at the plugin's size", async () => {
  const Tapo: PluginUi = { card: () => null, detail: () => <p>full controls</p>, detailSize: "fixed" };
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
  return <button onClick={() => open("k8s.cluster", ["pods"])}>open</button>;
}

test("a detail closes when the view under it changes (Back)", () => {
  hub("owner");
  const { rerender } = render(<Shell route={parseRoute("#/page/k8s.cluster/pod/web%201")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  rerender(<Shell route={parseRoute("#/")} />);
  expect(useDetail.getState().entity).toBeNull();
});
