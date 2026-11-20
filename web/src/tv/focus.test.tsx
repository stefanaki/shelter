// The remote on the TV's home: norigin measures layouts, which jsdom lacks, so each element
// gets a place from its shelf and its position in it.
import { destroy, getCurrentFocusKey, init } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { connection, thing } from "../core/testing";
import { useDetail } from "../host/Detail";
import { setLocalUis } from "../host/loader";
import { TvShell } from "./App";

const rect = (x: number, y: number, width: number, height: number) =>
  ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect;

function place(this: Element): DOMRect {
  const el = this as HTMLElement;
  const shelves = [...document.querySelectorAll("[data-shelf]")];
  const shelf = el.closest("[data-shelf]");
  if (el.dataset.tile && shelf) {
    const i = [...shelf.querySelectorAll("[data-tile]")].indexOf(el);
    return rect(200 + i * 300, 100 + shelves.indexOf(shelf) * 300, 280, 200);
  }
  if (el.dataset.shelf) return rect(200, 100 + shelves.indexOf(el) * 300, 1600, 280);
  const nav = el.closest("nav");
  if (nav && el !== nav) return rect(10, 100 + [...nav.querySelectorAll("button")].indexOf(el as HTMLButtonElement) * 60, 60, 50);
  if (nav) return rect(0, 0, 80, 1080);
  return rect(0, 0, 1920, 1080);
}

const original = Element.prototype.getBoundingClientRect;
beforeAll(() => {
  Element.prototype.getBoundingClientRect = place;
  destroy();
  init({ useGetBoundingClientRect: true });
});
afterAll(() => {
  Element.prototype.getBoundingClientRect = original;
  destroy();
  init();
});

beforeEach(() => {
  useHub.getState().setLocale("en");
  setLocalUis({});
  useDetail.getState().close();
  useHub.getState().handle({
    type: "sync",
    entities: [thing("tapo.a", { on: true }), thing("tapo.b", { on: false }), thing("k8s.cpu", { value: 4 })],
    connections: [connection("tapo", "TP-Link Tapo"), connection("k8s", "Kubernetes")],
    pages: [],
  });
});

const key = (keyCode: number) => act(() => void fireEvent.keyDown(window, { keyCode }));
const focusIs = (focusKey: string) => waitFor(() => expect(getCurrentFocusKey()).toBe(focusKey));

test("arrows move along and between shelves; OK opens a detail; Back closes it, then reaches the rail", async () => {
  render(<TvShell />);
  key(40); // wake
  await focusIs("tile-tapo.a");
  key(39);
  await focusIs("tile-tapo.b");
  key(40);
  await focusIs("tile-k8s.cpu");

  key(13);
  expect(useDetail.getState().entity).toBe("k8s.cpu");
  expect(await screen.findByRole("dialog", { name: "k8s.cpu" })).toBeTruthy();

  key(461);
  expect(useDetail.getState().entity).toBeNull();
  await focusIs("tile-k8s.cpu");

  key(461);
  await waitFor(() => expect(getCurrentFocusKey()).toMatch(/^rail-/));
});
