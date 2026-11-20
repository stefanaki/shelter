import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import type { UiProps } from "@shelter/sdk";
import type { Page } from "@shelter/sdk/v1";
import { connection, thing } from "../core/testing";
import { setLocalUis } from "../host/loader";
import { TvShell } from "./App";

beforeEach(() => {
  useHub.getState().setLocale("en");
  setLocalUis({});
  useHub.getState().handle({
    type: "sync",
    entities: [thing("tapo.bulb", { on: false, brightness: 30 }), thing("k8s.cpu", { value: 4 })],
    connections: [connection("tapo", "TP-Link Tapo"), connection("k8s", "Kubernetes")],
    pages: [],
  });
  // The store does not read `sync`'s pages yet (slice 17b).
  useHub.setState({ pages: [CLUSTER] });
});

const CLUSTER: Page = {
  id: "k8s.cluster",
  title: { en: "Cluster", el: "Cluster" },
  icon: null,
  roles: ["owner", "guest"],
  entities: ["k8s.cpu"],
  sources: [],
};

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });

test("idle until a key, back to idle with Back or after a while", async () => {
  const { container } = render(<TvShell idleAfterMs={200} />);
  expect(container.querySelector(".idle")).toBeTruthy();

  key(40); // any key wakes the controls...
  expect(container.querySelector(".tv-control")).toBeTruthy();
  expect(screen.getByText("tapo.bulb")).toBeTruthy();

  key(461); // ...Back returns to idle
  expect(container.querySelector(".idle")).toBeTruthy();

  key(13);
  expect(container.querySelector(".tv-control")).toBeTruthy();
  await act(() => new Promise((r) => setTimeout(r, 300)));
  expect(container.querySelector(".idle")).toBeTruthy();
});

test("Back in idle stays in the app and shows a hint", () => {
  const { container } = render(<TvShell />);
  const ev = new KeyboardEvent("keydown", { keyCode: 461, cancelable: true });
  act(() => {
    window.dispatchEvent(ev);
  });
  expect(ev.defaultPrevented).toBe(true);
  expect(container.querySelector(".idle-hint.show")).toBeTruthy();
});

test("home has a row per connection; tabs open plugin pages; Back goes home, then idle", async () => {
  // The k8s plugin's UI draws its page; tapo has none here, so its card is the fallback.
  const K8s = (props: UiProps) => (props.slot === "page" ? <p>the cluster page</p> : null);
  setLocalUis({ k8s: () => Promise.resolve({ default: K8s }) });
  const { container } = render(<TvShell />);
  key(40);
  expect(screen.getByText("TP-Link Tapo")).toBeTruthy(); // the connection's row
  expect(container.querySelector('[data-entity="tapo.bulb"].fallback')).toBeTruthy();
  expect(container.querySelector('[data-entity="k8s.cpu"]')).toBeNull(); // it's on its page

  act(() => screen.getByText("Cluster").click());
  expect(await screen.findByText("the cluster page")).toBeTruthy();

  key(461);
  expect(container.querySelector('[data-view="home"]')).toBeTruthy();
  key(461);
  expect(container.querySelector(".idle")).toBeTruthy();
});
