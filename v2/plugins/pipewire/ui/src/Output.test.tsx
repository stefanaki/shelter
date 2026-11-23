import { act, fireEvent, render, screen } from "@testing-library/react";
import { usePlayerOutputs, whereItPlays, type CardSizes, type EntityOut } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import PipewireUi from "./index";

const SPEAKERS = "pipewire.speakers";
const HEADSET = "pipewire.headset";
const PC = "spotify.pc";

const output = (id: string, name: string, value: Record<string, unknown>, connections: string[]) =>
  entity(id, "audio_output", value, {
    name,
    capabilities: ["volume", "mute", "connect"],
    options: { connections, players: [PC] },
  });

const speakers = output(
  SPEAKERS,
  "Speakers",
  { active: true, connected: true, connection: "wired", volume: 64, muted: false },
  ["wired", "bluetooth"],
);
const headset = output(HEADSET, "Headset", { active: false, connected: true, connection: "bluetooth" }, ["bluetooth"]);
const pc = entity(PC, "media_player", { state: "playing", position: 0, position_at: 0 }, { name: "PC" });

const show = (id: string, size: keyof CardSizes | "detail" = "max", list: EntityOut[] = [speakers, headset, pc]) => {
  const host = fakeHost(list);
  const view = render(size === "detail" ? <Detail ui={PipewireUi} id={id} /> : <Card ui={PipewireUi} id={id} size={size} />);
  return { host, view };
};

test("the card shows volume and mute at every size, and the connection from its tallest", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const { view } = show(SPEAKERS, size);
    const found = [
      !!screen.queryByRole("slider", { name: "Volume" }),
      !!screen.queryByRole("button", { name: "Mute" }),
      !!screen.queryByRole("radiogroup", { name: "Connection" }),
    ];
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    [true, true, false],
    [true, true, false],
    [true, true, true],
  ]);
});

test("the speakers in use show their connection and volume, and offer cable or Bluetooth", async () => {
  const { host } = show(SPEAKERS);
  expect(screen.getByText("Playing here")).toBeTruthy();
  expect(screen.getByText("Cable", { selector: "p" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Use" })).toBeNull(); // already in use
  expect(screen.getByText("64%")).toBeTruthy();

  fireEvent.click(screen.getByRole("radio", { name: "Bluetooth" }));
  expect(host.calls[0]).toMatchObject({ action: "audio.set_output", args: { output: SPEAKERS, connection: "bluetooth" } });
  expect(screen.getByText("Connecting…")).toBeTruthy();
  await act(async () => host.calls[0]!.resolve());
  expect(screen.queryByText("Connecting…")).toBeNull();
});

test("a headset that is not connected offers Use, which connects it on the hub", () => {
  const away = output(HEADSET, "Headset", { active: false, connected: false, connection: "bluetooth" }, ["bluetooth"]);
  const { host } = show(HEADSET, "max", [speakers, away]);
  expect(screen.getByText("Not connected")).toBeTruthy();
  expect(screen.queryByRole("radiogroup", { name: "Connection" })).toBeNull(); // one connection: no choice
  expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Use" }));
  expect(host.calls[0]).toMatchObject({ action: "audio.set_output", args: { output: HEADSET } });
  expect(host.calls[0]!.args).not.toHaveProperty("connection");
});

test("a connected headset not in use can be disconnected", () => {
  const { host } = show(HEADSET);
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(host.calls[0]).toMatchObject({ action: "audio.connect", args: { output: HEADSET, connected: false } });
});

test("mute is optimistic", () => {
  const { host } = show(SPEAKERS, "min");
  fireEvent.click(screen.getByRole("button", { name: "Mute" }));
  expect(host.calls[0]).toMatchObject({ action: "audio.set_volume", args: { output: SPEAKERS, muted: true } });
  expect(screen.getByRole("button", { name: "Mute" }).getAttribute("aria-pressed")).toBe("true");
});

test("an offline output is disabled", () => {
  const offline = { ...speakers, state: { ...speakers.state!, status: "offline" as const } };
  show(SPEAKERS, "max", [offline]);
  expect((screen.getByRole("radio", { name: "Bluetooth" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Mute" }) as HTMLButtonElement).disabled).toBe(true);
});

test("the detail lists every output and moves the sound to another", () => {
  const { host } = show(SPEAKERS, "detail");
  const outputs = screen.getByRole("radiogroup", { name: "Outputs" });
  expect([...outputs.querySelectorAll('[role="radio"]')].map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
    ["Speakers", "true"],
    ["Headset", "false"],
  ]);
  fireEvent.click(screen.getByRole("radio", { name: "Headset" }));
  expect(host.calls[0]).toMatchObject({ action: "audio.set_output", args: { output: HEADSET } });
});

test("a player says which output its sound goes to", () => {
  const host = fakeHost([speakers, headset, pc]);
  const Where = () => <p>{whereItPlays(host.entity(PC), usePlayerOutputs(PC).active)}</p>;
  render(<Where />);
  expect(screen.getByText("PC ▸ Speakers")).toBeTruthy();
});
