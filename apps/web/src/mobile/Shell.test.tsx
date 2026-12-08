import { LampIcon } from "@phosphor-icons/react";
import { DetailLink, Place, useOpenPage, type PluginUi } from "@shelter/sdk";
import { fakeScreen } from "@shelter/sdk/testing";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useAgent, useConnectionForTests, useHub } from "../core/hub";
import { parseRoute } from "../core/router";
import {
  bundle,
  connection,
  state,
  synced,
  thing,
  type Thing,
} from "../core/testing";
import { resetDashboard } from "../dashboard/store";
import { shownDetail, useDetail } from "../host/Detail";
import { setLocalUis } from "../host/loader";
import { Shell } from "./App";
import { usePalette } from "./Palette";

const DESK = thing(
  "tapo.desk",
  { on: true },
  { name: "Desk lamp", types: ["tapo.light"], guests: true },
);
const MOVIE = thing(
  "automation.movie_night",
  { triggers: 0, steps: 2 },
  { name: "Movie night", types: ["automation.automation"], guests: true },
);
const MORNING = thing(
  "automation.morning",
  { triggers: 2, steps: 1 },
  { name: "Morning", types: ["automation.automation"] },
);
const CLUSTER = connection("k8s", {
  ui: {
    ...bundle("k8s"),
    pages: [
      { id: "cluster", title: "Cluster", icon: "hard-drives", guests: true },
    ],
  },
});

