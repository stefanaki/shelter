import { mediaClient } from "@shelter/media/testing";
import { signalTone } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import WebcamUi from "./index";
import type { CameraState } from "./types.gen";

const CAMERA = ["webcam.camera", "media.stream_source"];

const camera = (value: Partial<CameraState>) =>
  entity(
    "webcam.camera",
    CAMERA,
    {
      streaming: false,
      viewers: 0,
      size: "1280x720",
      features: { audio: true },
      ...value,
    },
    { name: "Desk" },
  );

const fetchMock = vi.fn(() => Promise.reject(new Error("offline")));

beforeEach(() => {
  // No WebRTC here, and jsdom has no MSE: the live picture falls back to MJPEG.
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

const frame = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-video]")!;

test("the smallest card shows a still; from the default size the card plays live, through the media connection", async () => {
  fakeHost([camera({ streaming: true, viewers: 1 })]);
  const small = render(<Card ui={WebcamUi} id="webcam.camera" size="min" />, {
    wrapper: mediaClient(),
  });
  expect(frame(small.container).dataset.video).toBe("still");
  expect(small.container.querySelector("img")!.getAttribute("src")).toMatch(
    /^\/c\/media\/live\/webcam\.camera\/snapshot\.jpg\?/,
  );
  expect(fetchMock).not.toHaveBeenCalled();
  small.unmount();

  for (const size of ["default", "max"] as const) {
    const view = render(<Card ui={WebcamUi} id="webcam.camera" size={size} />, {
      wrapper: mediaClient(),
    });
    expect(frame(view.container).dataset.video).toBe("live");
    await waitFor(() =>
      expect(view.container.querySelector("img")?.getAttribute("src")).toMatch(
        /^\/c\/media\/live\/webcam\.camera\/mjpeg\?/,
      ),
    );
    view.unmount();
  }
});

test("a card fills its cell rather than taking the picture's shape", () => {
  fakeHost([camera({})]);
  const { container } = render(
    <Card ui={WebcamUi} id="webcam.camera" size="min" />,
    { wrapper: mediaClient() },
  );
  expect(frame(container).style.aspectRatio).toBe("");
});

test("a camera that fails says why on its card", () => {
  fakeHost([camera({ error: "no camera at /dev/video0" })]);
  const { container } = render(
    <Card ui={WebcamUi} id="webcam.camera" size="min" />,
    { wrapper: mediaClient() },
  );
  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
});

test("the detail plays live at full width and says whether the camera is on", () => {
  fakeHost([camera({ streaming: true, viewers: 2 })]);
  const { container } = render(<Detail ui={WebcamUi} id="webcam.camera" />, {
    wrapper: mediaClient(),
  });
  expect(screen.getByText("On · 2 watching")).toBeTruthy();
  const view = frame(container);
  expect(view.dataset.video).toBe("live");
  expect(view.style.aspectRatio).toBe("1 / 0.5625"); // the picture's shape at the detail's width
});

test("the detail says why a camera does not work, and that it is off while nobody watches", () => {
  fakeHost([camera({ error: "no camera at /dev/video0" })]);
  const failed = render(<Detail ui={WebcamUi} id="webcam.camera" />, {
    wrapper: mediaClient(),
  });
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
  failed.unmount();

  fakeHost([camera({})]);
  render(<Detail ui={WebcamUi} id="webcam.camera" />, {
    wrapper: mediaClient(),
  });
  expect(screen.getByText("Off until someone watches")).toBeTruthy();
});

test("a click on the picture watches the camera in this device's player", () => {
  const host = fakeHost([camera({})]);
  render(<Card ui={WebcamUi} id="webcam.camera" size="min" />, {
    wrapper: mediaClient({ ownPlayer: "screen.phone" }),
  });

  fireEvent.click(screen.getByRole("button", { name: "Watch Desk" }));

  expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
    ["screen.phone", "media.player.play", { item: "webcam.camera" }],
  ]);
});

test("the detail takes a photo from the media connection's snapshot", () => {
  fakeHost([camera({})]);
  const { container } = render(<Detail ui={WebcamUi} id="webcam.camera" />, {
    wrapper: mediaClient(),
  });
  fireEvent.click(screen.getByRole("button", { name: "Take a photo" }));
  const photo = [...container.querySelectorAll("img")].find((i) =>
    i.src.includes("/c/media/live/webcam.camera/snapshot.jpg"),
  );
  expect(photo).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Save" }).getAttribute("download"),
  ).toMatch(/^camera-.*\.jpg$/);
});

test("while no media connection runs there is no photo to take", () => {
  fakeHost([camera({})]);
  render(<Detail ui={WebcamUi} id="webcam.camera" />, {
    wrapper: mediaClient({ connection: null }),
  });
  expect(screen.queryByRole("button", { name: "Take a photo" })).toBeNull();
});

test("a camera is toned only as a warning on an error, not while live", () => {
  const tone = WebcamUi.entities["webcam.camera"].tone;
  expect(tone(camera({ error: "no device" }))).toEqual(signalTone("warning"));
  expect(tone(camera({ streaming: true, viewers: 1 }))).toBeNull();
  expect(tone(camera({}))).toBeNull();
});
