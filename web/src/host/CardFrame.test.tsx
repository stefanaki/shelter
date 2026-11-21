import { hexTone, type EntityOut, type PluginUi } from "@shelter/sdk";
import { render } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { connection, thing } from "../core/testing";
import { CardFrame } from "./CardFrame";
import { setLocalUis } from "./loader";

const LAMP: PluginUi = {
  sizes: { "test.thing": { min: [2, 2], default: [3, 2], max: [4, 4] } },
  tone: (entity) => (entity.state?.value?.on ? hexTone("#ff8000", 0.4) : null),
};

const lamps = [
  thing("lamp.on", { on: true }),
  thing("lamp.off", { on: false }),
  thing("lamp.gone", { on: true }, { state: { value: { on: true }, status: "offline", at: 0 } }),
];

beforeEach(() => {
  useHub.getState().setLocale("en");
  useHub.getState().handle({ type: "sync", entities: lamps, connections: [connection("lamp")], pages: [] });
  setLocalUis({ lamp: () => Promise.resolve({ default: LAMP }) });
});

/** The card element of a framed entity. */
function frame(entity: EntityOut, ui: PluginUi | null = LAMP): HTMLElement {
  const { container } = render(<CardFrame entity={entity} ui={ui} size={{ w: 3, h: 2 }} />);
  return container.querySelector<HTMLElement>(`[data-card="${entity.id}"]`)!;
}

test("a light that is on tones its card with its colour and level", () => {
  const card = frame(lamps[0]!);
  expect(card.hasAttribute("data-tone")).toBe(true);
  expect(card.style.getPropertyValue("--tone")).toBe("255 128 0");
  expect(card.style.getPropertyValue("--tone-level")).toBe("0.4");
  expect(card.style.getPropertyValue("--tone-on-dark")).toBe("255 128 0");
  expect(card.style.getPropertyValue("--tone-on-light")).toBe("232 116 0");
  expect(card.classList.contains("border-tone/30")).toBe(true);
  expect(card.querySelectorAll('[aria-hidden="true"].bg-tone-wash')).toHaveLength(1);
  expect(card.querySelector("svg.text-tone")).not.toBeNull();
});

test("a tone without a level shows at full strength", () => {
  const card = frame(lamps[0]!, { ...LAMP, tone: () => hexTone("#102030") });
  expect(card.style.getPropertyValue("--tone")).toBe("16 32 48");
  expect(card.style.getPropertyValue("--tone-level")).toBe("1");
});

test("a light that is off, or offline, or a plugin without tone draws no tone", () => {
  for (const [entity, ui] of [
    [lamps[1]!, LAMP],
    [lamps[2]!, LAMP],
    [lamps[0]!, { ...LAMP, tone: undefined }],
    [lamps[0]!, null],
  ] as const) {
    const card = frame(entity, ui);
    expect(card.hasAttribute("data-tone")).toBe(false);
    expect(card.style.getPropertyValue("--tone")).toBe("");
    expect(card.style.getPropertyValue("--tone-level")).toBe("");
    expect(card.classList.contains("border-tone/30")).toBe(false);
    expect(card.querySelector(".bg-tone-wash")).toBeNull();
    expect(card.querySelector("svg.text-muted-foreground")).not.toBeNull();
  }
});