function hub(
  role: "owner" | "guest",
  things: Thing[] = [DESK, MOVIE],
  connections = [connection("tapo"), connection("automation"), CLUSTER],
) {
  act(() => {
    useHub.getState().handle({
      type: "hello",
      client: {
        id: "c1",
        name: "phone",
        role,
        created_at: 0,
        last_seen_at: null,
      },
      version: "1",
      locale: "en",
    });
    for (const message of synced(things, connections))
      useHub.getState().handle(message);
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

const MEDIA = connection("media");
const SPOTIFY = connection("spotify");

function player(id: string, name: string, title: string | null): Thing {
  const value =
    title === null
      ? { state: "idle" }
      : {
          state: "playing",
          item: {
            id: `${id}:t`,
            source: "spotify.library",
            kind: "track",
            title,
          },
        };
  return thing(id, value, {
    name,
    types: ["spotify.player", "media.player"],
    guests: true,
  });
}

function media(things: Thing[], connections = [MEDIA, SPOTIFY]) {
  hub("owner", things, connections);
}

describe("the mini-player", () => {
  test("shows the one playing player in a dock that opens its detail on the phone", () => {
    media([
      player("spotify.pc", "Desk speakers", "So What"),
      player("spotify.tv", "TV", null),
    ]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    const mini = container.querySelector<HTMLElement>("[data-mini-player]")!;
    expect(mini.textContent).toContain("So What");
    expect(
      within(mini).queryByRole("button", { name: "Switch player" }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Now playing: So What" }),
    );
    expect(shownDetail(useDetail.getState())).toBe("spotify.pc");
  });

  test("offers a switcher when two play", () => {
    media([
      player("spotify.pc", "Desk speakers", "So What"),
      player("media.tv", "TV", "The 400 Blows"),
    ]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    expect(
      container
        .querySelector("[data-mini-player]")
        ?.getAttribute("data-mini-player"),
    ).toBe("spotify.pc");
    expect(screen.getByRole("button", { name: "Switch player" })).toBeTruthy();
  });

  test("names a camera a screen shows live", () => {
    const camera = thing(
      "media.tv",
      { state: "playing", stream_source: "webcam.desk", title: "Desk" },
      { name: "TV", types: ["media.screen", "media.player"] },
    );
    media([camera]);
    render(<Shell route={parseRoute("#/settings")} />);
    expect(
      screen.getByRole("button", { name: "Now playing: Desk" }),
    ).toBeTruthy();
  });

  test("is hidden in the chat, when nothing plays, and while no media connection runs", () => {
    media([player("spotify.pc", "Desk speakers", "So What")]);
    const { container, rerender } = render(
      <Shell route={parseRoute("#/chat")} />,
    );
    expect(container.querySelector("[data-mini-player]")).toBeNull();
    media([player("spotify.pc", "Desk speakers", null)]);
    rerender(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelector("[data-mini-player]")).toBeNull();
    media([player("spotify.pc", "Desk speakers", "So What")], [SPOTIFY]);
    rerender(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelector("[data-mini-player]")).toBeNull();
  });
});

describe("the mini-player from md", () => {
  beforeEach(() => {
    fakeScreen((query) => query === "(min-width: 768px)");
  });
  afterEach(() => vi.restoreAllMocks());

  test("sits in the header and opens Now Playing in a popover, which Stop closes", () => {
    media([
      thing(
        "spotify.pc",
        {
          state: "playing",
          item: {
            id: "spotify.pc:t",
            source: "spotify.library",
            kind: "track",
            title: "So What",
          },
          features: { stop: true },
        },
        { name: "Desk speakers", types: ["spotify.player", "media.player"] },
      ),
    ]);
    render(<Shell route={parseRoute("#/settings")} />);
    const mini = screen
      .getByRole("banner")
      .querySelector<HTMLElement>("[data-mini-player]")!;
    expect(mini.textContent).toContain("So What");
    fireEvent.click(
      within(mini).getByRole("button", { name: "Now playing: So What" }),
    );
    const popover = screen.getByRole("dialog", { name: "Desk speakers" });
    expect(
      popover.querySelector("[data-now-playing='spotify.pc']"),
    ).toBeTruthy();
    expect(shownDetail(useDetail.getState())).toBeNull();
    fireEvent.click(within(popover).getByRole("button", { name: "Stop" }));
    expect(screen.queryByRole("dialog", { name: "Desk speakers" })).toBeNull();
  });

  test("leaves the bottom of the frame empty", () => {
    media([player("spotify.pc", "Desk speakers", "So What")]);
    const { container } = render(<Shell route={parseRoute("#/settings")} />);
    expect(container.querySelectorAll("[data-mini-player]")).toHaveLength(1);
    expect(container.querySelector("header [data-mini-player]")).toBeTruthy();
  });
});

describe("the command palette", () => {
  const openPalette = () =>
    fireEvent.keyDown(window, { key: "k", metaKey: true });
  const search = (text: string) =>
    fireEvent.change(screen.getByPlaceholderText(/Search pages/), {
      target: { value: text },
    });
  const options = () =>
    screen.queryAllByRole("option").map((o) => o.textContent);

  test("finds a page, an entity, whose detail it opens, and a scene", () => {
    hub("owner");
    render(<Shell route={parseRoute("#/settings")} />);
    openPalette();
    search("clus");
    expect(options()).toContain("Cluster");
    search("desk");
    expect(options()).toContain("Desk lamp");
    fireEvent.click(screen.getByRole("option", { name: "Desk lamp" }));
    expect(shownDetail(useDetail.getState())).toBe("tapo.desk");
    openPalette();
    search("movie");
    expect(options()).toContain("Movie night");
  });

  test("tells a scene apart by its state, which arrives after the entities", () => {
    hub("owner", [DESK]);
    render(<Shell route={parseRoute("#/")} />);
    const [sync] = synced(
      [DESK, MOVIE, MORNING],
      [connection("tapo"), connection("automation"), CLUSTER],
    );
    act(() => useHub.getState().handle(sync!));
    act(() => useHub.getState().handle(state(MOVIE.entity.id, MOVIE.value)));
    act(() =>
      useHub.getState().handle(state(MORNING.entity.id, MORNING.value)),
    );
    openPalette();
    const group = (name: string) =>
      within(screen.getByRole("group", { name }))
        .queryAllByRole("option")
        .map((o) => o.textContent);
    expect(group("Scenes")).toEqual(["Movie night"]);
    expect(group("Devices")).toEqual(["Desk lamp", "Morning"]);
  });

  test("runs a scene and says so", async () => {
    const calls: unknown[] = [];
    useConnectionForTests({
      send: () => true,
      call: (target, op, args) =>
        Promise.resolve(calls.push({ target, op, args }) && null),
    });
    hub("guest");
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    fireEvent.click(screen.getByRole("option", { name: "Movie night" }));
    expect(calls).toEqual([
      {
        target: "automation.movie_night",
        op: "automation.automation.run",
        args: {},
      },
    ]);
    await waitFor(() =>
      expect(useHub.getState().notices.map((n) => n.text)).toContain(
        "Ran Movie night",
      ),
    );
  });

  test("hides owner-only entries from a guest", () => {
    hub("guest");
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    expect(options()).toEqual(
      expect.arrayContaining(["Home", "Cluster", "Desk lamp", "Movie night"]),
    );
    expect(options()).not.toContain("Settings");
    hub("owner");
    expect(options()).toContain("Settings");
  });

  test("asks the assistant, for an owner while an agent connection runs", () => {
    const sent: unknown[] = [];
    useConnectionForTests({
      send: (message) => sent.push(message) > 0,
      call: () => Promise.resolve(null),
    });
    const connections = [connection("tapo"), CLUSTER, connection("agent")];
    hub("guest", [DESK], connections);
    render(<Shell route={parseRoute("#/")} />);
    openPalette();
    expect(options().some((o) => o?.startsWith("Ask"))).toBe(false);
    hub("owner");
    expect(options().some((o) => o?.startsWith("Ask"))).toBe(false);
    hub("owner", [DESK], connections);
    expect(options()).toEqual(
      expect.arrayContaining(["Settings", "Ask the assistant"]),
    );

    search("dim the lights");
    fireEvent.click(
      screen.getByRole("option", { name: "Ask “dim the lights”" }),
    );
    expect(location.hash).toBe("#/chat");
    expect(sent).toEqual([
      expect.objectContaining({
        channel: "agent.chat",
        do: "ask",
        text: "dim the lights",
      }),
    ]);
    expect(useAgent.getState().turns.map((t) => t.request)).toEqual([
      "dim the lights",
    ]);
  });

  test("draws an entity with the icon of its entry", async () => {
    const Tapo: PluginUi = {
      entities: { "tapo.light": { icon: () => LampIcon } },
    };
    setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
    hub("owner");
    render(<Shell route={parseRoute("#/settings")} />);
    openPalette();
    search("desk");
    const option = screen.getByRole("option", { name: "Desk lamp" });
    await waitFor(() =>
      expect(option.querySelector("svg")?.innerHTML).toBe(lampSvg()),
    );
  });
});

function lampSvg(): string {
  const { container } = render(<LampIcon aria-hidden />);
  const svg = container.querySelector("svg")!.innerHTML;
  container.remove();
  return svg;
}

test("a card opens its connection's page at a place in it, closing the detail it is in", async () => {
  const Tapo: PluginUi = {
    entities: { "tapo.light": { card: () => <OpenButton /> } },
  };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner");
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  fireEvent.click(
    await within(await screen.findByRole("dialog")).findByRole("button", {
      name: "open",
    }),
  );
  expect(location.hash).toBe("#/page/tapo.cluster/pods");
  expect(shownDetail(useDetail.getState())).toBeNull();
});

test("the detail opens once the plugin's UI is in, at the entry's size", async () => {
  const Tapo: PluginUi = {
    entities: {
      "tapo.light": {
        card: () => null,
        detail: () => <p>full controls</p>,
        detailSize: "fixed",
      },
    },
  };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner");
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  expect(screen.queryByRole("dialog")).toBeNull(); // the UI is still loading

  const dialog = await screen.findByRole("dialog", { name: "Desk lamp" });
  expect(within(dialog).getByText("full controls")).toBeTruthy();
  expect(dialog.getAttribute("data-size")).toBe("fixed");
});

test("a detail opens another at a place, over it, and Back and Escape come back to it", async () => {
  const STRIP = thing(
    "tapo.strip",
    { on: false },
    { name: "Strip", types: ["tapo.light"], guests: true },
  );
  const Tapo: PluginUi = {
    entities: {
      "tapo.light": {
        card: () => null,
        detail: ({ entity, at }) =>
          entity.id === "tapo.desk" ? (
            <DetailLink entity="tapo.strip" at="power">
              The strip's power
            </DetailLink>
          ) : (
            <>
              <DetailLink entity="tapo.desk">The desk lamp</DetailLink>
              <Place active={at === "power"}>
                <div role="group" aria-label="Power">
                  <button>Saving</button>
                </div>
              </Place>
            </>
          ),
      },
    },
  };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner", [DESK, STRIP]);
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().open("tapo.desk"));
  const link = await screen.findByRole("button", { name: "The strip's power" });
  fireEvent.click(link);

  const over = screen.getByRole("dialog", { name: "Strip" });
  expect(document.activeElement).toBe(
    within(over).getByRole("group", { name: "Power" }),
  );
  fireEvent.click(within(over).getByRole("button", { name: "Back" }));
  const under = screen.getByRole("dialog", { name: "Desk lamp" });
  expect(within(under).queryByRole("button", { name: "Back" })).toBeNull();
  expect(document.activeElement).toBe(
    within(under).getByRole("button", { name: "The strip's power" }),
  );

  fireEvent.click(document.activeElement!);
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Strip" }), {
    key: "Escape",
  });
  expect(screen.getByRole("dialog", { name: "Desk lamp" })).toBeTruthy();
  expect(document.activeElement?.textContent).toBe("The strip's power");
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Desk lamp" }), {
    key: "Escape",
  });
  expect(shownDetail(useDetail.getState())).toBeNull();
});

test("a detail come back to leaves its place alone: the link that left it has the focus", async () => {
  const STRIP = thing(
    "tapo.strip",
    { on: false },
    { name: "Strip", types: ["tapo.light"], guests: true },
  );
  const Tapo: PluginUi = {
    entities: {
      "tapo.light": {
        card: () => null,
        detail: ({ entity, at }) =>
          entity.id === "tapo.desk" ? (
            <p>the desk's controls</p>
          ) : (
            <>
              <DetailLink entity="tapo.desk">The desk lamp</DetailLink>
              <Place active={at === "power"}>
                <div role="group" aria-label="Power" />
              </Place>
            </>
          ),
      },
    },
  };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }) });
  hub("owner", [DESK, STRIP]);
  render(<Shell route={parseRoute("#/settings")} />);
  act(() => useDetail.getState().push({ entity: "tapo.strip", at: "power" }));
  const strip = await screen.findByRole("dialog", { name: "Strip" });
  expect(document.activeElement).toBe(
    within(strip).getByRole("group", { name: "Power" }),
  );
  fireEvent.click(within(strip).getByRole("button", { name: "The desk lamp" }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Desk lamp" })).getByRole(
      "button",
      { name: "Back" },
    ),
  );
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "The desk lamp" }),
  );
});

