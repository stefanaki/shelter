import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { LockKeyIcon, LockSimpleIcon } from "@phosphor-icons/react";
import type { CardSizes, Entity, Role } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import ZigbeeUi from "./index";
import type { DeviceState, Expose, LockState } from "./types.gen";

afterEach(() => vi.restoreAllMocks());

const IEEE = "0x00158d0007e3a5c1";
const LOCK = `zigbee.${IEEE}-lock`;
const NOW_S = Date.now() / 1000;

// A keypad lock that sees its door: locked by the keypad five minutes ago, after a wrong code.
const FRONT: LockState = {
  locked: true,
  lock_state: "locked",
  door_state: "closed",
  recent: [
    { action: "lock", source: "keypad", user: 3, at: NOW_S - 300 },
    {
      action: "unlock_failure_invalid_pin_or_id",
      source: "keypad",
      user: null,
      at: NOW_S - 420,
    },
    { action: "manual_unlock", source: "manual", user: null, at: NOW_S - 3600 },
  ],
};
// A lock with the fewest fields: it has not said whether it is locked, nor done anything.
const BACK: LockState = { recent: [] };

// As Zigbee2MQTT's lock exposes it (`e.pincode()`), cut to two parts.
const PIN_CODE: Expose = {
  type: "composite",
  name: "pin_code",
  label: "Pin code",
  property: "pin_code",
  access: 7,
  features: [
    {
      type: "numeric",
      name: "user",
      label: "User",
      property: "user",
      access: 2,
    },
    {
      type: "numeric",
      name: "pin_code",
      label: "PIN code",
      property: "pin_code",
      access: 2,
    },
  ],
};

const DEVICE: DeviceState = {
  battery: 64,
  link_quality: 80,
  last_seen: NOW_S - 120,
  writable: ["pin_code", "auto_relock_time", "sound_volume"],
  info: {
    ieee_address: IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    supports_ota: false,
  },
  config: [],
  values: [],
  options: [],
  restart_required: false,
  endpoints: [],
};

let host: ReturnType<typeof fakeHost>;
const sent = () =>
  host.calls.map(({ op, args, confirmed }) => ({ op, args, confirmed }));

const show = (
  value: LockState,
  size: keyof CardSizes | "detail" = "detail",
  more: {
    device?: DeviceState | null;
    role?: Role;
    extra?: Partial<Entity>;
  } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  host = fakeHost(
    [
      entity(
        LOCK,
        "zigbee.lock",
        { ...value },
        { name: "Front door", ...more.extra },
      ),
      ...(device === null
        ? []
        : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
    ],
    { role: more.role },
  );
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={LOCK} />
    ) : (
      <Card ui={ZigbeeUi} id={LOCK} size={size} />
    ),
  );
};
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const lockUi = ZigbeeUi.entities["zigbee.lock"];

test("a lock shows whether it is locked, then the door and its last action as the card grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(FRONT, size);
    expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
    const found = {
      line: screen.queryByText(/^Door closed/)?.textContent ?? null,
      ago: !!screen.queryByText("Locked 5 minutes ago"),
      how: !!screen.queryByText("Keypad, user 3"),
      facts: !!screen.queryByRole("list", { name: "Device" }),
      unlock: !!screen.queryByRole("button", { name: "Unlock" }),
    };
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    { line: "Door closed", ago: false, how: false, facts: false, unlock: true },
    { line: "Door closed", ago: true, how: false, facts: false, unlock: true },
    { line: "Door closed", ago: false, how: true, facts: true, unlock: true },
  ]);
  expect(lockUi.sizes).toEqual({
    min: [2, 2],
    default: [3, 2],
    max: [4, 3],
  });
  expect(lockUi.icon(host.entity(LOCK))).toBe(LockKeyIcon);
  expect(lockUi.tone?.(host.entity(LOCK))).toBeNull();
});

test("the button names what it does from four cells wide; below that its tooltip does", () => {
  const view = show(FRONT, "max");
  expect(button("Unlock").textContent).toBe("Unlock");
  view.unmount();
  show(FRONT, "default");
  expect(button("Unlock").textContent).toBe("");
});

test("a narrow card of a lock that does not see its door names its last action", () => {
  show({ ...FRONT, door_state: null }, "min");
  expect(screen.getByText("Locked 5 minutes ago")).toBeTruthy();
});

