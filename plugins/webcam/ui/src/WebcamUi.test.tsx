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
  expect(frame(container).style.paddingTop).toBe("");
});

test("a camera that fails says why on its card", () => {
  fakeHost([camera({ error: "no camera at /dev/video0" })]);
  const { container } = render(<Card ui={WebcamUi} id="webcam.camera" size="min" />);
  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
});

test("the detail plays live at full width, says whether the camera is on, and goes full screen", async () => {
  fakeHost([camera({ streaming: true, viewers: 2 })]);
  const { container } = render(<Detail ui={WebcamUi} id="webcam.camera" />);
  expect(screen.getByText("On · 2 watching")).toBeTruthy();
  const view = frame(container);
  expect(view.dataset.video).toBe("live");
  expect(view.style.paddingTop).toBe("56.25%"); // the picture's shape at the detail's width
  const request = vi.fn(() => Promise.resolve());
  view.requestFullscreen = request;
  const img = await waitFor(() => {
    const i = container.querySelector("img");
    expect(i).toBeTruthy();
    return i!;
  });
  fireEvent.load(img);
  fireEvent.click(await screen.findByRole("button", { name: "Full screen" }));
  expect(request).toHaveBeenCalled();
  await waitFor(() => expect(view.dataset.full).toBe("true"));
});

test("the page takes a photo from the stream's snapshot", () => {
  fakeHost([camera({})]);
  const { container } = render(<>{WebcamUi.page!({ page: "webcam.camera", surface: "mobile" })}</>);
  fireEvent.click(screen.getByRole("button", { name: "Take a photo" }));
  const photo = [...container.querySelectorAll("img")].find((i) => i.src.includes("/api/video/webcam.camera/snapshot.jpg"));
  expect(photo).toBeTruthy();
  expect(screen.getByRole("link", { name: "Save" }).getAttribute("download")).toMatch(/^camera-.*\.jpg$/);
});
