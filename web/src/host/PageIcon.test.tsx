import { FlowArrow, House, Newspaper, SquaresFour } from "@phosphor-icons/react";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";
import { NavIcon } from "./PageIcon";

/** The SVG an element draws. */
function svg(element: ReactElement): string {
  return render(element).container.innerHTML;
}

test("a page draws the icon its name gives", () => {
  expect(svg(<NavIcon icon="flow-arrow" />)).toBe(svg(<FlowArrow aria-hidden />));
  expect(svg(<NavIcon icon="newspaper" />)).toBe(svg(<Newspaper aria-hidden />));
});

test.each(["chart-line", "constructor", null])("the name %s draws the default", (name) => {
  expect(svg(<NavIcon icon={name} />)).toBe(svg(<SquaresFour aria-hidden />));
});

test("a component is drawn as it is", () => {
  expect(svg(<NavIcon icon={House} />)).toBe(svg(<House aria-hidden />));
});

test("the active item's icon is filled", () => {
  expect(svg(<NavIcon icon="flow-arrow" active />)).toBe(svg(<FlowArrow weight="fill" aria-hidden />));
  expect(svg(<NavIcon icon="flow-arrow" active />)).not.toBe(svg(<NavIcon icon="flow-arrow" />));
});
