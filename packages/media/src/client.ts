// What the shell tells the media parts about this client: the media connection, whose routes
// serve artwork and live pictures, and the player this client is itself.
import { createContext, useContext } from "react";

export interface MediaClient {
  /** The running media connection; null while none runs. */
  connection: string | null;
  /** The media player this client is: it plays here. */
  ownPlayer: string | null;
}

export const MediaClientContext = createContext<MediaClient>({
  connection: null,
  ownPlayer: null,
});

export function useMediaConnection(): string | null {
  return useContext(MediaClientContext).connection;
}

export function useOwnPlayer(): string | null {
  return useContext(MediaClientContext).ownPlayer;
}
