import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import WebcamUi from "./index";

const camera = (value: Record<string, unknown>) =>
  entity("webcam.camera", "video", { streaming: false, viewers: 0, size: "1280x720", audio: true, ...value }, { name: "Desk" });

const fetchMock = vi.fn(() => Promise.reject(new Error("offline")));

beforeEach(() => {
  // No WebRTC here: the live picture falls back to MJPEG.
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

const frame = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-video]")!;

test("the smallest card shows a still; from the default size the card plays live", async () => {
  fakeHost([camera({ streaming: true, viewers: 1 })]);
  const small = render(<Card ui={WebcamUi} id="webcam.camera" size="min" />);
  expect(frame(small.container).dataset.video).toBe("still");
  expect(small.container.querySelector("img")!.getAttribute("src")).toMatch(/^\/api\/video\/webcam\.camera\/snapshot\.jpg/);
  expect(fetchMock).not.toHaveBeenCalled();
  small.unmount();

  for (const size of ["default", "max"] as const) {
    const view = render(<Card ui={WebcamUi} id="webcam.camera" size={size} />);
    expect(frame(view.container).dataset.video).toBe("live");
    await waitFor(() => expect(view.container.querySelector("img")?.getAttribute("src")).toMatch(/\/mjpeg\?/));
    view.unmount();
  }
});

test("a card fills its cell rather than taking the picture's shape", () => {
  fakeHost([camera({})]);
  const { container } = render(<Card ui={WebcamUi} id="webcam.camera" size="min" />);
  expect(frame(container).style.aspectRatio).toBe("");
});

test("a camera that fails says why on its card", () => {
  fakeHost([camera({ error: "no camera at /dev/video0" })]);
  const { container } = render(<Card ui={WebcamUi} id="webcam.camera" size="min" />);
  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
});

test("the detail plays live at full width and says whether the camera is on", async () => {
  fakeHost([camera({ streaming: true, viewers: 2 })]);
  const { container } = render(<Detail ui={WebcamUi} id="webcam.camera" />);
  expect(screen.getByText("On · 2 watching")).toBeTruthy();
  const view = frame(container);
  expect(view.dataset.video).toBe("live");
  expect(view.style.aspectRatio).toBe("1 / 0.5625"); // the picture's shape at the detail's width
});

test("a click on the picture watches the camera in this device's player", () => {
  const host = fakeHost([camera({})], { ownPlayer: "screen.phone" });
  render(<Card ui={WebcamUi} id="webcam.camera" size="min" />);

  fireEvent.click(screen.getByRole("button", { name: "Watch Desk" }));

  expect(host.calls.map((c) => [c.action, c.args])).toEqual([["screen.watch", { player: "screen.phone", video: "webcam.camera" }]]);
});

test("the detail takes a photo from the stream's snapshot", () => {
  fakeHost([camera({})]);
  const { container } = render(<Detail ui={WebcamUi} id="webcam.camera" />);
  fireEvent.click(screen.getByRole("button", { name: "Take a photo" }));
  const photo = [...container.querySelectorAll("img")].find((i) => i.src.includes("/api/video/webcam.camera/snapshot.jpg"));
  expect(photo).toBeTruthy();
  expect(screen.getByRole("link", { name: "Save" }).getAttribute("download")).toMatch(/^camera-.*\.jpg$/);
});
