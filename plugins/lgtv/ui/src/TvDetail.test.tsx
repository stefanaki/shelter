import { fireEvent, render, screen } from "@testing-library/react";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "@shelter/sdk";
import { Detail, entity, recordingHost } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import LgtvUi from "./index";
import { appList } from "./tv";
import type { LgTvState } from "./types.gen";

const tvValue: LgTvState = {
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
  features: { wake: true },
};

// As the plugin sends a TV that is off: nothing on screen, the last levels kept.
const OFF: Partial<LgTvState> = {
  on: false,
  app: null,
  app_name: null,
  input: null,
};

let sent: { target: string; op: string; args: object }[] = [];

const show = (value: Partial<LgTvState>) => {
  const host = recordingHost([
    entity("lgtv.tv", ["lgtv.tv", "media.tv"], { ...tvValue, ...value }),
  ]);
  sent = host.sent;
  return render(<Detail ui={LgtvUi} id="lgtv.tv" />);
};

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const commands = () =>
  sent.map((c) =>
    c.op === "media.tv.remote"
      ? (c.args as { command?: string }).command
      : c.op,
  );

afterEach(() => vi.useRealTimers());

test("each key of the remote sends its command", () => {
  show({});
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
  expect(sent[0]).toEqual({
    target: "lgtv.tv",
    op: "media.tv.remote",
    args: { command: "source" },
  });
  expect(commands()).toEqual(keys.map(([, command]) => command));
});

test("a held arrow and a held channel key repeat", () => {
  vi.useFakeTimers();
  show({});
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
  const { unmount } = show({});
  press("Power");
  expect(sent).toEqual([
    { target: "lgtv.tv", op: "media.tv.power", args: { on: false } },
  ]);
  unmount();
  show(OFF);
  expect((button("Power") as HTMLButtonElement).disabled).toBe(false);
  for (const name of ["Up", "Volume up", "Mute", "Next channel", "Play"]) {
    expect((button(name) as HTMLButtonElement).disabled).toBe(true);
  }
  expect(screen.queryByRole("radiogroup", { name: "Apps" })).toBeNull();
});

test("only connected inputs are offered; numbers only on Live TV", () => {
  const { unmount } = show({});
  expect(screen.getByRole("radiogroup", { name: "Inputs" }).textContent).toBe(
    "HDMI 1",
  );
  fireEvent.click(screen.getByRole("radio", { name: "HDMI 1" }));
  expect(sent.at(-1)).toEqual({
    target: "lgtv.tv",
    op: "media.tv.open",
    args: { input: "HDMI_1" },
  });
  press("7");
  expect(commands().at(-1)).toBe("7");
  unmount();
  show({ app: "netflix" });
  expect(screen.queryByRole("button", { name: "7" })).toBeNull();
});

test("an app opens, Shelter listed first", () => {
  show({});
  const apps = screen.getAllByRole("radio").map((r) => r.textContent);
  expect(apps.slice(0, 2)).toEqual(["Shelter", "Netflix"]);
  fireEvent.click(screen.getByRole("radio", { name: "Netflix" }));
  expect(sent.at(-1)).toEqual({
    target: "lgtv.tv",
    op: "media.tv.open",
    args: { app: "netflix" },
  });
});

test("many apps are a select that holds them all, Shelter first", () => {
  const apps = Array.from({ length: 14 }, (_, i) => ({
    id: `app${i}`,
    name: `App ${i}`,
  }));
  show({ apps: [...apps, { id: "org.shelter.tv", name: "Shelter" }] });
  expect(screen.queryByRole("radio", { name: "App 13" })).toBeNull();
  fireEvent.click(screen.getByRole("combobox", { name: "Apps" }));
  const options = screen.getAllByRole("option").map((o) => o.textContent);
  expect(options).toHaveLength(15);
  expect(options[0]).toBe("Shelter");
  fireEvent.click(screen.getByRole("option", { name: "App 13" }));
  expect(sent.at(-1)).toEqual({
    target: "lgtv.tv",
    op: "media.tv.open",
    args: { app: "app13" },
  });
});

test("Shelter survives the limit", () => {
  const apps = Array.from({ length: 15 }, (_, i) => ({
    id: `app${i}`,
    name: `App ${i}`,
  }));
  const list = appList(
    { apps: [...apps, { id: "org.shelter.tv", name: "Shelter" }] },
    12,
  );
  expect(list).toHaveLength(12);
  expect(list[0]?.id).toBe("org.shelter.tv");
});

test("volume and mute keys show only on a TV that has them; the other keys always", () => {
  show({ volume: null, muted: null, apps: [], inputs: [] });
  expect(screen.queryByRole("group", { name: "Vol" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Mute" })).toBeNull();
  expect(screen.getByRole("group", { name: "Arrows" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Ch" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  expect(screen.queryByRole("radiogroup")).toBeNull();
});