function OpenButton() {
  const open = useOpenPage();
  return <button onClick={() => open("cluster", ["pods"])}>open</button>;
}

test("a detail closes when the view under it changes (Back)", () => {
  hub("owner");
  const { rerender } = render(
    <Shell route={parseRoute("#/page/k8s.cluster/pod/web%201")} />,
  );
  act(() => useDetail.getState().open("tapo.desk"));
  rerender(<Shell route={parseRoute("#/")} />);
  expect(shownDetail(useDetail.getState())).toBeNull();
});

test("a page shows its title in the header, with its connection's when another shows it too", () => {
  hub("owner");
  const { rerender } = render(
    <Shell route={parseRoute("#/page/k8s.cluster")} />,
  );
  expect(
    within(screen.getByRole("banner")).getByRole("heading").textContent,
  ).toBe("Cluster");
  const second = connection("k8s_lab", {
    name: "Lab",
    plugin: "k8s",
    ui: CLUSTER.ui,
  });
  act(() => {
    for (const message of synced([DESK], [connection("tapo"), CLUSTER, second]))
      useHub.getState().handle(message);
  });
  rerender(<Shell route={parseRoute("#/page/k8s_lab.cluster")} />);
  expect(
    within(screen.getByRole("banner")).getByRole("heading").textContent,
  ).toBe("Cluster: Lab");
});