test("the largest card gives the last action with who and how, and when", () => {
  show(FRONT, "max");
  expect(screen.getByText("Keypad, user 3")).toBeTruthy();
  // Two rows of actions: the last one and the refused code before it.
  expect(screen.getByText("Unlock refused: wrong code")).toBeTruthy();
  expect(screen.queryByText("Unlocked by hand")).toBeNull();
  const when = screen.getByText("5 minutes ago");
  expect(when.tagName).toBe("TIME");
  expect(screen.getByText("64%")).toBeTruthy();
});

test("a lock with the fewest fields has not said, and offers to lock", () => {
  show(BACK, "max");
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  expect(
    screen.getByText("Nothing since the connection started."),
  ).toBeTruthy();
  expect(button("Lock")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
  expect(lockUi.icon(host.entity(LOCK))).toBe(LockSimpleIcon);
});

test("a low battery and a weak link mark a small card, even before the lock says", () => {
  show(BACK, "min", {
    device: { ...DEVICE, battery: 15, link_quality: 30 },
  });
  expect(screen.getByRole("img", { name: "Battery low: 15%" })).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Weak link to the network" }),
  ).toBeTruthy();
});

test("an unlocked lock's word stays in the foreground; only its glyph takes the on colour", () => {
  show({ ...FRONT, locked: false, lock_state: "unlocked" }, "default");
  const word = screen.getByText("Unlocked");
  expect(word.className).not.toMatch(/text-on/);
  expect(word.previousElementSibling?.getAttribute("class")).toMatch(/text-on/);
});

test("a detail offers one main action: unlock while locked, else lock", () => {
  const view = show(FRONT, "detail");
  expect(button("Unlock").dataset.variant).toBe("default");
  expect(button("Lock").dataset.variant).toBe("outline");
  view.unmount();
  show(BACK, "detail");
  expect(button("Lock").dataset.variant).toBe("default");
  expect(button("Unlock").dataset.variant).toBe("outline");
});

test("lock shows the lock locked at once, waits, and goes back when refused", async () => {
  show({ ...FRONT, locked: false, lock_state: "unlocked" }, "default");
  expect(screen.getByText("Unlocked")).toBeTruthy();
  fireEvent.click(button("Lock"));
  expect(screen.getByText("Locked")).toBeTruthy();
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
  expect(sent()).toEqual([
    { op: "zigbee.lock.lock", args: {}, confirmed: false },
  ]);
  act(() => host.calls[0]!.reject("Front door did not answer"));
  await waitFor(() => expect(screen.getByText("Unlocked")).toBeTruthy());
  expect(host.notices).toEqual(["Error: Front door did not answer"]);
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
});

