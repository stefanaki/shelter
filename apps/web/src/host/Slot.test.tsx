import { useOpenPage, type PluginUi } from "@shelter/sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useHub } from "../core/hub";
import { bundle, connection, synced, thing } from "../core/testing";
import { LOAD_TIMEOUT_MS, setLocalUis } from "./loader";
import {
  EntityCard,
  EntityDetail,
  OpenConnectionPageContext,
  PageSlot,
} from "./Slot";

function Rooms({ connection }: { connection: string }) {
  return <p>rooms of {connection}</p>;
}

// Two views of one module with different hooks: a slot that reused one's component for the
// other would break the rules of hooks.
function Garden() {
  const [beds] = useState(3);
  return <p>{beds} beds</p>;
}

function Cellar() {
  const [bottles] = useState(12);
  const label = useMemo(() => `${bottles} bottles`, [bottles]);
  const seen = useRef(0);
  useEffect(() => {
    seen.current += 1;
  });
  return <p>{label}</p>;
}

function OpensRooms() {
  const open = useOpenPage();
  return <button onClick={() => open("rooms", ["kitchen"])}>rooms</button>;
}

const LAMP: PluginUi = {
  entities: {
    "lamp.light": {
      sizes: { min: [2, 2], default: [3, 2], max: [4, 4] },
      card: ({ entity, size }) =>
        entity.state?.value?.on === null ? null : (
          <p>
            card {entity.name} {size.w}×{size.h}
          </p>
        ),
      detail: ({ entity, at }) => (
        <p>
          detail {entity.name}
          {at !== null && ` at ${at}`}
        </p>
      ),
    },
    "lamp.switch": { card: () => <OpensRooms /> },
  },
  pages: [
    { id: "rooms", view: Rooms },
    { id: "garden", view: Garden },
    { id: "cellar", view: Cellar },
  ],
};

const modules = (extra: Record<string, PluginUi> = {}) =>
  Object.fromEntries(
    Object.entries({ lamp: LAMP, bare: {}, spot: {}, ...extra }).map(
      ([plugin, ui]) => [plugin, () => Promise.resolve({ default: ui })],
    ),
  );

