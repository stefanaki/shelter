import { getCurrentFocusKey, setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { Button, useBack, usePageRoute, useOpenPage, type PageOut, type PluginUi } from "@shelter/sdk";
import { useState } from "react";
import { connection, thing } from "../core/testing";
import { useDetail } from "../host/Detail";
import { setLocalUis } from "../host/loader";
import { TvShell } from "./App";

beforeEach(() => {
  useHub.getState().setLocale("en");
  setLocalUis({});
  useHub.getState().handle({
    type: "sync",
    entities: [thing("tapo.bulb", { on: false, brightness: 30 }), thing("k8s.cpu", { value: 4 })],
    connections: [connection("tapo", "TP-Link Tapo"), connection("k8s", "Kubernetes")],
    pages: [CLUSTER],
  });
});

const CLUSTER: PageOut = {
  id: "k8s.cluster",
  title: { en: "Cluster", el: "Cluster" },
  icon: null,
  connection: "k8s",
  entities: ["k8s.cpu"],
  queries: ["k8s.cpu_history"],
};

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });

test("idle until a key, back to idle with Back or after a while", async () => {
  const { container } = render(<TvShell idleAfterMs={200} />);
  expect(container.querySelector("[data-idle]")).toBeTruthy();

  key(40); // any key wakes the controls...
  expect(container.querySelector('[data-mode="control"]')).toBeTruthy();
  expect(container.querySelector('[data-tile="tapo.bulb"]')).toBeTruthy();

  // Home takes focus a frame after it appears; under load that frame comes late.
  await waitFor(() => expect(getCurrentFocusKey()).toMatch(/^tile-/));
  await act(() => setFocus("tile-tapo.bulb"));
  key(461); // ...Back goes to the rail, then to idle
  expect(container.querySelector("[data-idle]")).toBeNull();
  await act(() => new Promise((r) => setTimeout(r, 0))); // norigin moves focus asynchronously
  key(461);
  expect(container.querySelector("[data-idle]")).toBeTruthy();

  key(13);
  expect(container.querySelector('[data-mode="control"]')).toBeTruthy();
  await act(() => new Promise((r) => setTimeout(r, 300)));
  expect(container.querySelector("[data-idle]")).toBeTruthy();
});

test("Back in idle stays in the app and shows a hint", () => {
  const { container } = render(<TvShell />);
  const ev = new KeyboardEvent("keydown", { keyCode: 461, cancelable: true });
  act(() => {
    window.dispatchEvent(ev);
  });
  expect(ev.defaultPrevented).toBe(true);
  expect(container.querySelector("[data-hint]")).toBeTruthy();
});

test("home has a shelf per plugin; the rail opens plugin pages; Back goes home, then idle", async () => {
  // The k8s plugin's UI draws its page; tapo has none here, so its tile is the placeholder.
  const K8s: PluginUi = { page: () => <p>the cluster page</p> };
  setLocalUis({ k8s: () => Promise.resolve({ default: K8s }) });
  const { container } = render(<TvShell />);
  key(40);
  expect(container.querySelector('[data-shelf="tapo"]')?.textContent).toContain("TP-Link Tapo");
  expect(container.querySelector('[data-tile="tapo.bulb"] [data-placeholder="tapo.bulb"]')).toBeTruthy();
  expect(container.querySelector('[data-tile="k8s.cpu"]')).toBeNull(); // it's on its page

  act(() => screen.getByRole("button", { name: "Cluster" }).click());
  expect(await screen.findByText("the cluster page")).toBeTruthy();

  await act(() => setFocus("rail-k8s.cluster"));
  key(461); // Back from the rail: home
  expect(container.querySelector('[data-view="home"]')).toBeTruthy();
  key(461);
  expect(container.querySelector("[data-idle]")).toBeTruthy();
});

test("a page goes when its connection's slice comes without it", () => {
  render(<TvShell />);
  key(40);
  act(() => screen.getByRole("button", { name: "Cluster" }).click());
  expect(screen.getByText("Cluster", { selector: "h1" })).toBeTruthy(); // fallback page

  act(() =>
    useHub.getState().handle({
      type: "connection",
      id: "k8s",
      connection: connection("k8s", "Kubernetes"),
      entities: [thing("k8s.cpu", { value: 4 })],
      pages: [],
    }),
  );
  expect(screen.queryByRole("button", { name: "Cluster" })).toBeNull();
  expect(screen.getByText("Kubernetes")).toBeTruthy(); // home again, with k8s.cpu on its shelf
});

