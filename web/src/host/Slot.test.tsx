import type { PluginUi } from "@shelter/sdk";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { connection, thing } from "../core/testing";
import { setLocalUis } from "./loader";
import { EntityCard, EntityDetail } from "./Slot";

const LAMP: PluginUi = {
  sizes: { "test.thing": { min: [2, 2], default: [3, 2], max: [4, 4] } },
  card: ({ entity, size }) => (entity.state?.value?.on === null ? null : <p>card {entity.name} {size.w}×{size.h}</p>),
  detail: ({ entity }) => <p>detail {entity.name}</p>,
};

beforeEach(() => {
  useHub.getState().setLocale("en");
  useHub.getState().handle({
    type: "sync",
    entities: [thing("lamp.desk", { on: true }), thing("lamp.dark", { on: null }), thing("bare.box", { value: 7 })],
    connections: [connection("lamp"), connection("bare")],
    pages: [],
  });
  setLocalUis({ lamp: () => Promise.resolve({ default: LAMP }), bare: () => Promise.resolve({ default: {} }) });
});

test("a card is the plugin's card at its type's default size", async () => {
  render(<EntityCard entityId="lamp.desk" />);
  expect(await screen.findByText("card lamp.desk 3×2")).toBeTruthy();
});

test("a card takes the size it is given", async () => {
  render(<EntityCard entityId="lamp.desk" size={{ w: 4, h: 3 }} />);
  expect(await screen.findByText("card lamp.desk 4×3")).toBeTruthy();
});

test("a detail is the plugin's detail", async () => {
  render(<EntityDetail entity={useHub.getState().entities["lamp.desk"]!} />);
  expect(await screen.findByText("detail lamp.desk")).toBeTruthy();
});

test("a detail without the plugin's detail is its card at the largest size", async () => {
  setLocalUis({ lamp: () => Promise.resolve({ default: { ...LAMP, detail: undefined } }) });
  render(<EntityDetail entity={useHub.getState().entities["lamp.desk"]!} />);
  expect(await screen.findByText("card lamp.desk 4×4")).toBeTruthy();
});

test("a detail with neither slot is the shell's placeholder", async () => {
  render(<EntityDetail entity={useHub.getState().entities["bare.box"]!} />);
  expect(await screen.findByText("bare.box: no view")).toBeTruthy();
});

test("a card that draws nothing, or a module without the slot, is the shell's placeholder", async () => {
  render(
    <>
      <EntityCard entityId="lamp.dark" />
      <EntityCard entityId="bare.box" />
    </>,
  );
  expect(await screen.findByText("lamp.dark: no view")).toBeTruthy();
  expect(await screen.findByText("bare.box: no view")).toBeTruthy();
});
