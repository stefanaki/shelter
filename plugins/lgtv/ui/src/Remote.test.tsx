import { fireEvent, render, screen } from "@testing-library/react";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "@shelter/sdk";
import { Detail, entity, recordingHost } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import LgtvUi from "./index";
import { appList } from "./tv";

const ALL = ["power", "volume", "mute", "media", "remote", "input", "channels", "app_launch"];

const tvValue = {
  on: true,
  app: "com.webos.app.livetv",
  app_name: "Live TV",
  volume: 20,
  muted: false,
  apps: [
    { id: "netflix", name: "Netflix" },
    { id: "org.shelter.tv", name: "Shelter" },
  ],
  inputs: [
    { id: "HDMI_1", name: "HDMI 1", connected: true },
    { id: "HDMI_2", name: "HDMI 2", connected: false },
  ],
  input: null,
};

let sent: { action: string; args: Record<string, unknown> }[] = [];

const show = (value: Record<string, unknown>, capabilities = ALL) => {
  const host = recordingHost([entity("lgtv.tv", "tv", value, { capabilities })]);
  sent = host.sent;
  return render(<Detail ui={LgtvUi} id="lgtv.tv" />);
};

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const commands = () => sent.map((c) => (c.action === "tv.remote" ? c.args.command : c.action));

afterEach(() => vi.useRealTimers());

test("each key of the remote sends its command", () => {
  show(tvValue);
  const keys: [string, string][] = [
    ["Input", "source"],
    ["Volume up", "volume_up"],
    ["Volume down", "volume_down"],
    ["Up", "up"],
    ["Down", "down"],
    ["Left", "left"],
    ["Right", "right"],
    ["OK", "ok"],
    ["Next channel", "channel_up"],
    ["Previous channel", "channel_down"],
    ["Back", "back"],
    ["Home", "home"],
    ["TV settings", "settings"],
    ["Rewind", "rewind"],
    ["Play", "play"],
    ["Pause", "pause"],
    ["Stop", "stop"],
    ["Fast forward", "fast_forward"],
    ["Subtitles", "subtitles"],
    ["Audio track", "audio_track"],
    ["Info", "info"],
    ["TV guide", "guide"],
    ["Exit", "exit"],
    ["Mute", "mute"],
  ];
  for (const [name] of keys) press(name);
  expect(sent[0]).toEqual({ action: "tv.remote", args: { tv: "lgtv.tv", command: "source" } });
  expect(commands()).toEqual(keys.map(([, command]) => command));
});

test("a held arrow and a held channel key repeat", () => {
  vi.useFakeTimers();
  show(tvValue);
  for (const name of ["Right", "Next channel"]) {
    const key = button(name);
    fireEvent.pointerDown(key, { button: 0, pointerId: 1 });
    vi.advanceTimersByTime(REPEAT_DELAY_MS + REPEAT_EVERY_MS + 10);
    fireEvent.pointerUp(key, { pointerId: 1 });
    fireEvent.click(key);
  }
  expect(commands()).toEqual(["right", "right", "channel_up", "channel_up"]);
});

test("power turns the TV off; an off TV takes only the power key", () => {
  const { unmount } = show(tvValue);
  press("Power");
  expect(sent).toEqual([{ action: "tv.power", args: { tv: "lgtv.tv", on: false } }]);
  unmount();
  show({ ...tvValue, on: false });
  expect((button("Power") as HTMLButtonElement).disabled).toBe(false);
  expect((button("Up") as HTMLButtonElement).disabled).toBe(true);
  expect((button("Volume up") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("radiogroup", { name: "Apps" })).toBeNull();
});

test("only connected inputs are offered; numbers only on Live TV", () => {
  const { unmount } = show(tvValue);
  expect(screen.getByRole("radiogroup", { name: "Inputs" }).textContent).toBe("HDMI 1");
  fireEvent.click(screen.getByRole("radio", { name: "HDMI 1" }));
  expect(sent.at(-1)).toEqual({ action: "tv.open", args: { tv: "lgtv.tv", input: "HDMI_1" } });
  press("7");
  expect(commands().at(-1)).toBe("7");
  unmount();
  show({ ...tvValue, app: "netflix" });
  expect(screen.queryByRole("button", { name: "7" })).toBeNull();
});

test("an app opens, Shelter listed first", () => {
  show(tvValue);
  const apps = screen.getAllByRole("radio").map((r) => r.textContent);
  expect(apps.slice(0, 2)).toEqual(["Shelter", "Netflix"]);
  fireEvent.click(screen.getByRole("radio", { name: "Netflix" }));
  expect(sent.at(-1)).toEqual({ action: "tv.open", args: { tv: "lgtv.tv", app: "netflix" } });
});

test("apps past the limit open with a More choice", () => {
  const apps = Array.from({ length: 14 }, (_, i) => ({ id: `app${i}`, name: `App ${i}` }));
  show({ ...tvValue, apps });
  expect(screen.queryByRole("radio", { name: "App 13" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "2 more…" }));
  expect(screen.getByRole("radio", { name: "App 13" })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Fewer" }));
  expect(screen.queryByRole("radio", { name: "App 13" })).toBeNull();
  expect(sent).toEqual([]); // the toggle isn't an app launch
});

test("Shelter survives the limit", () => {
  const apps = Array.from({ length: 15 }, (_, i) => ({ id: `app${i}`, name: `App ${i}` }));
  const list = appList({ on: true, apps: [...apps, { id: "org.shelter.tv", name: "Shelter" }] }, 12);
  expect(list).toHaveLength(12);
  expect(list[0]?.id).toBe("org.shelter.tv");
});

test("keys follow capabilities", () => {
  show(tvValue, ["power", "volume"]);
  expect(screen.getByRole("group", { name: "Vol" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Arrows" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Ch" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
});
