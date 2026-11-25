// Test helpers for the media parts and the plugin pages that draw them.
import { MemoryRoute } from "@shelter/sdk/testing";
import { useState, type ReactNode } from "react";
import { ListCache, ListCacheContext } from "./cache";
import { MediaClientContext, type MediaClient } from "./client";

/** The media connection the tests' routes go through. */
const TEST_MEDIA = "media";

/** A `render` wrapper that gives the media parts this client as the shell does: the media
 * connection `TEST_MEDIA`, and no player of its own unless `client` says. */
export function mediaClient(client: Partial<MediaClient> = {}) {
  const value: MediaClient = {
    connection: TEST_MEDIA,
    ownPlayer: null,
    ...client,
  };
  return function MediaClientWrapper({ children }: { children: ReactNode }) {
    return <MediaClientContext value={value}>{children}</MediaClientContext>;
  };
}

/** A plugin page's route and list cache as the shell gives them, in memory (the SDK's
 * `MemoryRoute` with a `ListCache`). */
export function MediaRoute({
  start,
  children,
}: {
  start?: string[];
  children: ReactNode;
}) {
  const [lists] = useState(() => new ListCache());
  return (
    <MemoryRoute start={start}>
      <ListCacheContext value={lists}>{children}</ListCacheContext>
    </MemoryRoute>
  );
}
