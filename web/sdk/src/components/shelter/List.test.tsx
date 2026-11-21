import { setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { List, ListRow } from "./List";

describe("List", () => {
  it("names itself; a row's title and meta open its link, its actions stay apart", () => {
    const onClick = vi.fn();
    render(
      <List label="Scenes">
        <ListRow title="Movie night" meta={<span>3 steps</span>} href="#/scene" actions={<button onClick={onClick}>Run</button>} />
        <ListRow title="Morning" />
      </List>,
    );
    const rows = screen.getAllByRole("listitem");
    expect(screen.getByRole("list", { name: "Scenes" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Movie night/ }).getAttribute("href")).toBe("#/scene");
    expect(rows[1]!.querySelector("a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("lets the TV remote reach a row's link", async () => {
    render(
      <List>
        <ListRow title="Movie night" href="#/scene" focusKey="movie" />
      </List>,
    );
    act(() => setFocus("movie"));
    await waitFor(() => expect(screen.getByRole("link", { name: "Movie night" }).dataset.focused).toBe("true"));
  });
});