test("a hash no route matches shows the not-found state", () => {
  hub("owner");
  render(<Shell route={parseRoute("#/nowhere")} />);
  expect(screen.getByRole("link", { name: "Go home" })).toBeTruthy();
  expect(
    within(screen.getByRole("banner")).getByRole("heading").textContent,
  ).toBe("Page not found");
});

test("the chat fills the main column under its title, for a guest too", () => {
  useConnectionForTests({
    send: () => true,
    call: () => Promise.resolve(null),
  });
  hub("guest", [DESK], [connection("tapo"), connection("agent")]);
  const { container } = render(<Shell route={parseRoute("#/chat")} />);
  expect(
    within(screen.getByRole("banner")).getByRole("heading").textContent,
  ).toBe("Assistant");
  expect(screen.queryByRole("link", { name: "Go home" })).toBeNull();
  // The chat scrolls its own parts.
  expect(container.querySelector('[data-scroll="main"]')).toBeNull();
  act(() =>
    useAgent.getState().handle({
      event: "status",
      available: true,
      reason: null,
      model: null,
      session: null,
      runs: [],
    }),
  );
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
  expect(
    within(screen.getByRole("banner")).getByRole("heading").textContent,
  ).toBe("Settings");
  expect(
    screen.getByRole("tab", { name: /Pairing/, selected: true }),
  ).toBeTruthy();
});
