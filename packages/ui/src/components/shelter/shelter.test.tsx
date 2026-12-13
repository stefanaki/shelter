import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PowerIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stateOf } from "../../hooks";
import { operations } from "../../operations";
import { entity, fakeHost, fakeScreen } from "../../testing";
import { ConfirmDialog } from "./ConfirmDialog";
import { useDialogEscape } from "./dialog-escape";
import { IconButton } from "./IconButton";
import { ResponsiveDialog } from "./ResponsiveDialog";
import { Switch as RegistrySwitch } from "../ui/switch";

function screenWidth(px: number) {
  fakeScreen((query) => {
    const least = /min-width: (\d+)px/.exec(query);
    return least !== null && px >= Number(least[1]);
  });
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

describe("the light scheme's registry looks", () => {
  it("draws a whole focus halo on light, and a scrim that dims the page", () => {
    screenWidth(1024);
    render(
      <ResponsiveDialog open onOpenChange={() => undefined} title="Desk lamp">
        <RegistrySwitch aria-label="Power" checked={false} />
      </ResponsiveDialog>,
    );
    const power = screen.getByRole("switch", { name: "Power" });
    expect(power.className.split(" ")).toEqual(
      expect.arrayContaining([
        "focus-visible:ring-ring",
        "dark:focus-visible:ring-ring/50",
      ]),
    );
    const scrim = document.querySelector('[data-slot="dialog-overlay"]')!;
    expect(scrim.className.split(" ")).toEqual(
      expect.arrayContaining(["bg-foreground/25", "dark:bg-background/80"]),
    );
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

  it("as a Drawer takes the focus as it opens, and holds it", async () => {
    screenWidth(390);
    fakeHost();
    function Behind() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <button>Behind</button>
          <ResponsiveDialog
            open={open}
            onOpenChange={setOpen}
            title="Desk lamp"
          >
            <button>Inside</button>
          </ResponsiveDialog>
        </>
      );
    }
    render(<Behind />);
    const opener = screen.getByRole("button", { name: "Open" });
    act(() => opener.focus());
    fireEvent.click(opener);

    const drawer = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(drawer.contains(document.activeElement)).toBe(true),
    );
    // A field would bring up a phone's keyboard: the sheet itself takes the focus.
    expect(document.activeElement).toBe(drawer);

    act(() => document.querySelector<HTMLElement>("button")!.focus());
    expect(drawer.contains(document.activeElement)).toBe(true);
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
    "at %i px, gives Escape to the content that takes it, before going back or closing",
    (width) => {
      screenWidth(width);
      fakeHost();
      const closed: boolean[] = [];
      const back = vi.fn();
      function Field() {
        const [editing, setEditing] = useState(true);
        useDialogEscape(editing ? () => setEditing(false) : null);
        return editing ? <input aria-label="Name" autoFocus /> : <p>shown</p>;
      }
      render(
        <ResponsiveDialog
          open
          onOpenChange={(open) => void closed.push(open)}
          title="Desk lamp"
          back={back}
        >
          <Field />
        </ResponsiveDialog>,
      );
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), {
        key: "Escape",
      });
      expect(back).not.toHaveBeenCalled();
      expect(closed).toEqual([]);
      fireEvent.keyDown(screen.getByText("shown"), { key: "Escape" });
      expect(back).toHaveBeenCalledTimes(1);
      expect(closed).toEqual([]);
    },
  );

  it.each([390, 1024])(
    "at %i px, keeps Back in place and its focus while the step back waits, and says why",
    (width) => {
      screenWidth(width);
      fakeHost();
      const back = vi.fn();
      const step = (waits: string | null) => (
        <ResponsiveDialog
          open
          onOpenChange={() => undefined}
          title="Bind"
          back={back}
          backWaits={waits}
        >
          <p>clusters</p>
        </ResponsiveDialog>
      );
      const { rerender } = render(step(null));
      const button = screen.getByRole("button", { name: "Back" });
      act(() => button.focus());
      rerender(step("Binding…"));
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(false);
      expect(document.activeElement).toBe(button);
      // The tooltip, which the focus opens, describes it too.
      const described = button
        .getAttribute("aria-describedby")!
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent);
      expect(described).toContain("Binding…");
      fireEvent.click(button);
      fireEvent.keyDown(screen.getByText("clusters"), { key: "Escape" });
      expect(back).not.toHaveBeenCalled();

      rerender(step(null));
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      fireEvent.click(button);
      expect(back).toHaveBeenCalledTimes(1);
    },
  );

  it("closes on Escape once its content lets Escape go", () => {
    fakeHost();
    const closed: boolean[] = [];
    function Field({ taking }: { taking: boolean }) {
      useDialogEscape(taking ? () => undefined : null);
      return <input aria-label="Name" autoFocus />;
    }
    const dialog = (taking: boolean) => (
      <ResponsiveDialog
        open
        onOpenChange={(open) => void closed.push(open)}
        title="Desk lamp"
      >
        <Field taking={taking} />
      </ResponsiveDialog>
    );
    const { rerender } = render(dialog(true));
    const input = screen.getByRole("textbox", { name: "Name" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(closed).toEqual([]);
    rerender(dialog(false));
    fireEvent.keyDown(input, { key: "Escape" });
    expect(closed).toEqual([false]);
  });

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

interface FixtureOperations {
  "test.connection.remove": {
    args: { id: string };
    result: { removed: number };
  };
  "test.alert.remove": { args: Record<string, never>; result: null };
  "test.lock.unlock": { args: Record<string, never>; result: null };
  "test.device.remove": { args: { force?: boolean }; result: null };
}

const fixture = operations<FixtureOperations>();

describe("ConfirmDialog", () => {
  it("runs the operation as confirmed and hands onDone its typed result", async () => {
    const host = fakeHost([], { answer: () => ({ removed: 1 }) });
    const removed: number[] = [];
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Remove the connection?"
        operations={fixture}
        target="connections"
        op="test.connection.remove"
        args={{ id: "tapo.desk" }}
        onDone={(result) => removed.push(result.removed)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(removed).toEqual([1]));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(host.notices).toEqual([]); // no failure shown
  });

  it("hands a long call to onCall and closes at once", async () => {
    const host = fakeHost();
    const calls: Promise<{ removed: number }>[] = [];
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Remove the connection?"
        operations={fixture}
        target="connections"
        op="test.connection.remove"
        args={{ id: "tapo.desk" }}
        onCall={(call) => calls.push(call)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(calls).toHaveLength(1);
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]!.confirmed).toBe(true);
    act(() => host.calls[0]!.resolve({ removed: 2 }));
    await expect(calls[0]).resolves.toEqual({ removed: 2 });
  });

  it("leaves a handed-over call's failure to the caller", async () => {
    const host = fakeHost();
    const calls: Promise<{ removed: number }>[] = [];
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Remove the connection?"
        operations={fixture}
        target="connections"
        op="test.connection.remove"
        args={{ id: "tapo.desk" }}
        onCall={(call) => calls.push(call)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));
    act(() => host.calls[0]!.reject("busy"));

    await expect(calls[0]).rejects.toThrow("busy");
    expect(host.notices).toEqual([]);
  });

  it("draws a destructive confirm in the destructive colour", () => {
    fakeHost();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Remove?"
        operations={fixture}
        target="test"
        op="test.alert.remove"
        args={{}}
        destructive
      />,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.className).toContain("bg-destructive");
    expect(confirm.className).not.toContain("bg-primary");
  });

  it("stays open on Escape while its call is on its way", async () => {
    const host = fakeHost([entity("test.door", "test.lock", { locked: true })]);
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Unlock?"
        operations={fixture}
        target="test.door"
        op="test.lock.unlock"
        args={{}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => host.calls[0]!.resolve({}));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows its change at once, waits with a spinner, and rolls back a refusal", async () => {
    const host = fakeHost([entity("test.door", "test.lock", { locked: true })]);
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Unlock?"
        operations={fixture}
        target="test.door"
        op="test.lock.unlock"
        args={{}}
        optimistic={{ entityId: "test.door", patch: { locked: false } }}
      />,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    fireEvent.click(confirm);
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(stateOf(host.entity("test.door"))).toEqual({ locked: false });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect(confirm.querySelector("svg.animate-spin")).toBeTruthy();
    act(() => host.calls[0]!.reject("jammed"));
    await waitFor(() =>
      expect(stateOf(host.entity("test.door"))).toEqual({ locked: true }),
    );
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });

  it("holds the choices its call takes between the question and the buttons", async () => {
    const host = fakeHost();
    function Removal() {
      const [force, setForce] = useState(false);
      return (
        <ConfirmDialog
          open
          onOpenChange={() => undefined}
          title="Remove?"
          operations={fixture}
          target="test.hall"
          op="test.device.remove"
          args={{ force }}
        >
          <label>
            <input
              type="checkbox"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
            />
            Force
          </label>
        </ConfirmDialog>
      );
    }
    render(<Removal />);
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Force" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]!.args).toEqual({ force: true });
  });

  it("passes confirmed to the host", async () => {
    const host = fakeHost();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Remove?"
        operations={fixture}
        target="test.hall"
        op="test.device.remove"
        args={{}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]).toMatchObject({
      target: "test.hall",
      op: "test.device.remove",
      args: {},
      confirmed: true,
    });
  });

  it("makes a wrong operation, argument or use of the result a type error", () => {
    const typeErrors = () => (
      <>
        <ConfirmDialog
          open
          onOpenChange={() => undefined}
          title="Remove?"
          operations={fixture}
          target="test"
          // @ts-expect-error: no such operation in the map
          op="test.connection.rename"
          args={{ id: "a" }}
        />
        <ConfirmDialog
          open
          onOpenChange={() => undefined}
          title="Remove?"
          operations={fixture}
          target="test"
          op="test.connection.remove"
          // @ts-expect-error: `id` is a string
          args={{ id: 1 }}
        />
        <ConfirmDialog
          open
          onOpenChange={() => undefined}
          title="Remove?"
          operations={fixture}
          target="test"
          op="test.device.remove"
          // @ts-expect-error: the removal has no `block`
          args={{ block: true }}
        />
        <ConfirmDialog
          open
          onOpenChange={() => undefined}
          title="Remove?"
          operations={fixture}
          target="test"
          op="test.connection.remove"
          args={{ id: "a" }}
          // @ts-expect-error: the result is a count, not a list
          onDone={(result) => result.map(String)}
        />
      </>
    );
    expect(typeErrors).toBeTypeOf("function");
  });
});
