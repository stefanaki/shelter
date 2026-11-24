import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakeHost } from "../../testing";
import { SearchField } from "./SearchField";

describe("SearchField", () => {
  it("reports the trimmed text when sent, and nothing for blanks", () => {
    fakeHost();
    const onSearch = vi.fn();
    render(<SearchField label="Search" defaultValue="old" onSearch={onSearch} />);
    const field = screen.getByRole("searchbox", { name: "Search" });
    expect((field as HTMLInputElement).value).toBe("old");
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.submit(field);
    fireEvent.change(field, { target: { value: " blows " } });
    fireEvent.submit(field);
    expect(onSearch.mock.calls).toEqual([["blows"]]);
  });

  it("takes a placeholder of its own and a length limit", () => {
    fakeHost();
    render(<SearchField label="Search Spotify" placeholder="Songs, albums…" maxLength={200} onSearch={() => undefined} />);
    const field = screen.getByRole("searchbox", { name: "Search Spotify" });
    expect(field.getAttribute("placeholder")).toBe("Songs, albums…");
    expect(field.getAttribute("maxlength")).toBe("200");
  });
});
