import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "@shelter/sdk";
import { Card, entity, recordingHost } from "@shelter/sdk/testing";
import LgtvUi from "./index";
import { appList } from "./TvCard";

let sent: { action: string; args: Record<string, unknown> }[] = [];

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

const show = (value: Record<string, unknown>, capabilities = ALL) => {
  const host = recordingHost([entity("lgtv.tv", "tv", value, { capabilities })]);
  sent = host.sent;
  return render(<Card ui={LgtvUi} id="lgtv.tv" />);
};

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

const commands = () => sent.map((c) => (c.action === "tv.remote" ? c.args.command : c.action));

test("volume, mute, playback and remote buttons call the hub", () => {
  show(tvValue);
  press("Volume up");
  press("Mute");
  press("Pause");
  press("Subtitles");
  press("Up");
  press("OK");
  press("Back");
  press("Source");
  press("Exit");
  press("TV guide");
  expect(sent[0]).toEqual({
    action: "tv.remote",
    args: { tv: "lgtv.tv", command: "volume_up" },
  });
  expect(commands()).toEqual([
    "volume_up",
    "mute",
    "pause",
    "subtitles",
    "up",
    "ok",
    "back",
    "source",
    "exit",
    "guide",
  ]);
  // Optimistic: the subtitle follows at once.
  expect(screen.getByText(/Muted/)).toBeTruthy();
  press("Unmute");
  expect(commands().at(-1)).toBe("unmute");
});

test("the volume slider sets a level", () => {
  show(tvValue);
  fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "35" } });
  expect(sent.at(-1)).toEqual({ action: "tv.remote", args: { tv: "lgtv.tv", volume: 35 } });
});

test("only connected inputs are offered; channels, digits and colors only on Live TV", () => {
  const { unmount } = show(tvValue);
  const inputs = screen.getByRole("group", { name: "Inputs" });
  expect(inputs.textContent).toBe("HDMI 1");
  press("HDMI 1");
  expect(sent.at(-1)).toEqual({
    action: "tv.open",
    args: { tv: "lgtv.tv", input: "HDMI_1" },
  });
  press("Next channel");
  press("7");
  press("Red");
  expect(commands().slice(-3)).toEqual(["channel_up", "7", "red"]);
  unmount();
  show({ ...tvValue, app: "netflix" });
  expect(screen.queryByRole("button", { name: "Next channel" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Numbers" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Color keys" })).toBeNull();
});

test("an app chip opens the app", () => {
  show(tvValue);
  press("Netflix");
  expect(sent.at(-1)).toEqual({ action: "tv.open", args: { tv: "lgtv.tv", app: "netflix" } });
});

test("controls follow capabilities and power", () => {
  const { unmount } = show(tvValue, ["power", "app_launch"]);
  expect(screen.queryByRole("group", { name: "Remote" })).toBeNull();
  expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();
  unmount();
  show({ ...tvValue, on: false });
  expect(screen.queryByRole("group", { name: "Playback" })).toBeNull();
  expect(screen.getByRole("button", { name: "Turn on" })).toBeTruthy();
});

test("Shelter comes first among the apps and survives the limit", () => {
  const apps = Array.from({ length: 15 }, (_, i) => ({
    id: `app${i}`,
    name: `App ${i}`,
  }));
  const list = appList(
    { on: true, apps: [...apps, { id: "org.shelter.tv", name: "Shelter" }] },
    12,
  );
  expect(list).toHaveLength(12);
  expect(list[0]?.id).toBe("org.shelter.tv");
});

test("apps past the limit open with a More chip", () => {
  const apps = Array.from({ length: 14 }, (_, i) => ({ id: `app${i}`, name: `App ${i}` }));
  show({ ...tvValue, apps });
  expect(screen.queryByRole("button", { name: "App 13" })).toBeNull();
  press("2 more…");
  expect(screen.getByRole("button", { name: "App 13" })).toBeTruthy();
  press("Fewer");
  expect(screen.queryByRole("button", { name: "App 13" })).toBeNull();
  expect(sent).toEqual([]); // the toggle isn't an app launch
});

afterEach(() => vi.useRealTimers());

test("holding volume up keeps stepping; a tap steps once", () => {
  vi.useFakeTimers();
  show(tvValue);
  const up = screen.getByRole("button", { name: "Volume up" });
  fireEvent.pointerDown(up, { button: 0, pointerId: 1 });
  vi.advanceTimersByTime(REPEAT_DELAY_MS + 2 * REPEAT_EVERY_MS + 10);
  fireEvent.pointerUp(up, { pointerId: 1 });
  fireEvent.click(up); // the click after a held press is swallowed
  vi.advanceTimersByTime(1000);
  expect(commands().filter((c) => c === "volume_up")).toHaveLength(4);

  sent.length = 0;
  fireEvent.click(screen.getByRole("button", { name: "Up" })); // keyboard / remote press
  expect(sent).toEqual([{ action: "tv.remote", args: { tv: "lgtv.tv", command: "up" } }]);
});
