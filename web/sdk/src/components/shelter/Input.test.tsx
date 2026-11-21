import { setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeHost } from "../../testing";
import { Input } from "../ui/input";
import { SearchField } from "./SearchField";

it("lets the remote reach a text field; OK puts the caret in it", async () => {
  fakeHost();
  render(<Input aria-label="Search" focusKey="search" />);
  const field = screen.getByRole("textbox", { name: "Search" });
  await act(() => setFocus("search"));
  await waitFor(() => expect(field.dataset.focused).toBe("true"));
  expect(document.activeElement).not.toBe(field);
  fireEvent.keyDown(window, { keyCode: 13 });
  await waitFor(() => expect(document.activeElement).toBe(field));
});

it("reaches a search field as one place, with its ring", async () => {
  fakeHost();
  render(<SearchField label="Find" focusKey="find" onSearch={() => undefined} />);
  const field = screen.getByRole("searchbox", { name: "Find" });
  await act(() => setFocus("find"));
  await waitFor(() => expect(field.dataset.focused).toBe("true"));
});
