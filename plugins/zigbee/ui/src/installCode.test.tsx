import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLOSED,
  ONLINE,
  OPEN,
  calls,
  host,
  hub,
  settle,
  show,
} from "./pairing.fixtures";
import cases from "../../tests/install_codes.json";
import { checkInstallCode, readInstallCode } from "./InstallCode";

const QR = "Z:0017880109ABCDEF$I:83FED3407A939723A5C639B26916D505C3B5";

const form = () => screen.getByRole("region", { name: "Install code" });
const field = () => within(form()).getByRole("textbox", { name: "Code" });
const add = () => within(form()).getByRole("button", { name: "Add the code" });
const type = (text: string) =>
  fireEvent.change(field(), { target: { value: text } });

afterEach(() => vi.restoreAllMocks());

describe("an install code", () => {
  it("says when a device needs one, and where its code is", async () => {
    show(CLOSED);
    await settle();

    expect(form().textContent).toContain(
      "It is printed on the device or its box, often as a QR code.",
    );
    expect(field().getAttribute("spellcheck")).toBe("false");
    // An example, not a code that reads as already typed in.
    expect(field().getAttribute("placeholder")).toMatch(/^e\.g\. Z:/);
  });

  it("is checked as the hub checks it once the person leaves the field, then as they type", async () => {
    show(CLOSED);
    await settle();

    type("83FED3407A939723");
    expect(within(form()).queryByRole("alert")).toBeNull();
    fireEvent.blur(field());
    expect(within(form()).getByRole("alert").textContent).toContain(
      "Zigbee2MQTT does not read this.",
    );
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toBe(
      within(form()).getByRole("alert").id,
    );

    type("Z:0017880109ABCDEF$I:83FED3407A9");
    expect(within(form()).getByRole("alert").textContent).toBe(
      "Its key is not 6, 8, 12 or 16 bytes in hex, with its CRC or without it.",
    );
    fireEvent.click(add());
    await settle();
    expect(calls()).toEqual([]);

    type(QR);
    expect(within(form()).queryByRole("alert")).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBe("false");
    expect(form().textContent).toContain(
      "Reads as the code of 0x0017880109abcdef",
    );
  });

  it("sends a key pasted in groups without its spaces and dashes, then says to open the network", async () => {
    show(CLOSED);
    await settle();
    let answer: (value: null) => void = () => undefined;
    hub.then = () =>
      new Promise((resolve) => {
        answer = resolve;
      });

    type("0017880109ABCDEF | 83FE-D340-7A93-9723 A5C6-39B2-6916-D505 C3B5");
    fireEvent.keyDown(field(), { key: "Enter" });
    await settle();

    expect(calls()).toEqual([
      [
        "zigbee",
        "zigbee.add_install_code",
        { code: "0017880109ABCDEF|83FED3407A939723A5C639B26916D505C3B5" },
      ],
    ]);
    expect(add().getAttribute("aria-busy")).toBe("true");
    expect((add() as HTMLButtonElement).disabled).toBe(true);
    expect(field().hasAttribute("readonly")).toBe(true);

    await act(async () => answer(null));
    const added = within(form()).getByRole("status", {
      name: "Install code added for 0x0017880109abcdef",
    });
    expect(added.textContent).toContain(
      "Now open the network and put the device in pairing mode.",
    );
    expect((field() as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(
      within(added).getByRole("button", { name: "To Open the network" }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Open the network" }),
    );
  });

  it("says to pair the device now when the network is open", async () => {
    show(OPEN);
    await settle();

    type(QR);
    fireEvent.click(add());
    await settle();

    const added = within(form()).getByRole("status", {
      name: "Install code added for 0x0017880109abcdef",
    });
    expect(added.textContent).toContain(
      "The network is open: put the device in pairing mode now.",
    );
    expect(within(added).queryByRole("button")).toBeNull();
  });

  it("says why the hub refused it, and keeps it to try again", async () => {
    show(CLOSED);
    await settle();
    hub.then = () => {
      throw new Error("Zigbee2MQTT did not answer install_code/add");
    };

    type(QR);
    fireEvent.click(add());
    await settle();

    const failed = within(form()).getByRole("status", {
      name: "The install code was not added",
    });
    expect(failed.textContent).toContain(
      "Zigbee2MQTT did not answer install_code/add",
    );
    expect(host.notices).toEqual([]);
    expect((field() as HTMLTextAreaElement).value).toBe(QR);
    expect((add() as HTMLButtonElement).disabled).toBe(false);
  });

  it("waits while Zigbee2MQTT is not online", async () => {
    show(CLOSED, {
      status: { ...ONLINE, online: false, problem: "Zigbee2MQTT is offline" },
    });
    await settle();

    type(QR);
    expect((add() as HTMLButtonElement).disabled).toBe(true);
    expect(form().textContent).toContain(
      "Zigbee2MQTT takes a code only while it is online.",
    );
  });
});

describe("an install code, checked as the hub checks it", () => {
  it.each(cases.accepted)("takes %j", (code) => {
    expect(checkInstallCode(code.trim())).toMatchObject({
      ok: true,
      code: code.trim(),
    });
  });

  it.each(cases.refused)("refuses $code for its $why", ({ code, why }) => {
    expect(checkInstallCode(code.trim())).toEqual({ ok: false, problem: why });
  });

  it("names the device's address as Zigbee2MQTT does", () => {
    expect(
      checkInstallCode("90FD9FFFFE00C2B5|83FED3407A939723A5C639B26916D505C3B5"),
    ).toMatchObject({ address: "0x90fd9ffffe00c2b5" });
  });

  it("refuses nothing typed, and marks alone as no format", () => {
    expect(readInstallCode("   ")).toEqual({ ok: false, problem: "empty" });
    expect(readInstallCode("- --")).toEqual({ ok: false, problem: "format" });
  });
});

describe("an install code as typed", () => {
  it("is sent as typed, trimmed, when the hub reads it so", () => {
    const hue = "  HUE:Z:8f1a6c9e4b2d7f3c0a5e M:0017880109abcdef D:RXX ";
    expect(readInstallCode(hue)).toMatchObject({ ok: true, code: hue.trim() });
  });

  it("drops the spaces and dashes between a key's groups when it reads only without them", () => {
    expect(
      readInstallCode(
        "90FD 9FFF FE00 C2B5 | 83FE-D340-7A93-9723 A5C6-39B2-6916-D505 C3B5\n",
      ),
    ).toEqual({
      ok: true,
      code: "90FD9FFFFE00C2B5|83FED3407A939723A5C639B26916D505C3B5",
      address: "0x90fd9ffffe00c2b5",
    });
  });

  it("says what is wrong with the key once its format reads", () => {
    expect(readInstallCode("Z:286DCD0000187FB7$I:52DD FBC6 C4E")).toEqual({
      ok: false,
      problem: "key",
    });
    expect(readInstallCode("83FED3407A939723")).toEqual({
      ok: false,
      problem: "format",
    });
  });
});
