import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Photo } from "./layout";

test("a photo draws its picture with its description", () => {
  const { container } = render(
    <Photo
      src="/api/video/webcam.camera/snapshot.jpg?_=1"
      alt="Photo, 10:30"
    />,
  );
  const img = container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe(
    "/api/video/webcam.camera/snapshot.jpg?_=1",
  );
  expect(img.getAttribute("alt")).toBe("Photo, 10:30");
});