test("unlock asks first, and sends nothing when the person cancels", () => {
  show(FRONT, "min");
  fireEvent.click(button("Unlock"));
  const dialog = screen.getByRole("alertdialog", {
    name: "Unlock Front door?",
  });
  expect(
    within(dialog).getByText("Anyone can open the door until it locks again."),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(sent()).toEqual([]);
  expect(screen.getByText("Locked")).toBeTruthy();
});

test("a confirmed unlock shows the lock unlocked at once and closes once it went through", async () => {
  show(FRONT, "min");
  fireEvent.click(button("Unlock"));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Unlock" }));
  await waitFor(() => expect(host.calls).toHaveLength(1));
  expect(sent()).toEqual([
    { op: "zigbee.lock.unlock", args: {}, confirmed: true },
  ]);
  expect(screen.getByText("Unlocked")).toBeTruthy();
  act(() => host.calls[0]!.resolve());
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("a refused unlock puts the lock back and keeps the question open", async () => {
  show(FRONT, "detail");
  fireEvent.click(button("Unlock"));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Unlock" }));
  await waitFor(() => expect(host.calls).toHaveLength(1));
  act(() => host.calls[0]!.reject("Front door is jammed"));
  await waitFor(() =>
    expect(screen.getAllByText("Locked").length).toBeGreaterThan(0),
  );
  expect(host.notices).toEqual(["Error: Front door is jammed"]);
  expect(screen.getByRole("alertdialog")).toBeTruthy();
});

test("a guest may lock, but not unlock", () => {
  show(FRONT, "default", { role: "guest" });
  expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
  act(() =>
    host.setValue(LOCK, { ...FRONT, locked: false, lock_state: "unlocked" }),
  );
  fireEvent.click(button("Lock"));
  expect(sent()).toEqual([
    { op: "zigbee.lock.lock", args: {}, confirmed: false },
  ]);
});

test("a guest's detail says that only an owner unlocks", () => {
  show(FRONT, "detail", { role: "guest" });
  expect(button("Lock")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
  expect(screen.getByText("Only an owner can unlock it.")).toBeTruthy();
});

test("a jammed lock says so and wants a look", () => {
  show({ ...FRONT, locked: false, lock_state: "not_fully_locked" }, "default");
  expect(screen.getByText("Jammed")).toBeTruthy();
  expect(screen.getByText("Not fully locked · Door closed")).toBeTruthy();
  expect(button("Lock")).toBeTruthy();
  expect(lockUi.tone?.(host.entity(LOCK))).toEqual({
    signal: "warning",
    level: 0.6,
  });
});

test("a door forced open rings the alarm", () => {
  show({ ...FRONT, door_state: "error_forced_open" }, "max");
  expect(screen.getByText("Door forced open")).toBeTruthy();
  expect(lockUi.tone?.(host.entity(LOCK))).toEqual({ signal: "alarm" });
});

test("a door the lock cannot tell about says nothing", () => {
  show({ ...FRONT, door_state: "undefined" }, "min");
  expect(screen.queryByText(/Door/)).toBeNull();
});

test("an unavailable lock keeps its state, its buttons wait, and it has no tone", () => {
  const view = show(FRONT, "default", {
    extra: { state: { value: { ...FRONT }, status: "offline", at: 0 } },
  });
  expect(screen.getByText("Locked")).toBeTruthy();
  expect(screen.getByText("Unavailable, last seen 2 minutes ago")).toBeTruthy();
  expect(button("Unlock").disabled).toBe(true);
  view.unmount();
  show({ ...FRONT, door_state: "error_forced_open" }, "default", {
    extra: { state: { value: { ...FRONT }, status: "offline", at: 0 } },
  });
  expect(lockUi.tone?.(host.entity(LOCK))).toBeNull();
});

test("a new action takes the place of the last", () => {
  show(FRONT, "max");
  act(() =>
    host.setValue(LOCK, {
      ...FRONT,
      locked: false,
      lock_state: "unlocked",
      recent: [
        { action: "key_unlock", source: "manual", user: null, at: NOW_S },
        ...FRONT.recent,
      ],
    }),
  );
  expect(screen.getByText("Unlocked")).toBeTruthy();
  expect(screen.getByText("Unlocked with a key")).toBeTruthy();
  expect(screen.getByText("just now")).toBeTruthy();
});

test("the detail lists the recent actions with who, how and when", () => {
  show(FRONT, "detail");
  const list = screen.getByRole("list", { name: "Recent activity" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "LockedKeypad, user 35 minutes ago",
    "Unlock refused: wrong codeKeypad7 minutes ago",
    "Unlocked by hand1 hour ago",
  ]);
  expect(screen.getByRole("list", { name: "Device" })).toBeTruthy();
});

test("the detail says where codes and users are set, when the lock takes them", () => {
  const view = show(FRONT, "detail");
  expect(screen.getByText("Codes and users")).toBeTruthy();
  view.unmount();
  show(FRONT, "detail", { device: { ...DEVICE, writable: [] } });
  expect(screen.queryByText("Codes and users")).toBeNull();
});

test("an owner's note opens the device's form at its codes, focused", () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  const { container } = show(FRONT, "detail", {
    device: {
      ...DEVICE,
      values: [{ expose: PIN_CODE, value: { user: 1, pin_code: 4821 } }],
    },
  });
  fireEvent.click(button("Set codes and users"));
  expect(
    container.querySelector("[data-detail]")?.getAttribute("data-detail"),
  ).toBe(`zigbee.${IEEE}@pin_code`);
  const codes = screen.getByRole("group", { name: "Pin code" });
  expect(document.activeElement).toBe(codes);
  expect(scroll.mock.contexts).toEqual([codes]);
});

test("a guest's note says that an owner sets the codes, with no way there", () => {
  show(FRONT, "detail", { role: "guest" });
  expect(
    screen.getByText(
      "PIN codes and users are kept on the lock itself. An owner sets them in its device's settings.",
    ),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Set codes and users" }),
  ).toBeNull();
});

test("a lock with nothing done since the connection started says so, and its device is not in Shelter", () => {
  show(BACK, "detail", { device: null });
  expect(
    screen.getByText("Nothing since the connection started."),
  ).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Device" })).toBeNull();
  expect(screen.queryByText("Codes and users")).toBeNull();
});

test("a lock reads in Greek", () => {
  show(FRONT, "default");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Κλειδωμένη")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Ξεκλείδωμα" })).toBeTruthy();
});