test("a card in its detail opens its plugin's page at a place in it; Back walks back through the page", async () => {
  const Tapo: PluginUi = { card: () => <OpenButton /> };
  const K8s: PluginUi = { page: () => <Places /> };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }), k8s: () => Promise.resolve({ default: K8s }) });
  const { container } = render(<TvShell />);
  key(40);
  act(() => useDetail.getState().open("tapo.bulb"));
  const open = await within(screen.getByRole("dialog")).findByRole("button", { name: "open" });
  act(() => open.click());
  expect(await screen.findByText("at pods")).toBeTruthy();
  expect(useDetail.getState().entity).toBeNull();

  await act(() => setFocus("rail-k8s.cluster"));
  act(() => screen.getByRole("button", { name: "deeper" }).click());
  expect(screen.getByText("at pods/1")).toBeTruthy();
  await waitFor(() => expect(getCurrentFocusKey()).toBe("deeper")); // the new place has the remote
  // A sheet in the page sees Back before the page's own places do.
  act(() => screen.getByRole("button", { name: "sheet" }).click());
  key(461);
  expect(screen.queryByText("the sheet")).toBeNull();
  expect(screen.getByText("at pods/1")).toBeTruthy();
  key(461);
  expect(screen.getByText("at pods")).toBeTruthy();
  expect(container.querySelector('[data-view="home"]')).toBeNull();
});

function OpenButton() {
  const open = useOpenPage();
  return <button onClick={() => open("k8s.cluster", ["pods"])}>open</button>;
}

function Places() {
  const route = usePageRoute();
  const [sheet, setSheet] = useState(false);
  // A page's own handler runs before the shell walks the page's places.
  useBack(() => {
    if (!sheet) return false;
    setSheet(false);
    return true;
  });
  return (
    <>
      <p>at {route.path.join("/")}</p>
      <button onClick={() => setSheet(true)}>sheet</button>
      {sheet && <p>the sheet</p>}
      <Button focusKey="deeper" onClick={() => route.navigate([...route.path, "1"])}>
        deeper
      </Button>
    </>
  );
}

test("a page opened at a place from a card starts at its top from the rail", async () => {
  const Tapo: PluginUi = { card: () => <OpenButton /> };
  const K8s: PluginUi = {
    page: function Page() {
      return <p>at {usePageRoute().path.join("/") || "the top"}</p>;
    },
  };
  setLocalUis({ tapo: () => Promise.resolve({ default: Tapo }), k8s: () => Promise.resolve({ default: K8s }) });
  render(<TvShell />);
  key(40);
  act(() => useDetail.getState().open("tapo.bulb"));
  const open = await within(screen.getByRole("dialog")).findByRole("button", { name: "open" });
  act(() => open.click());
  expect(await screen.findByText("at pods")).toBeTruthy();
  act(() => screen.getByRole("button", { name: "Home" }).click());
  act(() => screen.getByRole("button", { name: "Cluster" }).click());
  expect(await screen.findByText("at the top")).toBeTruthy();
});

test("a page's link goes to its place, and Back comes back", async () => {
  const K8s: PluginUi = {
    page: function Page() {
      const route = usePageRoute();
      return (
        <>
          <p>at {route.path.join("/") || "the top"}</p>
          <a href={route.href(["pod", "a/b c"])}>a pod</a>
        </>
      );
    },
  };
  setLocalUis({ k8s: () => Promise.resolve({ default: K8s }) });
  render(<TvShell />);
  key(40);
  act(() => screen.getByRole("button", { name: "Cluster" }).click());
  const link = await screen.findByRole("link", { name: "a pod" });
  act(() => link.click());
  expect(screen.getByText("at pod/a/b c")).toBeTruthy();
  expect(location.hash).toBe("");
  key(461);
  expect(screen.getByText("at the top")).toBeTruthy();
});
