// The media connection's routes (architecture §7.2): a library's artwork, and a stream
// source's live picture.
import { routeUrl } from "@shelter/sdk";
import { useMediaConnection } from "./client";

/** Artwork of library `source` by its `ref`, scaled to `width` pixels; null without a ref. */
export function imageUrl(connection: string, source: string, ref: string | null | undefined, width: number): string | null {
  return ref ? routeUrl(connection, `image/${source}/${ref}`, { w: width }) : null;
}

/** `imageUrl` through the running media connection; null while none runs. */
export function useImageUrl(source: string, ref: string | null | undefined, width: number): string | null {
  const connection = useMediaConnection();
  return connection === null ? null : imageUrl(connection, source, ref, width);
}

export type LivePart = "webrtc" | "mse" | "mjpeg" | "snapshot.jpg";

/** One way to watch stream source `source` live. */
export function liveUrl(connection: string, source: string, part: LivePart): string {
  return routeUrl(connection, `live/${source}/${part}`);
}
