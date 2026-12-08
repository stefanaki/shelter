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
