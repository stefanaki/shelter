import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { PowerIcon } from "@phosphor-icons/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHost } from "../../testing";
import { ConfirmDialog } from "./ConfirmDialog";
import { IconButton } from "./IconButton";
import { ResponsiveDialog } from "./ResponsiveDialog";

function screenWidth(px: number) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches:
          /min-width: (\d+)px/.test(query) &&
          px >= Number(/min-width: (\d+)px/.exec(query)![1]),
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
    render(<IconButton icon={PowerIcon} label="Turn off" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Turn off" });
    expect(button.textContent).toBe("");
    act(() => button.focus());
    expect(await screen.findByRole("tooltip")).toHaveProperty(
      "textContent",
      "Turn off",
    );
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("ResponsiveDialog", () => {
  const dialog = () =>
    render(
      <ResponsiveDialog open onOpenChange={() => undefined} title="Desk lamp">
        <p>controls</p>
      </ResponsiveDialog>,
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
  it.each([390, 1024])(
    "at %i px, keeps the title and the footer out of the scrolling body",
    (width) => {
      screenWidth(width);
      render(
        <ResponsiveDialog
          open
          onOpenChange={() => undefined}
          title="Desk lamp"
          footer={<button type="button">Save</button>}
        >
          <p>controls</p>
        </ResponsiveDialog>,
      );
      const body = document.querySelector('[data-scroll="dialog"]')!;
      expect(body.textContent).toContain("controls");
      expect(body.textContent).not.toContain("Desk lamp");
      expect(body.textContent).not.toContain("Save");
    },
  );

  it.each([390, 1024])(
    "at %i px, scrolls the body back to its top when `scrollKey` changes",
    (width) => {
      screenWidth(width);
      const sheet = (key: string) => (
        <ResponsiveDialog
          open
          onOpenChange={() => undefined}
          title="Article"
          size="fixed"
          scrollKey={key}
        >
          <p>{key}</p>
        </ResponsiveDialog>
      );
      const { rerender } = render(sheet("one"));
      const body = document.querySelector('[data-scroll="dialog"]')!;
      const scroller =
        body.querySelector("[data-radix-scroll-area-viewport]") ?? body;
      scroller.scrollTop = 120;
      expect(scroller.scrollTop).toBe(120);
      rerender(sheet("two"));
      expect(scroller.scrollTop).toBe(0);
    },
  );

  it.each([390, 1024])(
    "at %i px, focuses `initialFocus` on open, a link too",
    async (width) => {
      screenWidth(width);
      function WithLink() {
        const link = useRef<HTMLAnchorElement>(null);
        return (
          <ResponsiveDialog
            open
            onOpenChange={() => undefined}
            title="Article"
            initialFocus={link}
            footer={
              <a ref={link} href="https://news.test/1">
                Read
              </a>
            }
          >
            <button type="button">Previous</button>
          </ResponsiveDialog>
        );
      }
      render(<WithLink />);
      await waitFor(() =>
        expect(document.activeElement?.textContent).toBe("Read"),
      );
    },
  );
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
        target="connections"
        op="connections.remove"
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
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Remove?"
        target="k8s"
        op="k8s.remove_alert"
        args={{}}
        destructive
      />,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.className).toContain("bg-destructive");
    expect(confirm.className).not.toContain("bg-primary");
  });

  it("passes confirmed to the host", async () => {
    const host = fakeHost();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Restart?"
        target="k8s.web"
        op="k8s.pod.restart"
        args={{}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]).toMatchObject({
      target: "k8s.web",
      op: "k8s.pod.restart",
      args: {},
      confirmed: true,
    });
  });
});
