import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DetailRouteContext, type Entity } from "../../host";
import type { PluginUi } from "../../plugin-ui";
import { Detail, entity, fakeHost, fakeScreen, isPlace } from "../../testing";
import { DetailLink } from "./DetailLink";
import { Place } from "./Place";

const LOCK = entity("z.lock", "z.lock");
const DEVICE = entity("z.device", "z.device");

function DeviceDetail({ at }: { entity: Entity; at: string | null }) {
  const [folded, setFolded] = useState(false);
  return (
    <>
      <button onClick={() => setFolded(!folded)}>Fold</button>
      {!folded && (
        <Place active={at === "codes"}>
          <div role="group" aria-label="Codes">
            <input aria-label="Code" />
          </div>
        </Place>
      )}
    </>
  );
}

const UI: PluginUi = {
  entities: {
    "z.lock": {
      detail: () => (
        <DetailLink entity="z.device" at="codes">
          Set the codes
        </DetailLink>
      ),
    },
    "z.device": { detail: DeviceDetail },
  },
};

function lessMotion(reduce: boolean) {
  fakeScreen((query) => reduce && query === "(prefers-reduced-motion: reduce)");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a link opens another entity's detail at a place: in view, focused and lit for a moment", () => {
  vi.useFakeTimers();
  lessMotion(false);
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  fakeHost([LOCK, DEVICE]);
  const { container } = render(<Detail ui={UI} id="z.lock" />);
  fireEvent.click(screen.getByRole("button", { name: "Set the codes" }));

  expect(
    container.querySelector("[data-detail]")?.getAttribute("data-detail"),
  ).toBe("z.device@codes");
  const codes = screen.getByRole("group", { name: "Codes" });
  expect(document.activeElement).toBe(codes);
  expect(scroll.mock.contexts).toEqual([codes]);
  expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
  expect(codes.hasAttribute("data-lit")).toBe(true);
  act(() => vi.advanceTimersByTime(2000));
  expect(codes.hasAttribute("data-lit")).toBe(false);
});

test("the light goes out, its timer with it, once the place is gone", () => {
  vi.useFakeTimers();
  fakeHost([DEVICE]);
  render(<Detail ui={UI} id="z.device" at="codes" />);
  const codes = screen.getByRole("group", { name: "Codes" });
  expect(codes.hasAttribute("data-lit")).toBe(true);
  const lit = vi.getTimerCount();
  fireEvent.click(screen.getByRole("button", { name: "Fold" }));
  expect(vi.getTimerCount()).toBe(lit - 1);
});

test("the light goes out, its timer with it, once the place is no longer the one opened", () => {
  vi.useFakeTimers();
  const route = {
    open: () => undefined,
    returnedFrom: null,
    arrive: () => true,
  };
  const place = (active: boolean) => (
    <DetailRouteContext.Provider value={route}>
      <Place active={active}>
        <div role="group" aria-label="Codes" />
      </Place>
    </DetailRouteContext.Provider>
  );
  const { rerender } = render(place(true));
  const codes = screen.getByRole("group", { name: "Codes" });
  expect(isPlace(codes)).toBe(true);
  expect(codes.hasAttribute("data-lit")).toBe(true);
  const lit = vi.getTimerCount();
  rerender(place(false));
  expect(codes.hasAttribute("data-lit")).toBe(false);
  expect(vi.getTimerCount()).toBe(lit - 1);
});

test("in StrictMode, the place lights up all the same, and goes out", () => {
  vi.useFakeTimers();
  fakeHost([DEVICE]);
  render(
    <StrictMode>
      <Detail ui={UI} id="z.device" at="codes" />
    </StrictMode>,
  );
  const codes = screen.getByRole("group", { name: "Codes" });
  expect(document.activeElement).toBe(codes);
  expect(codes.hasAttribute("data-lit")).toBe(true);
  act(() => vi.advanceTimersByTime(2000));
  expect(codes.hasAttribute("data-lit")).toBe(false);
});

test("where the person asks for less motion, the place shows at once", () => {
  lessMotion(true);
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  fakeHost([DEVICE]);
  render(<Detail ui={UI} id="z.device" at="codes" />);
  expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
});

test("the place shows itself once: mounted again, it leaves the focus where it is", () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  fakeHost([DEVICE]);
  render(<Detail ui={UI} id="z.device" at="codes" />);
  const fold = screen.getByRole("button", { name: "Fold" });
  fold.focus();
  fireEvent.click(fold);
  fireEvent.click(fold);
  expect(screen.getByRole("group", { name: "Codes" })).toBeTruthy();
  expect(document.activeElement).toBe(fold);
  expect(scroll).toHaveBeenCalledTimes(1);
});

test("a detail opened at its top leaves its places alone", () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  fakeHost([DEVICE]);
  render(<Detail ui={UI} id="z.device" />);
  const codes = screen.getByRole("group", { name: "Codes" });
  expect(codes.hasAttribute("data-lit")).toBe(false);
  expect(codes.hasAttribute("tabindex")).toBe(false);
  expect(document.activeElement).toBe(document.body);
  expect(scroll).not.toHaveBeenCalled();
});

test("a link to an entity this client does not see shows nothing", () => {
  fakeHost([LOCK]);
  render(<Detail ui={UI} id="z.lock" />);
  expect(screen.queryByRole("button")).toBeNull();
});

test("come back from the detail it opened, the link takes the focus again", () => {
  fakeHost([LOCK, DEVICE]);
  const route = (at: string | null) => ({
    open: () => undefined,
    returnedFrom: { entity: "z.device", at },
    arrive: () => false,
  });
  const { rerender } = render(
    <DetailRouteContext.Provider value={route(null)}>
      <DetailLink entity="z.device" at="codes">
        Set the codes
      </DetailLink>
    </DetailRouteContext.Provider>,
  );
  // Another place of that detail was come back from.
  expect(document.activeElement).toBe(document.body);
  rerender(
    <DetailRouteContext.Provider value={route("codes")}>
      <DetailLink entity="z.device" at="codes">
        Set the codes
      </DetailLink>
    </DetailRouteContext.Provider>,
  );
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Set the codes" }),
  );
});
