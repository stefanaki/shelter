import { Card, entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import WebcamUi from "./index";

const camera = (value: Record<string, unknown>) =>
  entity("webcam.camera", "video", { streaming: false, viewers: 0, size: "1280x720", audio: true, ...value }, { name: "Desk" });

beforeEach(() => {
  // No WebRTC here: the picture falls back to MJPEG.
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
});

test("the card shows the live picture, and says whether the camera is on", async () => {
  fakeHost([camera({ streaming: true, viewers: 2 })]);
  const { container } = render(<Card ui={WebcamUi} id="webcam.camera" />);
  expect(screen.getByText("On · 2 watching")).toBeTruthy();
  await waitFor(() => expect(container.querySelector(".video-view")).toBeTruthy());
});

test("a camera that fails says why", () => {
  fakeHost([camera({ error: "no camera at /dev/video0" })]);
  render(<Card ui={WebcamUi} id="webcam.camera" />);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
});

test("the page takes a photo from the stream's snapshot", () => {
  fakeHost([camera({})]);
  const { container } = render(<>{WebcamUi({ slot: "page", page: "webcam.camera", surface: "mobile" })}</>);
  fireEvent.click(screen.getByText("Take a photo"));
  const photo = [...container.querySelectorAll("img")].find((i) => i.src.includes("/api/video/webcam.camera/snapshot.jpg"));
  expect(photo).toBeTruthy();
  expect(screen.getByText("Save").getAttribute("download")).toMatch(/^camera-.*\.jpg$/);
});
