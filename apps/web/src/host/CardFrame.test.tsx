import {
  hexTone,
  signalTone,
  type EntityUi,
  type PluginUi,
} from "@shelter/sdk";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { useHub } from "../core/hub";
import { connection, state, synced, thing } from "../core/testing";
import { CardFrame } from "./CardFrame";
import { setLocalUis } from "./loader";

const LIGHT: EntityUi = {
  sizes: { min: [2, 2], default: [3, 2], max: [4, 4] },
  tone: (entity) => (entity.state?.value?.on ? hexTone("#ff8000", 0.4) : null),
};

function lampUi(light: EntityUi): void {
  const ui: PluginUi = { entities: { "lamp.light": light } };
  setLocalUis({ lamp: () => Promise.resolve({ default: ui }) });
}

beforeEach(() => {
  useHub.getState().setLocale("en");
  const lamp = (id: string, on: boolean) =>
    thing(id, { on }, { types: ["lamp.light"] });
  for (const message of synced(
    [lamp("lamp.on", true), lamp("lamp.off", false), lamp("lamp.gone", true)],
    [connection("lamp")],
  )) {
    useHub.getState().handle(message);
  }
  useHub.getState().handle(state("lamp.gone", { on: true }, "offline"));
  lampUi(LIGHT);
});

async function frame(id: string): Promise<HTMLElement> {
  const { container } = render(
    <CardFrame
      entity={useHub.getState().entities[id]!}
      size={{ w: 3, h: 2 }}
    />,
  );
  const card = container.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
  await waitFor(() =>
    expect(container.querySelector("[data-placeholder]")).not.toBeNull(),
  );
  return card;
}

test("a light that is on tones its card with its colour and level", async () => {
  const card = await frame("lamp.on");
  expect(card.hasAttribute("data-tone")).toBe(true);
  expect(card.style.getPropertyValue("--tone")).toBe("255 128 0");
  expect(card.style.getPropertyValue("--tone-level")).toBe("0.4");
  expect(card.style.getPropertyValue("--tone-on-dark")).toBe("255 128 0");
  expect(card.style.getPropertyValue("--tone-on-light")).toBe("232 116 0");
  expect(card.classList.contains("border-tone/30")).toBe(true);
  expect(
    card.querySelectorAll('[aria-hidden="true"].bg-tone-wash'),
  ).toHaveLength(1);
  expect(card.querySelector("svg.text-tone")).not.toBeNull();
});

test("a tone without a level shows at full strength", async () => {
  lampUi({ ...LIGHT, tone: () => hexTone("#102030") });
  const card = await frame("lamp.on");
  expect(card.style.getPropertyValue("--tone")).toBe("16 32 48");
  expect(card.style.getPropertyValue("--tone-level")).toBe("1");
});

test("an alarm tones its card in the theme's colour, not a colour of its own", async () => {
  lampUi({ ...LIGHT, tone: () => signalTone("alarm") });
  const card = await frame("lamp.on");
  expect(card.getAttribute("data-tone")).toBe("alarm");
  expect(card.style.getPropertyValue("--tone")).toBe("");
  expect(card.style.getPropertyValue("--tone-on-dark")).toBe("");
  expect(card.style.getPropertyValue("--tone-level")).toBe("1");
  expect(card.classList.contains("border-tone/30")).toBe(true);
});

test("a light that is off, or offline, or an entry without tone, or no entry draws no tone", async () => {
  const cases: [string, EntityUi | null][] = [
    ["lamp.off", LIGHT],
    ["lamp.gone", LIGHT],
    ["lamp.on", { ...LIGHT, tone: undefined }],
    ["lamp.on", null],
  ];
  for (const [id, light] of cases) {
    if (light) lampUi(light);
    else setLocalUis({ lamp: () => Promise.resolve({ default: {} }) });
    const card = await frame(id);
    expect(card.hasAttribute("data-tone")).toBe(false);
    expect(card.style.getPropertyValue("--tone")).toBe("");
    expect(card.style.getPropertyValue("--tone-level")).toBe("");
    expect(card.classList.contains("border-tone/30")).toBe(false);
    expect(card.querySelector(".bg-tone-wash")).toBeNull();
    expect(card.querySelector("svg.text-muted-foreground")).not.toBeNull();
  }
});

test("a measured card tells its height at its content's, once its entry is in", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      // The frame 200px tall, its body 150px and the body's content 60px.
      const height = this.dataset.card
        ? 200
        : this.dataset.scroll === "card"
          ? 150
          : 60;
      return { height } as DOMRect;
    },
  );
  lampUi({ ...LIGHT, card: () => <span>Lamp body</span> });
  const onMeasure = vi.fn<(px: number | null) => void>();
  render(
    <CardFrame
      entity={useHub.getState().entities["lamp.on"]!}
      size={{ w: 3, h: 2 }}
      onMeasure={onMeasure}
    />,
  );
  await screen.findByText("Lamp body");
  // Its header and borders (200 - 150) and its content (60).
  await waitFor(() => expect(onMeasure).toHaveBeenLastCalledWith(110));
  vi.restoreAllMocks();
});
