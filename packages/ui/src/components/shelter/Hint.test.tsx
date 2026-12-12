import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Hint } from "./Hint";

test("a hint's words show on a click, as a phone has no hover", async () => {
  render(
    <Hint text="76 of 255, fair">
      <span>bars</span>
    </Hint>,
  );
  fireEvent.click(screen.getByText("bars"));
  expect((await screen.findByRole("tooltip")).textContent).toBe(
    "76 of 255, fair",
  );
});
