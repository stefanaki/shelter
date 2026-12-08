import { entity, fakeHost, recordingHost } from "@shelter/sdk/testing";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerFeatures } from "../types.gen";
import { PlayerCard } from "./PlayerCard";

describe("PlayerCard", () => {
  afterEach(() => vi.restoreAllMocks());
  const ID = "screen.tv";
  const playing = (state = "playing") => ({
    state,
    position: 60,
    position_at: 0,
    duration: 600,
    item: {
      id: "jellyfin.library:item:x",
      source: "jellyfin.library",
      kind: "movie",
      title: "The 400 Blows",
      subtitle: "1959",
    },
  });
  const show = (
    size: { w: number; h: number },
    value: Record<string, unknown> = playing(),
    features: PlayerFeatures = { seek: true, skip: true },
  ) => {
    const host = recordingHost([
      entity(
        ID,
        "media.player",
        { ...value, features },
        { name: "Living room TV" },
      ),
    ]);
    render(<PlayerCard entity={host.entity(ID)} size={size} />);
    return host;
  };

  it("at its least size shows the title and pauses", () => {
    const host = show({ w: 3, h: 2 });
    expect(screen.getByText("The 400 Blows")).toBeTruthy();
    expect(screen.getByText("1959 · Playing")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(host.sent).toEqual([
      { target: ID, op: "media.player.control", args: { command: "toggle" } },
    ]);
  });

  it("wider, shows the position; taller, skips and seeks", () => {
    const host = show({ w: 6, h: 3 });
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(screen.getByText("10:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(host.sent).toEqual([
      { target: ID, op: "media.player.control", args: { command: "next" } },
      { target: ID, op: "media.player.control", args: { command: "previous" } },
    ]);
  });

  it("offers no skip a player cannot do", () => {
    show({ w: 6, h: 3 }, playing(), {});
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Back 10 seconds" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("a paused player resumes, optimistically", () => {
    const host = fakeHost([
      entity(ID, "media.player", playing("paused"), { name: "Living room TV" }),
    ]);
    const view = render(
      <PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    view.rerender(
      <PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />,
    );
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("shows the sound of a player that can while it plays, in place of a short card's position", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const host = show({ w: 4, h: 2 }, playing(), {
      seek: true,
      spectrum: true,
    });
    expect(screen.getByRole("img", { name: "Sound levels" })).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(host.watched()).toEqual(["screen.spectrum screen.tv"]);
    cleanup();

    show({ w: 4, h: 3 }, playing(), { seek: true, spectrum: true });
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sound levels" })).toBeTruthy();
  });

  it("keeps the sound's place while paused, listening to nothing, so the card keeps its layout", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    for (const h of [2, 3]) {
      const playingHost = show({ w: 4, h }, playing(), {
        seek: true,
        spectrum: true,
      });
      const shown = [
        ...document.body.querySelectorAll("[role=img], [role=slider], button"),
      ].map((e) => e.getAttribute("aria-label"));
      expect(playingHost.watched()).toEqual(["screen.spectrum screen.tv"]);
      cleanup();

      const pausedHost = show({ w: 4, h }, playing("paused"), {
        seek: true,
        spectrum: true,
      });
      const paused = [
        ...document.body.querySelectorAll("[role=img], [role=slider], button"),
      ].map((e) => e.getAttribute("aria-label"));
      expect(paused).toEqual(shown.map((l) => (l === "Pause" ? "Play" : l)));
      expect(pausedHost.watched()).toEqual([]);
      cleanup();
    }
  });

  it("shows no sound for a player that cannot", () => {
    const plain = show({ w: 4, h: 2 });
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(plain.watched()).toEqual([]);
  });

  it("says where the player's sound goes", () => {
    const speakers = entity(
      "pipewire.speakers",
      "media.audio_output",
      { active: true, connected: true, players: [ID] },
      { name: "Speakers" },
    );
    const host = recordingHost([
      entity(ID, "media.player", playing(), { name: "PC" }),
      speakers,
    ]);
    render(<PlayerCard entity={host.entity(ID)} size={{ w: 3, h: 2 }} />);
    expect(screen.getByText("1959 · Playing · on Speakers")).toBeTruthy();
  });

  it("a camera shown live is named, can pause and stop, and has no position", () => {
    const host = show(
      { w: 6, h: 3 },
      { state: "playing", stream_source: "webcam.desk", title: "Desk" },
      { seek: true, stop: true },
    );
    expect(screen.getByText("Desk")).toBeTruthy();
    expect(screen.getByText("Playing")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Back 10 seconds" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(host.sent).toEqual([
      { target: ID, op: "media.player.control", args: { command: "toggle" } },
    ]);
  });

  it("an idle player says so and offers nothing", () => {
    show({ w: 6, h: 3 }, { state: "idle" });
    expect(screen.getByText("Nothing playing")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