beforeEach(() => {
  useHub.getState().setLocale("en");
  useHub.getState().handle({
    type: "hello",
    client: {
      id: "c",
      name: "phone",
      role: "owner",
      created_at: 0,
      last_seen_at: null,
    },
    version: "3",
    locale: "en",
  });
  const things = [
    thing("lamp.desk", { on: true }, { types: ["lamp.light"] }),
    thing("lamp.dark", { on: null }, { types: ["lamp.light"] }),
    thing("lamp.wall", {}, { types: ["lamp.switch"] }),
    thing("bare.box", { value: 7 }, { types: ["bare.box"] }),
    thing(
      "spot.pc",
      { state: "idle" },
      { types: ["spot.player", "media.player"] },
    ),
  ];
  const connections = [
    connection("lamp", {
      ui: bundle("lamp", ["rooms", "garden", "cellar", "attic"]),
    }),
    connection("bare"),
    connection("spot"),
  ];
  for (const message of synced(things, connections))
    useHub.getState().handle(message);
  setLocalUis(modules());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const entity = (id: string) => useHub.getState().entities[id]!;
const page = (id: string) => useHub.getState().pages.find((p) => p.id === id)!;

test("a card is the plugin's card at its type's default size", async () => {
  render(<EntityCard entityId="lamp.desk" />);
  expect(await screen.findByText("card lamp.desk 3×2")).toBeTruthy();
});

test("a card takes the size it is given", async () => {
  render(<EntityCard entityId="lamp.desk" size={{ w: 4, h: 3 }} />);
  expect(await screen.findByText("card lamp.desk 4×3")).toBeTruthy();
});

test("an entity with no card of its own type draws its interface's, from @shelter/media", async () => {
  render(<EntityCard entityId="spot.pc" />);
  expect(await screen.findByText("Nothing playing")).toBeTruthy();
});

test("a card of the entity's own type wins over its interface's", async () => {
  setLocalUis(
    modules({
      spot: { entities: { "spot.player": { card: () => <p>spot's own</p> } } },
    }),
  );
  render(<EntityCard entityId="spot.pc" />);
  expect(await screen.findByText("spot's own")).toBeTruthy();
});

test("a UI that fails to load leaves the type to the next UI that registers one", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  setLocalUis({
    ...modules(),
    spot: () => Promise.reject(new Error("offline")),
  });
  render(<EntityCard entityId="spot.pc" />);
  expect(await screen.findByText("Nothing playing")).toBeTruthy();
});

test("a UI that never answers counts as failed after a while", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  setLocalUis({ ...modules(), spot: () => new Promise(() => undefined) });
  const { container } = render(<EntityCard entityId="spot.pc" />);
  await act(() => vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1));
  expect(container.textContent).toBe("");
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(container.textContent).toContain("Nothing playing");
});

test("a card draws nothing while a UI that may register its type loads", async () => {
  setLocalUis({ ...modules(), spot: () => new Promise(() => undefined) });
  const { container } = render(<EntityCard entityId="spot.pc" />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(container.textContent).toBe("");
});

test("a detail is the plugin's detail", async () => {
  render(
    <EntityDetail
      entity={entity("lamp.desk")}
      at={null}
      close={() => undefined}
    />,
  );
  expect(await screen.findByText("detail lamp.desk")).toBeTruthy();
});

test("a detail opened at a place gets the place", async () => {
  render(
    <EntityDetail
      entity={entity("lamp.desk")}
      at="power"
      close={() => undefined}
    />,
  );
  expect(await screen.findByText("detail lamp.desk at power")).toBeTruthy();
});

test("a detail without the plugin's detail is its card at the largest size", async () => {
  const light = LAMP.entities?.["lamp.light"];
  setLocalUis(
    modules({
      lamp: { entities: { "lamp.light": { ...light, detail: undefined } } },
    }),
  );
  render(
    <EntityDetail
      entity={entity("lamp.desk")}
      at={null}
      close={() => undefined}
    />,
  );
  expect(await screen.findByText("card lamp.desk 4×4")).toBeTruthy();
});

test("a detail with neither slot is the shell's placeholder", async () => {
  render(
    <EntityDetail
      entity={entity("bare.box")}
      at={null}
      close={() => undefined}
    />,
  );
  expect(await screen.findByText("bare.box: no view")).toBeTruthy();
});

test("a card that draws nothing, or no UI's entry for its types, is the shell's placeholder", async () => {
  render(
    <>
      <EntityCard entityId="lamp.dark" />
      <EntityCard entityId="bare.box" />
    </>,
  );
  expect(await screen.findByText("lamp.dark: no view")).toBeTruthy();
  expect(await screen.findByText("bare.box: no view")).toBeTruthy();
});

test("a page is its plugin's view, for its connection", async () => {
  render(<PageSlot page={page("lamp.rooms")} />);
  expect(await screen.findByText("rooms of lamp")).toBeTruthy();
});

test("a page its plugin's UI does not draw is the shell's fallback, in a prose page", async () => {
  render(<PageSlot page={page("lamp.attic")} />);
  const line = await screen.findByText("This page can't be shown right now.");
  expect(
    line.closest("[data-page-width]")?.getAttribute("data-page-width"),
  ).toBe("prose");
});

test("going from one page of a plugin to another draws the other's view afresh", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { rerender } = render(<PageSlot page={page("lamp.garden")} />);
  expect(await screen.findByText("3 beds")).toBeTruthy();
  rerender(<PageSlot page={page("lamp.cellar")} />);
  expect(await screen.findByText("12 bottles")).toBeTruthy();
  rerender(<PageSlot page={page("lamp.garden")} />);
  expect(await screen.findByText("3 beds")).toBeTruthy();
});

test("a card opens a page of its own connection", async () => {
  const open = vi.fn();
  render(
    <OpenConnectionPageContext.Provider value={open}>
      <EntityCard entityId="lamp.wall" />
    </OpenConnectionPageContext.Provider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "rooms" }));
  expect(open).toHaveBeenCalledWith("lamp", "rooms", ["kitchen"]);
});
