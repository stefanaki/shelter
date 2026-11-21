import { setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Power } from "@phosphor-icons/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurfaceContext } from "../../host";
import { fakeHost } from "../../testing";
import { ConfirmDialog } from "./ConfirmDialog";
import { IconButton } from "./IconButton";
import { ResponsiveDialog } from "./ResponsiveDialog";
import { Stat } from "./values";

function screenWidth(px: number) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: /min-width: (\d+)px/.test(query) && px >= Number(/min-width: (\d+)px/.exec(query)![1]),
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("IconButton", () => {
  it("names itself through aria-label and a tooltip", async () => {
    fakeHost();
    const onClick = vi.fn();
    render(<IconButton icon={Power} label="Turn off" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Turn off" });
    expect(button.textContent).toBe("");
    act(() => button.focus());
    expect(await screen.findByRole("tooltip")).toHaveProperty("textContent", "Turn off");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("ResponsiveDialog", () => {
  const dialog = (surface: "mobile" | "tv" = "mobile") =>
    render(
      <SurfaceContext.Provider value={surface}>
        <ResponsiveDialog open onOpenChange={() => undefined} title="Desk lamp">
          <p>controls</p>
        </ResponsiveDialog>
      </SurfaceContext.Provider>,
    );

  it("is a Drawer below md", () => {
    screenWidth(390);
    dialog();
    expect(document.querySelector('[data-dialog="drawer"]')).not.toBeNull();
    expect(screen.getByText("controls")).toBeDefined();
  });

  it("is a Dialog from md", () => {
    screenWidth(1024);
    dialog();
    expect(document.querySelector('[data-dialog="dialog"]')).not.toBeNull();
    expect(screen.getByRole("dialog", { name: "Desk lamp" })).toBeDefined();
  });

  it("is a Dialog on the TV at any width", () => {
    screenWidth(390);
    dialog("tv");
    expect(document.querySelector('[data-dialog="dialog"]')).not.toBeNull();
  });

  it("on the TV keeps the DOM focus on the dialog, not its first control", async () => {
    const focused = async (surface: "mobile" | "tv") => {
      screenWidth(1440);
      const view = render(
        <SurfaceContext.Provider value={surface}>
          <ResponsiveDialog open onOpenChange={() => undefined} title="Desk lamp">
            <button type="button">Power</button>
          </ResponsiveDialog>
        </SurfaceContext.Provider>,
      );
      await act(() => new Promise((r) => setTimeout(r, 0)));
      const active = document.activeElement;
      view.unmount();
      return active?.textContent === "Power" ? "control" : active?.getAttribute("data-dialog");
    };
    expect(await focused("mobile")).toBe("control");
    expect(await focused("tv")).toBe("dialog");
  });
});

describe("ConfirmDialog", () => {
  it("runs the operation as confirmed", async () => {
    const host = fakeHost([], { answer: () => "ok" });
    const onDone = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Remove the connection?"
        action="admin.remove_connection"
        args={{ id: "tapo.desk" }}
        onDone={onDone}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("ok"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(host.notices).toEqual([]); // no failure shown
  });

  it("draws a destructive confirm in the destructive colour", () => {
    fakeHost();
    render(<ConfirmDialog open onOpenChange={() => undefined} title="Remove?" action="x.remove" args={{}} destructive />);
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.className).toContain("bg-destructive");
    expect(confirm.className).not.toContain("bg-primary");
  });

  it("passes confirmed to the host", async () => {
    const host = fakeHost();
    render(
      <ConfirmDialog open onOpenChange={() => undefined} title="Restart?" action="k8s.restart" args={{ pod: "web" }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]).toMatchObject({ action: "k8s.restart", args: { pod: "web" }, confirmed: true });
  });

  it("lets norigin reach a ConfirmDialog's buttons", async () => {
    fakeHost();
    const { unmount } = render(<ConfirmDialog open onOpenChange={() => undefined} title="Restart?" action="k8s.restart" args={{}} />);
    const confirm = screen.getByRole("button", { name: "Confirm" });
    await act(() => setFocus("confirm-action"));
    await waitFor(() => expect(confirm.dataset.focused).toBe("true"));
    // Let the dialog's focus trap let go before the next test renders.
    unmount();
    await act(() => new Promise((r) => setTimeout(r, 0)));
  });
});

describe("focus on the TV", () => {
  it("lets norigin focus a page's headline number", async () => {
    fakeHost();
    const { container } = render(<Stat label="CPU" value="23" card focusKey="cpu" />);
    const card = container.firstElementChild as HTMLElement;
    await act(async () => setFocus("cpu"));
    await waitFor(() => expect(card.dataset.focused).toBe("true"));
  });

  it("lets norigin focus an SDK control", async () => {
    fakeHost();
    render(<IconButton icon={Power} label="Power" focusKey="power" />);
    const button = screen.getByRole("button", { name: "Power" });
    expect(button.dataset.focused).toBeUndefined();
    act(() => setFocus("power"));
    await waitFor(() => expect(button.dataset.focused).toBe("true"));
  });
});
