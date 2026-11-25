import {
  FlowArrowIcon,
  HouseIcon,
  NewspaperIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";
import { NavIcon } from "./PageIcon";

/** The SVG an element draws. */
function svg(element: ReactElement): string {
  return render(element).container.innerHTML;
}

test("a page draws the icon its name gives", () => {
  expect(svg(<NavIcon icon="flow-arrow" />)).toBe(
    svg(<FlowArrowIcon aria-hidden />),
  );
  expect(svg(<NavIcon icon="newspaper" />)).toBe(
    svg(<NewspaperIcon aria-hidden />),
  );
});

test.each(["chart-line", "constructor", null])(
  "the name %s draws the default",
  (name) => {
    expect(svg(<NavIcon icon={name} />)).toBe(
      svg(<SquaresFourIcon aria-hidden />),
    );
  },
);

test("a component is drawn as it is", () => {
  expect(svg(<NavIcon icon={HouseIcon} />)).toBe(
    svg(<HouseIcon aria-hidden />),
  );
});

test("the active item's icon is filled", () => {
  expect(svg(<NavIcon icon="flow-arrow" active />)).toBe(
    svg(<FlowArrowIcon weight="fill" aria-hidden />),
  );
  expect(svg(<NavIcon icon="flow-arrow" active />)).not.toBe(
    svg(<NavIcon icon="flow-arrow" />),
  );
});
