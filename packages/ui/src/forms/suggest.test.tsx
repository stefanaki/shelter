import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormSpec, SuggestionOut } from "../wire.gen";
import { fakeHost } from "../testing";
import { input, object, save, sent, slot, spec, text, type } from "./fixtures";
import { SchemaForm, type Stored } from "./index";
import type { Suggest } from "./suggest";

beforeEach(() => {
  sent.length = 0;
  fakeHost();
});

const CAMERAS: SuggestionOut[] = [
  {
    value: "/dev/v4l/by-path/usb-0:5.2",
    label: "C270 HD WEBCAM",
    detail: "USB 5.2",
  },
  { value: "/dev/v4l/by-path/usb-0:6.1", label: "Brio", detail: null },
];

const desk = spec([
  slot("name", text(), { default: "Camera" }),
  slot("device", text({ suggest: "cameras" }), { default: "/dev/video0" }),
]);

/** A hub that answers each ask when the test says so. */
function hub() {
  const answers: ((found: readonly SuggestionOut[]) => void)[] = [];
  const suggest = vi.fn<Suggest>(
    () => new Promise((resolve) => answers.push(resolve)),
  );
  return {
    suggest,
    answers,
    answer: (found: readonly SuggestionOut[]) => answers.shift()?.(found),
  };
}

const drawWith = (
  form: FormSpec,
  suggest: Suggest | undefined,
  stored?: Stored,
) =>
  render(
    <SchemaForm
      form={form}
      stored={stored}
      suggest={suggest}
      onSubmit={(v) => void sent.push(v)}
    />,
  );
const open = () =>
  fireEvent.click(screen.getByRole("button", { name: "Suggestions" }));
const close = () =>
  fireEvent.keyDown(screen.getByRole("listbox", { name: "Suggestions" }), {
    key: "Escape",
  });

describe("SchemaForm suggestions", () => {
  it("asks once per opening, with the field's path and the draft, and shows a spinner meanwhile", async () => {
    const { suggest, answer } = hub();
    drawWith(desk, suggest);
    type("name", "Desk");
    type("device", "/dev/vid");

    open();
    expect(
      screen.getByRole("progressbar", { name: "Looking for suggestions…" }),
    ).toBeTruthy();
    expect(suggest).toHaveBeenCalledExactlyOnceWith(["device"], {
      name: "Desk",
      device: "/dev/vid",
    });
    answer(CAMERAS);
    expect(
      await screen.findByRole("option", { name: /C270 HD WEBCAM/ }),
    ).toBeTruthy();
    expect(screen.getByText("USB 5.2")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();

    close();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    open();
    expect(suggest).toHaveBeenCalledTimes(2);
  });

  it("ignores an answer to an earlier opening", async () => {
    const { suggest, answers } = hub();
    drawWith(desk, suggest);
    open();
    close();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    open();

    answers[1]!(CAMERAS.slice(1));
    expect(await screen.findByRole("option", { name: /Brio/ })).toBeTruthy();
    answers[0]!(CAMERAS);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Brio",
    ]);
  });

  it("puts a picked suggestion in the field, which saves it", async () => {
    const { suggest, answer } = hub();
    drawWith(desk, suggest);
    open();
    answer(CAMERAS);
    fireEvent.click(await screen.findByRole("option", { name: /Brio/ }));

    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(input("device").value).toBe("/dev/v4l/by-path/usb-0:6.1");
    expect(await save()).toEqual({ device: "/dev/v4l/by-path/usb-0:6.1" });
  });

  it("takes the keys: the list has the focus, and Enter picks the option chosen", async () => {
    const { suggest, answer } = hub();
    drawWith(desk, suggest);
    open();
    answer(CAMERAS);
    await screen.findByRole("option", { name: /Brio/ });
    const listbox = screen.getByRole("listbox", { name: "Suggestions" });
    await waitFor(() => expect(document.activeElement).toBe(listbox));

    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    fireEvent.keyDown(listbox, { key: "Enter" });

    await waitFor(() => expect(document.activeElement).toBe(input("device")));
    expect(input("device").value).toBe("/dev/v4l/by-path/usb-0:6.1");
  });

  it("keeps free text that no suggestion has", async () => {
    const { suggest, answer } = hub();
    drawWith(desk, suggest);
    type("device", "rtsp://door.lan/live");
    open();
    answer(CAMERAS);
    await screen.findByRole("option", { name: /Brio/ });
    close();

    expect(await save()).toEqual({ device: "rtsp://door.lan/live" });
  });

  it("says when there are no suggestions, also when the call fails", async () => {
    const { suggest, answer } = hub();
    drawWith(desk, suggest);
    open();
    answer([]);
    expect(await screen.findByText("No suggestions")).toBeTruthy();

    close();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    suggest.mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByText("No suggestions")).toBeTruthy();
  });

  it("names a field inside an object by its path, and leaves out what does not read yet", async () => {
    const output = object([
      slot("name", text({ min_length: 1 })),
      slot("sink", text({ suggest: "sinks", nullable: true }), {
        default: null,
      }),
    ]);
    const { suggest } = hub();
    drawWith(spec([slot("output", output), slot("note", text())]), suggest, {
      output: { name: "" },
    });
    type("note", "kitchen");

    open();

    expect(suggest).toHaveBeenCalledExactlyOnceWith(["output", "sink"], {
      note: "kitchen",
    });
  });

  it("is a plain input when the form has no hub to ask", () => {
    drawWith(desk, undefined);
    expect(input("device").value).toBe("/dev/video0");
    expect(screen.queryByRole("button", { name: "Suggestions" })).toBeNull();
  });
});
